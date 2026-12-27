"use server";

import { and, asc, count, desc, eq, isNull, max, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import {
  activities,
  books,
  goals,
  taskCategories,
  tasks,
  weeklyItems,
  weeklyReflections,
  type Activity,
  type Book,
  type Task,
  type WeeklyItem,
} from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import { isModuleActive, resolveModules } from "@/lib/modules";
import { addDays, startOfWeek } from "@/lib/dates";
import {
  activityInput,
  bookInput,
  reflectionInput,
  subtaskTitle,
  taskInput,
  uuid,
  weeklyItemCreate,
  weeklyItemLink,
  weeklyItemPatch,
  type TaskInput,
} from "@/lib/schemas";
import { isoDate } from "@/lib/validation";
import { run, UserFacingError } from "./run";

/*
 * Security pattern for every action in this file:
 *   1. requireUserForAction()  — verified session (incl. MFA) or reject
 *   2. Zod-parse all input     — reject anything malformed or oversized
 *   3. withUser(me.id, …)      — queries run as `authenticated` under RLS
 *   4. explicit user_id filter — second layer on top of RLS
 * user_id is always taken from the verified session, never from the client.
 */

const refresh = () => revalidatePath("/", "layout");

/** A planned day always decides the week; otherwise the given week, or none (backlog). */
const weekOf = (t: { day: string | null; weekStart: string | null }) =>
  t.day ? startOfWeek(t.day) : t.weekStart ? startOfWeek(t.weekStart) : null;

async function assertCategory(tx: Tx, userId: string, categoryId: string | null | undefined) {
  if (!categoryId) return;
  const [row] = await tx
    .select({ id: taskCategories.id })
    .from(taskCategories)
    .where(and(eq(taskCategories.id, categoryId), eq(taskCategories.userId, userId)));
  if (!row) throw new UserFacingError("That category no longer exists.");
}

/** Friendly check before the database's same-owner key does the same (goal links). */
async function assertGoal(tx: Tx, userId: string, goalId: string | null | undefined) {
  if (!goalId) return;
  const [row] = await tx.select({ id: goals.id }).from(goals).where(and(eq(goals.id, goalId), eq(goals.userId, userId)));
  if (!row) throw new UserFacingError("That goal no longer exists.");
}

async function ownTask(tx: Tx, userId: string, id: string) {
  const [row] = await tx.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
  if (!row) throw new UserFacingError("That task no longer exists.");
  return row;
}

// ─── Tasks ──────────────────────────────────────────────────────────────────

export async function createTask(input: TaskInput) {
  return run<Task>(async () => {
    const me = await requireUserForAction();
    const data = taskInput.parse(input);
    const weekStart = weekOf(data);
    const row = await withUser(me.id, async (tx) => {
      const [, , [{ maxOrder }]] = await Promise.all([
        assertCategory(tx, me.id, data.categoryId),
        assertGoal(tx, me.id, data.goalId),
        tx
          .select({ maxOrder: max(tasks.sortOrder) })
          .from(tasks)
          .where(and(eq(tasks.userId, me.id), weekStart ? eq(tasks.weekStart, weekStart) : isNull(tasks.weekStart))),
      ]);
      const [created] = await tx
        .insert(tasks)
        .values({ ...data, weekStart, userId: me.id, sortOrder: (maxOrder ?? 0) + 1 })
        .returning();
      return created;
    });
    refresh();
    return row;
  });
}

export async function updateTask(id: string, input: TaskInput) {
  return run<Task>(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = taskInput.parse(input);
    const weekStart = weekOf(data);
    const row = await withUser(me.id, async (tx) => {
      await Promise.all([assertCategory(tx, me.id, data.categoryId), assertGoal(tx, me.id, data.goalId)]);
      const [updated] = await tx
        .update(tasks)
        .set({ ...data, weekStart, updatedAt: new Date() })
        .where(and(eq(tasks.id, id), eq(tasks.userId, me.id)))
        .returning();
      return updated;
    });
    if (!row) throw new UserFacingError("That task no longer exists.");
    refresh();
    return row;
  });
}

export async function setTaskDone(id: string, done: boolean) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    if (typeof done !== "boolean") throw new UserFacingError("Invalid request.");
    await withUser(me.id, async (tx) => {
      const now = new Date();
      await tx
        .update(tasks)
        .set({ completedAt: done ? now : null, updatedAt: now })
        .where(and(eq(tasks.id, id), eq(tasks.userId, me.id)));
      // Completing a task completes its open subtasks too. Reopening it leaves
      // them as they are (each was ticked deliberately).
      if (done) {
        await tx
          .update(tasks)
          .set({ completedAt: now, updatedAt: now })
          .where(and(eq(tasks.parentId, id), eq(tasks.userId, me.id), isNull(tasks.completedAt)));
      }
    });
    refresh();
  });
}

/** Moves a task to a day in the same week (or to "anytime", day = null). */
export async function moveTaskToDay(id: string, weekStart: string, day: string | null) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const ws = isoDate.parse(weekStart);
    const d = day === null ? null : isoDate.parse(day);
    if (d && startOfWeek(d) !== ws) throw new UserFacingError("That day isn't in this week.");
    await withUser(me.id, (tx) =>
      tx
        .update(tasks)
        .set({ day: d, weekStart: ws, updatedAt: new Date() })
        .where(and(eq(tasks.id, id), eq(tasks.userId, me.id))),
    );
    refresh();
  });
}

/** Carries an unfinished task over to the following week, keeping its weekday. */
export async function moveTaskToNextWeek(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, async (tx) => {
      const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.userId, me.id)));
      if (!t) throw new UserFacingError("That task no longer exists.");
      if (!t.weekStart) throw new UserFacingError("Plan this task into a week first.");
      await tx
        .update(tasks)
        .set({ weekStart: addDays(t.weekStart, 7), day: t.day ? addDays(t.day, 7) : null, updatedAt: new Date() })
        .where(and(eq(tasks.id, id), eq(tasks.userId, me.id)));
    });
    refresh();
  });
}

/**
 * Deletes a task. Its subtasks go with it (database cascade); they're returned
 * so Undo can put them back.
 */
export async function deleteTask(id: string) {
  return run<{ subtasks: Task[] }>(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const subtasks = await withUser(me.id, async (tx) => {
      const children = await tx
        .select()
        .from(tasks)
        .where(and(eq(tasks.parentId, id), eq(tasks.userId, me.id)))
        .orderBy(asc(tasks.sortOrder));
      await tx.delete(tasks).where(and(eq(tasks.id, id), eq(tasks.userId, me.id)));
      return children;
    });
    refresh();
    return { subtasks };
  });
}

// ─── Subtasks (one level) ───────────────────────────────────────────────────

export async function listSubtasks(parentId: string) {
  return run<Task[]>(async () => {
    const me = await requireUserForAction();
    uuid.parse(parentId);
    return withUser(me.id, (tx) =>
      tx
        .select()
        .from(tasks)
        .where(and(eq(tasks.parentId, parentId), eq(tasks.userId, me.id)))
        .orderBy(asc(tasks.sortOrder), asc(tasks.createdAt))
        .limit(100),
    );
  });
}

export async function createSubtask(parentId: string, title: string, done = false) {
  return run<Task>(async () => {
    const me = await requireUserForAction();
    uuid.parse(parentId);
    const t = subtaskTitle.parse(title);
    if (typeof done !== "boolean") throw new UserFacingError("Invalid request.");
    const row = await withUser(me.id, async (tx) => {
      const parent = await ownTask(tx, me.id, parentId);
      if (parent.parentId) throw new UserFacingError("A subtask can't have subtasks of its own.");
      const [{ n, maxOrder }] = await tx
        .select({ n: count(), maxOrder: max(tasks.sortOrder) })
        .from(tasks)
        .where(and(eq(tasks.parentId, parentId), eq(tasks.userId, me.id)));
      if (n >= 100) throw new UserFacingError("A task can have up to 100 subtasks.");
      // A subtask has no dates of its own: it's planned with its parent.
      const [created] = await tx
        .insert(tasks)
        .values({ userId: me.id, title: t, parentId, sortOrder: (maxOrder ?? 0) + 1, completedAt: done ? new Date() : null })
        .returning();
      return created;
    });
    refresh();
    return row;
  });
}

/** Puts back the subtasks of a restored task in one transaction (Undo after delete). */
export async function restoreSubtasks(parentId: string, items: { title: string; done: boolean }[]) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(parentId);
    if (!Array.isArray(items) || items.length > 100) throw new UserFacingError("Invalid request.");
    const rows = items.map((i) => ({ title: subtaskTitle.parse(i?.title), done: i?.done === true }));
    if (!rows.length) return;
    await withUser(me.id, async (tx) => {
      const parent = await ownTask(tx, me.id, parentId);
      if (parent.parentId) throw new UserFacingError("A subtask can't have subtasks of its own.");
      const now = new Date();
      await tx.insert(tasks).values(
        rows.map((r, i) => ({ userId: me.id, title: r.title, parentId, sortOrder: i + 1, completedAt: r.done ? now : null })),
      );
    });
    refresh();
  });
}

// ─── Link options (for pickers) ─────────────────────────────────────────────

/** Active goals to link a task or weekly item to. Empty when Goals is turned off. */
export async function listGoalOptions(include?: string | null) {
  return run<{ id: string; title: string }[]>(async () => {
    const me = await requireUserForAction();
    if (include) uuid.parse(include);
    if (!isModuleActive(resolveModules(me.workspace.modules), "goals")) return [];
    return withUser(me.id, (tx) =>
      tx
        .select({ id: goals.id, title: goals.title })
        .from(goals)
        .where(and(eq(goals.userId, me.id), include ? or(eq(goals.status, "active"), eq(goals.id, include)) : eq(goals.status, "active")))
        .orderBy(asc(goals.sortOrder))
        .limit(200),
    );
  });
}

/** Top-level tasks of a week (open first) to link a weekly priority to. */
export async function listWeekTaskOptions(weekStart: string) {
  return run<{ id: string; title: string; done: boolean }[]>(async () => {
    const me = await requireUserForAction();
    const week = startOfWeek(isoDate.parse(weekStart));
    const rows = await withUser(me.id, (tx) =>
      tx
        .select({ id: tasks.id, title: tasks.title, completedAt: tasks.completedAt })
        .from(tasks)
        .where(and(eq(tasks.userId, me.id), eq(tasks.weekStart, week), isNull(tasks.parentId)))
        .orderBy(desc(isNull(tasks.completedAt)), asc(tasks.sortOrder))
        .limit(300),
    );
    return rows.map((r) => ({ id: r.id, title: r.title, done: !!r.completedAt }));
  });
}

// ─── Weekly priorities & goals ──────────────────────────────────────────────

export async function createWeeklyItem(input: z.input<typeof weeklyItemCreate>) {
  return run<WeeklyItem>(async () => {
    const me = await requireUserForAction();
    const data = weeklyItemCreate.parse(input);
    const weekStart = startOfWeek(data.weekStart);
    const row = await withUser(me.id, async (tx) => {
      const [{ maxOrder }] = await tx
        .select({ maxOrder: max(weeklyItems.sortOrder) })
        .from(weeklyItems)
        .where(and(eq(weeklyItems.userId, me.id), eq(weeklyItems.weekStart, weekStart), eq(weeklyItems.kind, data.kind)));
      const [created] = await tx
        .insert(weeklyItems)
        .values({ ...data, weekStart, userId: me.id, sortOrder: (maxOrder ?? 0) + 1 })
        .returning();
      return created;
    });
    refresh();
    return row;
  });
}

export async function updateWeeklyItem(id: string, patch: z.input<typeof weeklyItemPatch>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = weeklyItemPatch.parse(patch);
    await withUser(me.id, (tx) =>
      tx
        .update(weeklyItems)
        .set({ ...data, updatedAt: new Date() })
        .where(and(eq(weeklyItems.id, id), eq(weeklyItems.userId, me.id))),
    );
    refresh();
  });
}

export async function deleteWeeklyItem(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) => tx.delete(weeklyItems).where(and(eq(weeklyItems.id, id), eq(weeklyItems.userId, me.id))));
    refresh();
  });
}

/**
 * Links a weekly item to an existing task and/or goal (null unlinks). The
 * item keeps its own words; a linked task's completion becomes its state.
 */
export async function linkWeeklyItem(id: string, link: z.input<typeof weeklyItemLink>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = weeklyItemLink.parse(link);
    await withUser(me.id, async (tx) => {
      if (data.taskId) {
        const t = await ownTask(tx, me.id, data.taskId);
        if (t.parentId) throw new UserFacingError("Link the main task, not a subtask.");
      }
      await assertGoal(tx, me.id, data.goalId);
      const [row] = await tx
        .update(weeklyItems)
        .set({ ...data, updatedAt: new Date() })
        .where(and(eq(weeklyItems.id, id), eq(weeklyItems.userId, me.id)))
        .returning({ id: weeklyItems.id });
      if (!row) throw new UserFacingError("That item no longer exists.");
    });
    refresh();
  });
}

/**
 * Turns a weekly priority into a real task on the user's request: creates the
 * task in that week with the item's words and links the item to it. The item
 * itself is kept, unchanged apart from the link.
 */
export async function createTaskFromWeeklyItem(id: string) {
  return run<Task>(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const row = await withUser(me.id, async (tx) => {
      const [item] = await tx.select().from(weeklyItems).where(and(eq(weeklyItems.id, id), eq(weeklyItems.userId, me.id)));
      if (!item) throw new UserFacingError("That item no longer exists.");
      if (item.taskId) throw new UserFacingError("This is already linked to a task.");
      const [{ maxOrder }] = await tx
        .select({ maxOrder: max(tasks.sortOrder) })
        .from(tasks)
        .where(and(eq(tasks.userId, me.id), eq(tasks.weekStart, item.weekStart)));
      const [created] = await tx
        .insert(tasks)
        .values({
          userId: me.id,
          title: item.title,
          weekStart: item.weekStart,
          goalId: item.goalId,
          sortOrder: (maxOrder ?? 0) + 1,
          completedAt: item.done ? new Date() : null,
        })
        .returning();
      await tx.update(weeklyItems).set({ taskId: created.id, updatedAt: new Date() }).where(eq(weeklyItems.id, id));
      return created;
    });
    refresh();
    return row;
  });
}

// ─── Weekly reflection ──────────────────────────────────────────────────────

export async function saveReflection(input: z.input<typeof reflectionInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    const { weekStart, ...fields } = reflectionInput.parse(input);
    const ws = startOfWeek(weekStart);
    await withUser(me.id, (tx) =>
      tx
        .insert(weeklyReflections)
        .values({ userId: me.id, weekStart: ws, ...fields })
        .onConflictDoUpdate({
          target: [weeklyReflections.userId, weeklyReflections.weekStart],
          set: { ...fields, updatedAt: new Date() },
        }),
    );
    refresh();
  });
}

// ─── Activities (gym sessions etc.) ─────────────────────────────────────────

export async function createActivity(input: z.input<typeof activityInput>) {
  return run<Activity>(async () => {
    const me = await requireUserForAction();
    const data = activityInput.parse(input);
    const [row] = await withUser(me.id, (tx) => tx.insert(activities).values({ ...data, userId: me.id }).returning());
    refresh();
    return row;
  });
}

export async function updateActivity(id: string, input: z.input<typeof activityInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = activityInput.parse(input);
    await withUser(me.id, (tx) =>
      tx
        .update(activities)
        .set({ ...data, updatedAt: new Date() })
        .where(and(eq(activities.id, id), eq(activities.userId, me.id))),
    );
    refresh();
  });
}

export async function deleteActivity(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) => tx.delete(activities).where(and(eq(activities.id, id), eq(activities.userId, me.id))));
    refresh();
  });
}

// ─── Books (currently reading) ──────────────────────────────────────────────

export async function createBook(input: z.input<typeof bookInput>) {
  return run<Book>(async () => {
    const me = await requireUserForAction();
    const { today, ...data } = bookInput.parse(input);
    const [row] = await withUser(me.id, (tx) =>
      tx
        .insert(books)
        .values({ ...data, userId: me.id, startedAt: data.status === "reading" ? today : null })
        .returning(),
    );
    refresh();
    return row;
  });
}

export async function updateBook(id: string, input: z.input<typeof bookInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const { today, ...data } = bookInput.parse(input);
    await withUser(me.id, async (tx) => {
      const [existing] = await tx.select().from(books).where(and(eq(books.id, id), eq(books.userId, me.id)));
      if (!existing) throw new UserFacingError("That book no longer exists.");
      const completed = data.status === "completed";
      await tx
        .update(books)
        .set({
          ...data,
          currentPage: completed && data.totalPages ? data.totalPages : data.currentPage,
          startedAt: existing.startedAt ?? (data.status !== "want" ? today : null),
          finishedAt: completed ? (existing.finishedAt ?? today) : null,
          updatedAt: new Date(),
        })
        .where(and(eq(books.id, id), eq(books.userId, me.id)));
    });
    refresh();
  });
}

export async function deleteBook(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) => tx.delete(books).where(and(eq(books.id, id), eq(books.userId, me.id))));
    refresh();
  });
}

// ─── Planning (My Day) ──────────────────────────────────────────────────────

/**
 * Plans a task for a day (e.g. adds it to My Day) or unplans it (day = null).
 * Only the planning date changes: the deadline, title and everything else are
 * left alone. Unplanning keeps the task in the same week as an "anytime" task.
 */
export async function setTaskPlan(id: string, day: string | null) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const d = day === null ? null : isoDate.parse(day);
    await withUser(me.id, async (tx) => {
      const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.userId, me.id)));
      if (!t) throw new UserFacingError("That task no longer exists.");
      await tx
        .update(tasks)
        .set({ day: d, weekStart: d ? startOfWeek(d) : t.weekStart, updatedAt: new Date() })
        .where(and(eq(tasks.id, id), eq(tasks.userId, me.id)));
    });
    refresh();
  });
}
