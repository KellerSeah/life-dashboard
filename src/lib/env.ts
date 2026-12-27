import { z } from "zod";

/**
 * Server-only configuration. None of these are NEXT_PUBLIC_, so none can reach
 * a browser bundle (verified by `npm run security:bundle`).
 */
const schema = z.object({
  SUPABASE_URL: z.url().refine((u) => u.startsWith("https://") || u.startsWith("http://127.0.0.1") || u.startsWith("http://localhost"), "must be https"),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL"),
  /** Comma-separated owner allow-list. Required, so an empty list locks the app instead of opening it. */
  ALLOWED_EMAILS: z.string().refine((v) => v.split(",").some((e) => e.trim().includes("@")), "must list at least one email"),
  /** Public origin used for auth email links, e.g. https://dashboard.example.com */
  SITE_URL: z.url().optional(),
  /** Force re-authentication after this many days since the last password sign-in. */
  MAX_SESSION_AGE_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /** Which proxy header holds the client IP for rate limits (see src/lib/rate-limit.ts). */
  CLIENT_IP_SOURCE: z.enum(["cloudflare", "x-real-ip", "x-forwarded-for", "none"]).optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null | undefined;

/** Parsed environment, or null when the app hasn't been configured yet. */
export function getEnv(): Env | null {
  if (cached !== undefined) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // Log which variables are missing/invalid — never their values.
    console.error("[config] Missing or invalid:", parsed.error.issues.map((i) => i.path.join(".")).join(", "));
    cached = null;
  } else {
    cached = parsed.data;
  }
  return cached;
}

export function requireEnv(): Env {
  const env = getEnv();
  if (!env) throw new Error("The app is not configured. See docs/SUPABASE_SETUP.md.");
  return env;
}

export function allowedEmails(env: Env): string[] {
  return env.ALLOWED_EMAILS
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}
