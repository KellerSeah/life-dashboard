"use server";

import { and, count, eq, isNull, max } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { withUser } from "@/lib/db";
import { habitCheckins, habits, type Habit } from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import { addDays, todayInTimeZone } from "@/lib/dates";
import { withScheduleChange } from "@/lib/habits";
import { checkinInput, habitInput, uuid } from "@/lib/schemas";
import { run, UserFacingError } from "./run";

// Pattern: verified session → Zod → withUser (RLS) → explicit owner filter.
// Check-ins reference habits through a same-owner composite FK, and the
// database allows at most one per habit per date.

const refresh = () => revalidatePath("/", "layout");

const MAX_HABITS = 100;

export async function createHabit(input: z.input<typeof habitInput>) {
  return run<Habit>(async () => {
    const me = await requireUserForAction();
    const data = habitInput.parse(input);
    const today = todayInTimeZone(me.timezone);
    const row = await withUser(me.id, async (tx) => {
      const [{ n, maxOrder }] = await tx
        .select({ n: count(), maxOrder: max(habits.sortOrder) })
        .from(habits)
        .where(eq(habits.userId, me.id));
      if (n >= MAX_HABITS) throw new UserFacingError(`You can have up to ${MAX_HABITS} habits.`);
      const [created] = await tx
        .insert(habits)
        .values({ ...data, userId: me.id, scheduleHistory: [{ from: today, days: data.schedule }], sortOrder: (maxOrder ?? 0) + 1 })
        .returning();
      return created;
    });
    refresh();
    return row;
  });
}

/** Schedule changes take effect from today; earlier days keep their old schedule. */
export async function updateHabit(id: string, input: z.input<typeof habitInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = habitInput.parse(input);
    const today = todayInTimeZone(me.timezone);
    await withUser(me.id, async (tx) => {
      const [h] = await tx.select().from(habits).where(and(eq(habits.id, id), eq(habits.userId, me.id)));
      if (!h) throw new UserFacingError("That habit no longer exists.");
      await tx
        .update(habits)
        .set({ ...data, scheduleHistory: withScheduleChange(h.scheduleHistory, data.schedule, today), updatedAt: new Date() })
        .where(and(eq(habits.id, id), eq(habits.userId, me.id)));
    });
    refresh();
  });
}

/** Archiving hides a habit and keeps its history; unarchiving brings it back. */
export async function setHabitArchived(id: string, archived: boolean) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    if (typeof archived !== "boolean") throw new UserFacingError("Invalid request.");
    await withUser(me.id, (tx) =>
      tx
        .update(habits)
        .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
        .where(and(eq(habits.id, id), eq(habits.userId, me.id))),
    );
    refresh();
  });
}

/** Permanently deletes a habit and all its check-ins (cascade). The UI confirms first. */
export async function deleteHabit(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) => tx.delete(habits).where(and(eq(habits.id, id), eq(habits.userId, me.id))));
    refresh();
  });
}

/**
 * Checks a habit in (or out) for a local date. Future dates are refused; the
 * past can be corrected up to a year back.
 */
export async function setCheckin(input: z.input<typeof checkinInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    const { habitId, date, done } = checkinInput.parse(input);
    const today = todayInTimeZone(me.timezone);
    if (date > today) throw new UserFacingError("You can't check in for a future day.");
    if (date < addDays(today, -366)) throw new UserFacingError("That day is too far back to change.");
    await withUser(me.id, async (tx) => {
      const [h] = await tx
        .select({ id: habits.id })
        .from(habits)
        .where(and(eq(habits.id, habitId), eq(habits.userId, me.id), isNull(habits.archivedAt)));
      if (!h) throw new UserFacingError("That habit no longer exists.");
      if (done) {
        await tx.insert(habitCheckins).values({ userId: me.id, habitId, date }).onConflictDoNothing();
      } else {
        await tx
          .delete(habitCheckins)
          .where(and(eq(habitCheckins.habitId, habitId), eq(habitCheckins.date, date), eq(habitCheckins.userId, me.id)));
      }
    });
    refresh();
  });
}
