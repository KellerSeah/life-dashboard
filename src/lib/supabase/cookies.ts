/**
 * Cookie options forced onto every Supabase auth cookie. @supabase/ssr defaults
 * to httpOnly:false (so a browser client can read the session); this app never
 * uses a browser client, so tokens are kept out of reach of page JavaScript.
 */
export const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  /** Upper bound on cookie lifetime; Supabase's session settings and our absolute limit still apply. */
  maxAge: 60 * 60 * 24 * 30,
};

export function hardenCookie<T extends Record<string, unknown> | undefined>(options: T) {
  return { ...(options ?? {}), ...AUTH_COOKIE_OPTIONS, maxAge: Math.min(Number(options?.maxAge ?? AUTH_COOKIE_OPTIONS.maxAge), AUTH_COOKIE_OPTIONS.maxAge) };
}
