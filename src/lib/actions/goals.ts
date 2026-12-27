"use server";

import { and, count, eq, max } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import { goalMilestones, goals, type Goal, type GoalMilestone } from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import { goalInput, goalProgressInput, goalStatusInput, milestoneTitle, uuid } from "@/lib/schemas";
import { run, UserFacingError } from "./run";

// Pattern: verified session → Zod → withUser (RLS) → explicit owner filter.
// Progress is what the user sets (percent for completion goals, a number for
// quantity goals); nothing is computed or completed automatically.

const refresh = () => revalidatePath("/", "layout");
const MAX_GOALS = 200;
const MAX_MILESTONES = 50;

type GoalData = z.output<typeof goalInput>;

const toRow = (g: GoalData) => ({
  title: g.title,
  description: g.description,
  category: g.category,
  timeframe: g.timeframe,
  periodYear: g.timeframe === "open" ? null : (g.periodYear ?? null),
  periodQuarter: g.timeframe === "quarter" ? (g.periodQuarter ?? null) : null,
  kind: g.kind,
  progressMethod: g.kind === "completion" ? g.progressMethod : ("manual" as const),
  targetValue: g.kind === "quantity" ? String(g.targetValue) : null,
  currentValue: g.kind === "quantity" ? String(g.currentValue ?? 0) : null,
  unit: g.kind === "quantity" ? g.unit : null,
  deadline: g.deadline,
  notes: g.notes,
});

async function ownGoal(tx: Tx, userId: string, id: string) {
  const [g] = await tx.select().from(goals).where(and(eq(goals.id, id), eq(goals.userId, userId)));
  if (!g) throw new UserFacingError("That goal no longer exists.");
  return g;
}

export async function createGoal(input: z.input<typeof goalInput>) {
  return run<Goal>(async () => {
    const me = await requireUserForAction();
    const data = goalInput.parse(input);
    const row = await withUser(me.id, async (tx) => {
      const [{ n, maxOrder }] = await tx.select({ n: count(), maxOrder: max(goals.sortOrder) }).from(goals).where(eq(goals.userId, me.id));
      if (n >= MAX_GOALS) throw new UserFacingError(`You can have up to ${MAX_GOALS} goals.`);
      const [created] = await tx
        .insert(goals)
        .values({ ...toRow(data), userId: me.id, sortOrder: (maxOrder ?? 0) + 1 })
        .returning();
      return created;
    });
    refresh();
    return row;
  });
}

export async function updateGoal(id: string, input: z.input<typeof goalInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = goalInput.parse(input);
    await withUser(me.id, async (tx) => {
      const g = await ownGoal(tx, me.id, id);
      const row = toRow(data);
      // Keep progress when the goal kind stays the same.
      if (g.kind === "quantity" && data.kind === "quantity" && data.currentValue == null) row.currentValue = g.currentValue;
      await tx.update(goals).set({ ...row, updatedAt: new Date() }).where(and(eq(goals.id, id), eq(goals.userId, me.id)));
    });
    refresh();
  });
}

export async function setGoalProgress(id: string, input: z.input<typeof goalProgressInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = goalProgressInput.parse(input);
    await withUser(me.id, async (tx) => {
      const g = await ownGoal(tx, me.id, id);
      const patch =
        g.kind === "quantity"
          ? { currentValue: data.currentValue !== undefined ? String(data.currentValue) : g.currentValue }
          : { progress: data.progress ?? g.progress };
      await tx.update(goals).set({ ...patch, updatedAt: new Date() }).where(and(eq(goals.id, id), eq(goals.userId, me.id)));
    });
    refresh();
  });
}

export async function setGoalStatus(id: string, status: z.input<typeof goalStatusInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const s = goalStatusInput.parse(status);
    await withUser(me.id, (tx) =>
      tx
        .update(goals)
        .set({ status: s, completedAt: s === "completed" ? new Date() : null, updatedAt: new Date() })
        .where(and(eq(goals.id, id), eq(goals.userId, me.id))),
    );
    refresh();
  });
}

export async function deleteGoal(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) => tx.delete(goals).where(and(eq(goals.id, id), eq(goals.userId, me.id))));
    refresh();
  });
}

// ─── Milestones ─────────────────────────────────────────────────────────────

export async function addMilestone(goalId: string, title: string) {
  return run<GoalMilestone>(async () => {
    const me = await requireUserForAction();
    uuid.parse(goalId);
    const t = milestoneTitle.parse(title);
    const row = await withUser(me.id, async (tx) => {
      await ownGoal(tx, me.id, goalId);
      const [{ n, maxOrder }] = await tx
        .select({ n: count(), maxOrder: max(goalMilestones.sortOrder) })
        .from(goalMilestones)
        .where(and(eq(goalMilestones.goalId, goalId), eq(goalMilestones.userId, me.id)));
      if (n >= MAX_MILESTONES) throw new UserFacingError(`A goal can have up to ${MAX_MILESTONES} milestones.`);
      const [created] = await tx
        .insert(goalMilestones)
        .values({ userId: me.id, goalId, title: t, sortOrder: (maxOrder ?? 0) + 1 })
        .returning();
      return created;
    });
    refresh();
    return row;
  });
}

export async function setMilestoneDone(id: string, done: boolean) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    if (typeof done !== "boolean") throw new UserFacingError("Invalid request.");
    await withUser(me.id, (tx) =>
      tx
        .update(goalMilestones)
        .set({ done, updatedAt: new Date() })
        .where(and(eq(goalMilestones.id, id), eq(goalMilestones.userId, me.id))),
    );
    refresh();
  });
}

export async function deleteMilestone(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) => tx.delete(goalMilestones).where(and(eq(goalMilestones.id, id), eq(goalMilestones.userId, me.id))));
    refresh();
  });
}
