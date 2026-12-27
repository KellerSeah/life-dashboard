import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { getAppDb } from "@/lib/db";
import { pickClientIp } from "@/lib/client-ip";

/**
 * Distributed fixed-window rate limiting backed by Postgres (works across
 * serverless instances). Keys are hashed so no raw email/IP is stored.
 */
export const LIMITS = {
  loginPerEmail: { limit: 5, windowSec: 15 * 60 },
  loginPerIp: { limit: 20, windowSec: 15 * 60 },
  resetPerEmail: { limit: 3, windowSec: 60 * 60 },
  resetPerIp: { limit: 10, windowSec: 60 * 60 },
  mfaPerUser: { limit: 6, windowSec: 5 * 60 },
  passwordChangePerUser: { limit: 5, windowSec: 60 * 60 },
  exportPerUser: { limit: 10, windowSec: 60 * 60 },
} as const;

export type LimitName = keyof typeof LIMITS;

export class RateLimitError extends Error {
  constructor(public retryAfterSeconds: number) {
    super(`Too many attempts. Please try again in ${formatWait(retryAfterSeconds)}.`);
  }
}

function formatWait(s: number) {
  return s < 90 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`;
}

const hashKey = (name: string, subject: string) =>
  `${name}:${createHash("sha256").update(subject.trim().toLowerCase()).digest("hex").slice(0, 40)}`;

/** Throws RateLimitError when the limit is exceeded. */
export async function enforceRateLimit(name: LimitName, subject: string) {
  const { limit, windowSec } = LIMITS[name];
  const rows = await getAppDb().execute<{ allowed: boolean; retry_after_seconds: number }>(
    sql`select * from public.rate_limit_hit(${hashKey(name, subject)}, ${limit}, ${windowSec})`,
  );
  const r = rows[0];
  if (!r?.allowed) throw new RateLimitError(r?.retry_after_seconds ?? windowSec);
}

/** The client IP for rate limiting, from the header CLIENT_IP_SOURCE names. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return pickClientIp((n) => h.get(n), process.env.CLIENT_IP_SOURCE);
}
