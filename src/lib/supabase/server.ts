import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { requireEnv } from "@/lib/env";
import { AUTH_COOKIE_OPTIONS, hardenCookie } from "./cookies";

/**
 * Server-side Supabase client (auth only — data goes through Postgres + RLS).
 * There is deliberately no browser client in this app.
 */
export async function createSupabaseServerClient() {
  const env = requireEnv();
  const jar = await cookies();
  return createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) jar.set(name, value, hardenCookie(options));
        } catch {
          // Called from a Server Component, where cookies are read-only. The
          // middleware refreshes the session on every request, so this is safe.
        }
      },
    },
  });
}
