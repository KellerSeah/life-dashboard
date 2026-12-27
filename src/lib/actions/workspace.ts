"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { withUser } from "@/lib/db";
import { userSettings } from "@/lib/db/schema";
import { requireUserForAction } from "@/lib/auth/session";
import { DEFAULT_APPEARANCE } from "@/lib/appearance";
import { landingCandidates, resolveModules, toPrefs, type ModulePref } from "@/lib/modules";
import { appearanceInput, landingPageInput, mobileNavInput, modulesInput, onboardingInput } from "@/lib/schemas";
import { run, UserFacingError } from "./run";

// Same pattern as planner.ts: verified session → Zod → withUser (RLS) → explicit owner filter.
// Module choices are normalised through resolveModules() before they're stored,
// so the database only ever holds known ids with valid config.

type SettingsPatch = Partial<typeof userSettings.$inferInsert>;

const refresh = () => revalidatePath("/", "layout");

async function patchSettings(userId: string, patch: SettingsPatch) {
  await withUser(userId, (tx) =>
    tx
      .insert(userSettings)
      .values({ ...patch, userId })
      .onConflictDoUpdate({ target: userSettings.userId, set: { ...patch, updatedAt: new Date() } }),
  );
}

const normalise = (mods: ModulePref[]) => toPrefs(resolveModules(mods));

/** Throws unless `landing` is a page that is on and built under `mods`. */
function assertLanding(mods: ModulePref[] | null, landing: string) {
  if (landing === "home") return;
  if (!landingCandidates(resolveModules(mods)).some((m) => m.id === landing)) {
    throw new UserFacingError("That page is turned off or not available yet.");
  }
}

export async function updateAppearance(input: z.input<typeof appearanceInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    const data = appearanceInput.parse(input);
    if (!Object.keys(data).length) return;
    await patchSettings(me.id, data);
    refresh();
  });
}

export async function saveModules(input: z.input<typeof modulesInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    const modules = normalise(modulesInput.parse(input));
    // If the start page was just turned off, fall back to Home.
    const landing = landingCandidates(resolveModules(modules)).some((m) => m.id === me.workspace.landingPage)
      ? me.workspace.landingPage
      : "home";
    await patchSettings(me.id, { modules, landingPage: landing });
    refresh();
  });
}

/** Saves the mobile bottom-bar destinations. `null` restores the defaults. */
export async function saveMobileNav(input: z.input<typeof mobileNavInput> | null) {
  return run(async () => {
    const me = await requireUserForAction();
    if (input === null) {
      await patchSettings(me.id, { mobileNav: null });
      refresh();
      return;
    }
    const ids = mobileNavInput.parse(input);
    const eligible = new Set<string>(landingCandidates(resolveModules(me.workspace.modules)).map((m) => m.id));
    if (!ids.every((id) => eligible.has(id))) throw new UserFacingError("That page is turned off or not available yet.");
    await patchSettings(me.id, { mobileNav: ids });
    refresh();
  });
}

export async function setLandingPage(input: string) {
  return run(async () => {
    const me = await requireUserForAction();
    const landingPage = landingPageInput.parse(input);
    assertLanding(me.workspace.modules, landingPage);
    await patchSettings(me.id, { landingPage });
    refresh();
  });
}

export async function completeOnboarding(input: z.input<typeof onboardingInput>) {
  return run(async () => {
    const me = await requireUserForAction();
    const data = onboardingInput.parse(input);
    const modules = normalise(data.modules);
    assertLanding(modules, data.landingPage);
    await patchSettings(me.id, {
      ...data.appearance,
      modules,
      landingPage: data.landingPage,
      workspacePreset: data.preset,
      onboardedAt: new Date(),
    });
    refresh();
  });
}

export async function skipOnboarding() {
  return run(async () => {
    const me = await requireUserForAction();
    await patchSettings(me.id, { onboardedAt: new Date() });
    refresh();
  });
}

/** Restores modules, sidebar order, Home widgets, appearance and start page. Keeps all data. */
export async function resetWorkspace() {
  return run(async () => {
    const me = await requireUserForAction();
    await withUser(me.id, (tx) =>
      tx
        .update(userSettings)
        .set({ ...DEFAULT_APPEARANCE, modules: null, dashboardLayout: null, landingPage: "home", updatedAt: new Date() })
        .where(eq(userSettings.userId, me.id)),
    );
    refresh();
  });
}
