import type { SupabaseClient, User } from "@supabase/supabase-js";
import { allowedEmails, type Env } from "@/lib/env";

/**
 * Pure session policy shared by the middleware and server code: owner
 * allow-list, absolute session age, and MFA assurance level.
 */
export type AuthState =
  | { status: "unconfigured" }
  | { status: "anonymous" }
  | { status: "forbidden" }
  | { status: "expired" }
  | { status: "mfa_required"; userId: string }
  | { status: "authenticated"; userId: string; email: string; mfaEnrolled: boolean; displayName?: string };

export function checkAccountPolicy(user: Pick<User, "email" | "last_sign_in_at">, env: Env, now = Date.now()) {
  const email = (user.email ?? "").toLowerCase();
  const allowed = allowedEmails(env);
  if (!allowed.includes(email)) return "forbidden" as const;
  const lastSignIn = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : 0;
  if (!lastSignIn || now - lastSignIn > env.MAX_SESSION_AGE_DAYS * 86_400_000) return "expired" as const;
  return "ok" as const;
}

/** Reads the `aal` claim of an access token. Only call with a token the Auth server has verified. */
export function tokenAal(accessToken: string): string | null {
  try {
    // atob, not Buffer: this also runs in the Edge runtime (middleware).
    const part = (accessToken.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "=")));
    return typeof json?.aal === "string" ? json.aal : null;
  } catch {
    return null;
  }
}

/**
 * Applies the account policy and the MFA requirement to a user returned by
 * `auth.getUser(accessToken)`, which the Auth server has just verified.
 *
 * The MFA decision uses only verified inputs: the factors on that user
 * record, and the `aal` claim of the token the Auth server accepted. It must
 * not use `auth.mfa.getAuthenticatorAssuranceLevel()` without a token: that
 * reads the factor list from the session cookie, which the browser can edit,
 * so a cookie with the factors removed would skip the MFA step.
 */
export function evaluateUser(user: User, env: Env, accessToken: string): AuthState {
  const policy = checkAccountPolicy(user, env);
  if (policy !== "ok") return { status: policy };
  const enrolled = (user.factors ?? []).some((f) => f.status === "verified");
  if (enrolled && tokenAal(accessToken) !== "aal2") return { status: "mfa_required", userId: user.id };
  const displayName = typeof user.user_metadata?.name === "string" ? user.user_metadata.name : undefined;
  return {
    status: "authenticated",
    userId: user.id,
    email: (user.email ?? "").toLowerCase(),
    mfaEnrolled: enrolled,
    displayName,
  };
}

/**
 * Verifies the session with the Supabase Auth server and evaluates it.
 * `getSession()` reads the cookie and refreshes an expired access token;
 * `getUser(token)` then has the Auth server verify exactly that token (this
 * catches signed-out and revoked sessions), and the MFA level is read from it.
 */
export async function verifySession(
  supabase: SupabaseClient,
  env: Env,
): Promise<{ state: AuthState; user: User | null }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return { state: { status: "anonymous" }, user: null };
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return { state: { status: "anonymous" }, user: null };
  return { state: evaluateUser(data.user, env, token), user: data.user };
}

/**
 * The middleware's quick check: verifies the access token's signature and
 * expiry locally against the project's published signing key (`getClaims()`,
 * asymmetric keys; the key set is fetched once and cached), refreshing an
 * expired session first. It makes no request to the Auth server, so it
 * doesn't notice a session revoked within the token's lifetime, and it
 * doesn't evaluate MFA or session age.
 *
 * That's acceptable only because it never authorises data access: every
 * page, layout, server action and route handler runs `verifySession()` (Auth
 * server check, allow-list, session age, MFA) before reading or writing
 * anything. The middleware uses this result only to route requests.
 * If the project falls back to symmetric (HS256) keys, getClaims() calls the
 * Auth server itself, which is slower but just as safe.
 */
export async function checkTokenLocally(
  supabase: SupabaseClient,
  env: Env,
): Promise<{ status: "anonymous" } | { status: "forbidden" } | { status: "signed_in" }> {
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return { status: "anonymous" };
  const allowed = allowedEmails(env);
  const email = String(claims.email ?? "").toLowerCase();
  if (!allowed.includes(email)) return { status: "forbidden" };
  return { status: "signed_in" };
}
