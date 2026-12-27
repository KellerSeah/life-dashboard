import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { verifySession, type AuthState } from "./policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { withUser } from "@/lib/db";
import { profiles, taskCategories, userSettings, type StoredModulePref } from "@/lib/db/schema";
import { ACCENT_IDS, DENSITY_IDS, HEX_RE, THEMES, type Appearance } from "@/lib/appearance";
import { DEFAULT_CATEGORIES } from "@/lib/defaults";
import { isValidTimeZone } from "@/lib/dates";
import { timed } from "@/lib/perf";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  timezone: string;
  currency: string;
  mfaEnrolled: boolean;
  workspace: WorkspacePrefs;
};

/**
 * The user's customisation, as stored (plain data, safe to pass to client
 * components). Resolve modules with `resolveModules()` from src/lib/modules.
 */
export type WorkspacePrefs = {
  modules: StoredModulePref[] | null;
  appearance: Appearance;
  landingPage: string;
  preset: string | null;
  onboarded: boolean;
  activeLayoutId: string | null;
  /** Mobile bottom-bar destinations as stored; resolve with `resolveMobileNav()`. */
  mobileNav: string[] | null;
};

/** Values outside the allowed set (e.g. from an older build) fall back to defaults. */
function toWorkspacePrefs(s: typeof userSettings.$inferSelect): WorkspacePrefs {
  const oneOf = <T extends string>(v: string, allowed: readonly T[], fallback: T): T =>
    (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  return {
    modules: Array.isArray(s.modules) ? s.modules : null,
    appearance: {
      theme: oneOf(s.theme, THEMES, "dark"),
      accent: oneOf(s.accent, ACCENT_IDS, "neutral"),
      accentCustom: s.accentCustom && HEX_RE.test(s.accentCustom) ? s.accentCustom : null,
      density: oneOf(s.density, DENSITY_IDS, "balanced"),
      reducedMotion: s.reducedMotion,
    },
    landingPage: s.landingPage,
    preset: s.workspacePreset,
    onboarded: !!s.onboardedAt,
    activeLayoutId: s.activeLayoutId,
    mobileNav: Array.isArray(s.mobileNav) ? s.mobileNav.filter((v): v is string => typeof v === "string") : null,
  };
}

/**
 * Verifies the session with Supabase Auth on every request (`getUser()` hits
 * the Auth server, so signed-out / revoked sessions fail immediately), then
 * applies the owner allow-list, the absolute session age and the MFA level.
 * Cached per request.
 */
export const getAuthState = cache(async (): Promise<AuthState> => {
  const env = getEnv();
  if (!env) return { status: "unconfigured" };
  const supabase = await createSupabaseServerClient();
  const { state } = await timed("auth verify (page)", () => verifySession(supabase, env));
  return state;
});

/** Creates the profile, settings and default categories on first sign-in. Idempotent. */
export async function ensureProfile(userId: string, fallbackName: string, timezone?: string) {
  const tz = timezone && isValidTimeZone(timezone) ? timezone : "UTC";
  await withUser(userId, async (tx) => {
    await tx.insert(profiles).values({ id: userId, name: fallbackName.slice(0, 80) || "there" }).onConflictDoNothing();
    const created = await tx
      .insert(userSettings)
      .values({ userId, timezone: tz })
      .onConflictDoNothing()
      .returning({ userId: userSettings.userId });
    if (created.length) {
      await tx
        .insert(taskCategories)
        .values(DEFAULT_CATEGORIES.map((c, i) => ({ ...c, userId, sortOrder: i })))
        .onConflictDoNothing();
    }
  });
}

const nameFromEmail = (email: string) => {
  const local = email.split("@")[0] ?? "";
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "there";
};

/** The signed-in owner with profile + settings, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const state = await getAuthState();
  if (state.status !== "authenticated") return null;
  const load = () =>
    withUser(state.userId, async (tx) => {
      const [[p], [s]] = await Promise.all([
        tx.select().from(profiles).where(eq(profiles.id, state.userId)),
        tx.select().from(userSettings).where(eq(userSettings.userId, state.userId)),
      ]);
      return { p, s };
    }, "currentUser");
  let { p, s } = await load();
  if (!p || !s) {
    await ensureProfile(state.userId, state.displayName ?? nameFromEmail(state.email));
    ({ p, s } = await load());
  }
  return {
    id: state.userId,
    email: state.email,
    name: p.name,
    timezone: s.timezone,
    currency: s.currency,
    mfaEnrolled: state.mfaEnrolled,
    workspace: toWorkspacePrefs(s),
  };
});

/** For pages and layouts: redirects unless fully authenticated (incl. MFA). */
export async function requireUser(): Promise<SessionUser> {
  const state = await getAuthState();
  switch (state.status) {
    case "unconfigured":
      redirect("/not-configured");
    case "mfa_required":
      redirect("/login/mfa");
    case "forbidden":
    case "expired":
    case "anonymous":
      redirect("/login");
  }
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For server actions and route handlers: throws instead of redirecting. */
export async function requireUserForAction(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

export class UnauthorizedError extends Error {
  constructor() {
    super("Your session has expired. Please sign in again.");
  }
}

export { nameFromEmail };
