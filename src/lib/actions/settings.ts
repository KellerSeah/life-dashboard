"use server";

import { and, eq, max, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { withUser } from "@/lib/db";
import { profiles, taskCategories, userSettings, type TaskCategory } from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import { categoryInput, preferencesInput, profileInput, reminderInput, uuid } from "@/lib/schemas";
import { run, UserFacingError } from "./run";

// Same pattern as planner.ts: verified session → Zod → withUser (RLS) → explicit owner filter.

const refresh = () => revalidatePath("/", "layout");

export async function updateProfile(input: { name: string }) {
  return run(async () => {
    const me = await requireUserForAction();
    const data = profileInput.parse(input);
    await withUser(me.id, (tx) =>
      tx.update(profiles).set({ ...data, updatedAt: new Date() }).where(eq(profiles.id, me.id)),
    );
    refresh();
  });
}

export async function updatePreferences(input: { currency: string; timezone: string }) {
  return run(async () => {
    const me = await requireUserForAction();
    const data = preferencesInput.parse(input);
    await withUser(me.id, (tx) =>
      tx
        .insert(userSettings)
        .values({ userId: me.id, ...data })
        .onConflictDoUpdate({ target: userSettings.userId, set: { ...data, updatedAt: new Date() } }),
    );
    refresh();
  });
}

export async function saveReminder(text: string | null) {
  return run(async () => {
    const me = await requireUserForAction();
    const reminder = reminderInput.parse(text);
    await withUser(me.id, (tx) =>
      tx
        .insert(userSettings)
        .values({ userId: me.id, reminder })
        .onConflictDoUpdate({ target: userSettings.userId, set: { reminder, updatedAt: new Date() } }),
    );
    refresh();
  });
}

// ─── Task categories ────────────────────────────────────────────────────────

export async function createCategory(input: { name: string; color: string }) {
  return run<TaskCategory>(async () => {
    const me = await requireUserForAction();
    const data = categoryInput.parse(input);
    const row = await withUser(me.id, async (tx) => {
      const [existing] = await tx
        .select({ id: taskCategories.id })
        .from(taskCategories)
        .where(and(eq(taskCategories.userId, me.id), eq(taskCategories.name, data.name)));
      if (existing) throw new UserFacingError("You already have a category with that name.");
      const [{ maxOrder }] = await tx
        .select({ maxOrder: max(taskCategories.sortOrder) })
        .from(taskCategories)
        .where(eq(taskCategories.userId, me.id));
      const [created] = await tx
        .insert(taskCategories)
        .values({ ...data, userId: me.id, sortOrder: (maxOrder ?? 0) + 1 })
        .returning();
      return created;
    });
    refresh();
    return row;
  });
}

export async function updateCategory(id: string, input: { name: string; color: string }) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const data = categoryInput.parse(input);
    await withUser(me.id, async (tx) => {
      const [clash] = await tx
        .select({ id: taskCategories.id })
        .from(taskCategories)
        .where(and(eq(taskCategories.userId, me.id), eq(taskCategories.name, data.name), ne(taskCategories.id, id)));
      if (clash) throw new UserFacingError("You already have a category with that name.");
      await tx
        .update(taskCategories)
        .set({ ...data, updatedAt: new Date() })
        .where(and(eq(taskCategories.id, id), eq(taskCategories.userId, me.id)));
    });
    refresh();
  });
}

/** Tasks in a deleted category are kept and become uncategorised (FK ON DELETE SET NULL). */
export async function deleteCategory(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, (tx) =>
      tx.delete(taskCategories).where(and(eq(taskCategories.id, id), eq(taskCategories.userId, me.id))),
    );
    refresh();
  });
}
