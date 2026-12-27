import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getEnv } from "@/lib/env";
import { checkTokenLocally, verifySession } from "@/lib/auth/policy";
import { AUTH_COOKIE_OPTIONS, hardenCookie } from "@/lib/supabase/cookies";
import { buildCsp } from "@/lib/security-headers";
import { timed } from "@/lib/perf";
import { publicUrl } from "@/lib/public-url";

/** Reachable without a session. Everything else is private. */
const PUBLIC_PATHS = ["/login", "/forgot-password", "/auth/callback", "/not-configured"];
/** Reachable with a session that still needs its MFA step. */
const MFA_PATHS = ["/login/mfa"];
/** Signed-in users are sent home from these. */
const GUEST_ONLY = ["/login", "/forgot-password"];

const matches = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * First line of defence (the server re-verifies in layouts, actions and route
 * handlers): sets the CSP nonce, refreshes the Supabase session cookie,
 * enforces sign-in, the owner allow-list, session age and MFA.
 */
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV !== "production" });

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);

  let res = NextResponse.next({ request: { headers: requestHeaders } });
  const finish = (r: NextResponse) => {
    r.headers.set("Content-Security-Policy", csp);
    return r;
  };
  const redirectTo = (to: string) => {
    const r = NextResponse.redirect(publicUrl(to, req.url, getEnv()?.SITE_URL));
    // Carry any refreshed / cleared auth cookies onto the redirect.
    for (const c of res.cookies.getAll()) r.cookies.set(c);
    return finish(r);
  };
  const unauthorized = () => finish(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
  const isApi = path.startsWith("/api/");

  // The health check needs no session and returns no data (see its route).
  if (path === "/api/health") return finish(res);

  const env = getEnv();
  if (!env) {
    if (path === "/not-configured") return finish(res);
    return isApi ? finish(NextResponse.json({ error: "Not configured" }, { status: 503 })) : redirectTo("/not-configured");
  }
  if (path === "/not-configured") return redirectTo("/");

  const supabase = createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) req.cookies.set(name, value);
        res = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options } of list) res.cookies.set(name, value, hardenCookie(options));
      },
    },
  });

  // Sign-in, MFA and callback routes get the full check (Auth server, session
  // age, MFA), because they decide where a session in a special state goes.
  // Everywhere else a local token check is enough for routing: the page,
  // action or route handler always runs the full check before any data
  // access, and sends expired, blocked or MFA-pending sessions to /login,
  // where this full check then applies.
  const full = matches(path, GUEST_ONLY) || path === "/auth/callback";
  const quick = full ? null : await timed("auth local (middleware)", () => checkTokenLocally(supabase, env));
  const state =
    quick && quick.status !== "signed_in"
      ? quick
      : quick
        ? ({ status: "authenticated" } as const)
        : (await timed("auth verify (middleware)", () => verifySession(supabase, env))).state;

  if (state.status === "forbidden" || state.status === "expired") {
    await supabase.auth.signOut({ scope: "local" });
    return isApi ? unauthorized() : redirectTo(`/login?reason=${state.status}`);
  }

  if (state.status === "anonymous") {
    if (matches(path, PUBLIC_PATHS)) return finish(res);
    return isApi ? unauthorized() : redirectTo("/login");
  }

  if (state.status === "mfa_required") {
    if (matches(path, MFA_PATHS) || path === "/auth/callback") return finish(res);
    if (isApi) return unauthorized();
    const next = req.method === "GET" && path !== "/" ? `?next=${encodeURIComponent(path)}` : "";
    return redirectTo(`/login/mfa${next}`);
  }

  // Fully authenticated.
  if (matches(path, GUEST_ONLY)) return redirectTo("/"); // includes /login/mfa
  return finish(res);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|robots.txt).*)"],
};
