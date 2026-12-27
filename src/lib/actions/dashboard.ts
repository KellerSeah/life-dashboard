"use server";

import { and, asc, count, eq, max, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withUser, type Tx } from "@/lib/db";
import { dashboardLayouts, userSettings, type DashboardLayout } from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import {
  defaultLayoutConfig,
  layoutConfigSchema,
  LAYOUT_PRESET_IDS,
  MAX_LAYOUTS,
  normaliseLayout,
  presetLayout,
  type LayoutConfig,
} from "@/lib/dashboard";
import { layoutName, uuid } from "@/lib/schemas";
import { run, UserFacingError } from "./run";

// Pattern: verified session → Zod → withUser (RLS) → explicit owner filter.
//
// Concurrency: every layout save names the revision it was based on and only
// succeeds if that is still the stored revision (optimistic locking). A save
// from a stale device is refused with a message, and the editor keeps the
// unsaved draft so nothing is silently lost or overwritten.

const refresh = () => revalidatePath("/", "layout");

const CONFLICT = "This layout was changed on another device. Reload to get the latest version (your edits stay on screen until you do).";

async function ownLayout(tx: Tx, userId: string, id: string) {
  const [l] = await tx.select().from(dashboardLayouts).where(and(eq(dashboardLayouts.id, id), eq(dashboardLayouts.userId, userId)));
  if (!l) throw new UserFacingError("That layout no longer exists.");
  return l;
}

async function setActive(tx: Tx, userId: string, layoutId: string | null) {
  await tx
    .insert(userSettings)
    .values({ userId, activeLayoutId: layoutId })
    .onConflictDoUpdate({ target: userSettings.userId, set: { activeLayoutId: layoutId, updatedAt: new Date() } });
}

async function insertLayout(tx: Tx, userId: string, name: string, config: LayoutConfig) {
  const [{ n, maxOrder }] = await tx
    .select({ n: count(), maxOrder: max(dashboardLayouts.sortOrder) })
    .from(dashboardLayouts)
    .where(eq(dashboardLayouts.userId, userId));
  if (n >= MAX_LAYOUTS) throw new UserFacingError(`You can keep up to ${MAX_LAYOUTS} layouts.`);
  const [row] = await tx
    .insert(dashboardLayouts)
    .values({ userId, name, config, sortOrder: (maxOrder ?? 0) + 1 })
    .returning();
  return row;
}

export async function saveLayout(id: string, baseRevision: number, config: unknown) {
  return run<DashboardLayout>(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const rev = z.number().int().min(1).parse(baseRevision);
    const cfg = normaliseLayout(layoutConfigSchema.parse(config));
    const row = await withUser(me.id, async (tx) => {
      await ownLayout(tx, me.id, id);
      const [updated] = await tx
        .update(dashboardLayouts)
        .set({ config: cfg, revision: rev + 1, updatedAt: new Date() })
        .where(and(eq(dashboardLayouts.id, id), eq(dashboardLayouts.userId, me.id), eq(dashboardLayouts.revision, rev)))
        .returning();
      if (!updated) throw new UserFacingError(CONFLICT);
      return updated;
    });
    refresh();
    return row;
  });
}

const createSource = z.union([
  z.object({ preset: z.enum(LAYOUT_PRESET_IDS) }).strict(),
  z.object({ copyOf: uuid }).strict(),
  z.object({ blank: z.literal(true) }).strict(),
]);

/** Creates a layout from a preset, a copy of another layout, or the default, and switches to it. */
export async function createLayout(name: string, source: z.input<typeof createSource>) {
  return run<DashboardLayout>(async () => {
    const me = await requireUserForAction();
    const n = layoutName.parse(name);
    const src = createSource.parse(source);
    const row = await withUser(me.id, async (tx) => {
      let config: LayoutConfig;
      if ("copyOf" in src) config = normaliseLayout((await ownLayout(tx, me.id, src.copyOf)).config);
      else if ("preset" in src) config = presetLayout(src.preset);
      else config = defaultLayoutConfig();
      const created = await insertLayout(tx, me.id, n, config);
      await setActive(tx, me.id, created.id);
      return created;
    });
    refresh();
    return row;
  });
}

export async function renameLayout(id: string, name: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const n = layoutName.parse(name);
    await withUser(me.id, (tx) =>
      tx
        .update(dashboardLayouts)
        .set({ name: n, updatedAt: new Date() })
        .where(and(eq(dashboardLayouts.id, id), eq(dashboardLayouts.userId, me.id))),
    );
    refresh();
  });
}

export async function setActiveLayout(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, async (tx) => {
      await ownLayout(tx, me.id, id);
      await setActive(tx, me.id, id);
    });
    refresh();
  });
}

/**
 * Deletes a layout (only the arrangement; no records). If it was active, the
 * next layout becomes active; if it was the last one, a default is created.
 */
export async function deleteLayout(id: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    await withUser(me.id, async (tx) => {
      await ownLayout(tx, me.id, id);
      const [next] = await tx
        .select({ id: dashboardLayouts.id })
        .from(dashboardLayouts)
        .where(and(eq(dashboardLayouts.userId, me.id), ne(dashboardLayouts.id, id)))
        .orderBy(asc(dashboardLayouts.sortOrder))
        .limit(1);
      await tx.delete(dashboardLayouts).where(and(eq(dashboardLayouts.id, id), eq(dashboardLayouts.userId, me.id)));
      if (next) {
        if (me.workspace.activeLayoutId === id || !me.workspace.activeLayoutId) await setActive(tx, me.id, next.id);
      } else {
        const created = await insertLayout(tx, me.id, "My dashboard", defaultLayoutConfig());
        await setActive(tx, me.id, created.id);
      }
    });
    refresh();
  });
}

/** Restores the default widgets in a layout. Never touches tasks, events or other records. */
export async function resetLayout(id: string, baseRevision: number) {
  return run<DashboardLayout>(async () => {
    const me = await requireUserForAction();
    uuid.parse(id);
    const rev = z.number().int().min(1).parse(baseRevision);
    const row = await withUser(me.id, async (tx) => {
      await ownLayout(tx, me.id, id);
      const [updated] = await tx
        .update(dashboardLayouts)
        .set({ config: defaultLayoutConfig(), revision: rev + 1, updatedAt: new Date() })
        .where(and(eq(dashboardLayouts.id, id), eq(dashboardLayouts.userId, me.id), eq(dashboardLayouts.revision, rev)))
        .returning();
      if (!updated) throw new UserFacingError(CONFLICT);
      return updated;
    });
    refresh();
    return row;
  });
}
