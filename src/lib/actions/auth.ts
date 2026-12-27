"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { allowedEmails, requireEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ensureProfile, nameFromEmail, requireUserForAction, UnauthorizedError } from "@/lib/auth/session";
import { checkAccountPolicy } from "@/lib/auth/policy";
import { clientIp, enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { safeNextPath } from "@/lib/security-headers";
import {
  changePasswordSchema,
  resetRequestSchema,
  setPasswordSchema,
  signInSchema,
  totpCode,
  uuid,
} from "@/lib/schemas";
import { logError, run, UserFacingError } from "./run";

/*
 * Authentication is delegated to Supabase Auth — this file contains no
 * password hashing or token crypto. All calls happen server-side; session
 * tokens only ever live in HttpOnly cookies.
 */

export type AuthFormState = { error?: string; notice?: string; fields?: Record<string, string> } | undefined;

const GENERIC_LOGIN_ERROR = "Incorrect email or password.";

// ─── Sign in ────────────────────────────────────────────────────────────────

export async function signInAction(_: AuthFormState, form: FormData): Promise<AuthFormState> {
  const raw = { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? ""), timezone: String(form.get("timezone") ?? "") };
  const fields = { email: raw.email.slice(0, 254) };
  const parsed = signInSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message, fields };
  const { email, password, timezone } = parsed.data;

  try {
    await enforceRateLimit("loginPerIp", await clientIp());
    await enforceRateLimit("loginPerEmail", email);
  } catch (err) {
    if (err instanceof RateLimitError) return { error: err.message, fields };
    logError("signIn", err);
    return { error: "Sign-in is temporarily unavailable.", fields };
  }

  const env = requireEnv();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { error: GENERIC_LOGIN_ERROR, fields };

  // Owner allow-list: a valid account that isn't the owner is refused with the
  // same generic message, and its new session is revoked immediately.
  if (checkAccountPolicy(data.user, env) === "forbidden") {
    await supabase.auth.signOut({ scope: "local" });
    return { error: GENERIC_LOGIN_ERROR, fields };
  }

  try {
    await ensureProfile(data.user.id, nameFromEmail(email), timezone);
  } catch (err) {
    logError("ensureProfile", err);
  }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") redirect("/login/mfa");
  redirect("/start");
}

export async function verifyMfaAction(_: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = totpCode.safeParse(String(form.get("code") ?? ""));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const next = safeNextPath(String(form.get("next") ?? ""), "/start");

  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect("/login");

  try {
    await enforceRateLimit("mfaPerUser", userData.user.id);
  } catch (err) {
    if (err instanceof RateLimitError) return { error: err.message };
    logError("mfa", err);
    return { error: "Verification is temporarily unavailable." };
  }

  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp.find((f) => f.status === "verified");
  if (!factor) redirect("/start");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data });
  if (error) return { error: "That code didn't work. Check your authenticator app and try again." };
  redirect(next);
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  // Revokes this session's refresh token on the server and clears the cookies.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

export async function signOutEverywhereAction() {
  await requireUserForAction();
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "global" });
  redirect("/login?reason=signed-out-everywhere");
}

// ─── Password reset (forgot password) ───────────────────────────────────────

async function siteOrigin(): Promise<string> {
  const env = requireEnv();
  if (env.SITE_URL) return env.SITE_URL.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production") throw new Error("SITE_URL must be set in production");
  // Development only. Supabase additionally rejects redirect URLs that aren't allow-listed.
  const h = await headers();
  return `http://${h.get("host") ?? "localhost:3000"}`;
}

const RESET_NOTICE = "If that email belongs to this dashboard's owner, a reset link is on its way. It expires in one hour.";

export async function requestPasswordResetAction(_: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = resetRequestSchema.safeParse({ email: String(form.get("email") ?? "") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { email } = parsed.data;

  try {
    await enforceRateLimit("resetPerIp", await clientIp());
    await enforceRateLimit("resetPerEmail", email);
  } catch (err) {
    if (err instanceof RateLimitError) return { error: err.message };
    logError("reset", err);
    return { error: "Password reset is temporarily unavailable." };
  }

  const env = requireEnv();
  const allowed = allowedEmails(env);
  // Same response whether or not the account exists (no user enumeration).
  if (allowed.includes(email)) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${await siteOrigin()}/auth/callback?next=/reset-password`,
    });
    if (error) logError("reset", { name: "AuthError", code: error.code, message: error.message });
  }
  return { notice: RESET_NOTICE };
}

/** Set a new password from a recovery session (MFA is enforced first by the middleware). */
export async function setNewPasswordAction(_: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = setPasswordSchema.safeParse({ password: String(form.get("password") ?? ""), confirm: String(form.get("confirm") ?? "") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    await requireUserForAction();
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/login");
    throw err;
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { error: error.code === "same_password" ? "Choose a password you haven't used here." : "Couldn't update your password. Please try again." };
  await supabase.auth.signOut({ scope: "others" });
  redirect("/?notice=password-updated");
}

// ─── Account security (signed in) ───────────────────────────────────────────

/**
 * Re-authenticates with the current password using a separate, non-persisting
 * client, so the user's real session (and its MFA level) is untouched. The
 * temporary session is revoked immediately.
 */
async function verifyCurrentPassword(email: string, password: string) {
  const env = requireEnv();
  const temp = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await temp.auth.signInWithPassword({ email, password });
  if (data.session) await temp.auth.signOut({ scope: "local" });
  if (error || !data.user) throw new UserFacingError("Your current password is incorrect.");
}

export async function changePasswordAction(input: { current: string; next: string; confirm: string }) {
  return run(async () => {
    const me = await requireUserForAction();
    await enforceRateLimit("passwordChangePerUser", me.id);
    const data = changePasswordSchema.parse(input);
    await verifyCurrentPassword(me.email, data.current);
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.updateUser({ password: data.next, current_password: data.current });
    if (error) throw new UserFacingError("Couldn't change your password. Please try again.");
    // Every other device must sign in again with the new password.
    await supabase.auth.signOut({ scope: "others" });
  });
}

export async function startMfaEnrollment() {
  return run(async () => {
    const me = await requireUserForAction();
    if (me.mfaEnrolled) throw new UserFacingError("Two-factor authentication is already on.");
    const supabase = await createSupabaseServerClient();
    // Discard any half-finished enrolment first.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const f of existing?.all ?? []) {
      if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${Date.now()}` });
    if (error || !data) throw new UserFacingError("Couldn't start two-factor setup. Check that TOTP is enabled in Supabase.");
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
  });
}

export async function confirmMfaEnrollment(factorId: string, code: string) {
  return run(async () => {
    const me = await requireUserForAction();
    uuid.parse(factorId);
    const c = totpCode.parse(code);
    await enforceRateLimit("mfaPerUser", me.id);
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: c });
    if (error) throw new UserFacingError("That code didn't work. Check the time on your phone and try again.");
  });
}

export async function removeMfa(currentPassword: string) {
  return run(async () => {
    const me = await requireUserForAction(); // already at AAL2 if MFA is on
    await enforceRateLimit("passwordChangePerUser", me.id);
    if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 200) {
      throw new UserFacingError("Enter your current password.");
    }
    await verifyCurrentPassword(me.email, currentPassword);
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.mfa.listFactors();
    for (const f of data?.all ?? []) await supabase.auth.mfa.unenroll({ factorId: f.id });
  });
}
