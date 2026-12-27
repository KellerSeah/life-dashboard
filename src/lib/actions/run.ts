import "server-only";
import { z } from "zod";
import { UnauthorizedError } from "@/lib/auth/session";
import { RateLimitError } from "@/lib/rate-limit";
import type { ActionResult } from "@/lib/utils";
import { sanitizeError } from "@/lib/log";

/**
 * Wraps server-action bodies so the client always receives a typed
 * `{ ok, data | error }` result, never an internal error or stack trace.
 */
export async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data } as ActionResult<T>;
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof RateLimitError || err instanceof UserFacingError) {
      return { ok: false, error: err.message };
    }
    if (err instanceof z.ZodError) {
      return { ok: false, error: err.issues[0]?.message ?? "Please check your input." };
    }
    logError("action", err);
    return { ok: false, error: "Something went wrong. Your change was not saved." };
  }
}

/** An error whose message is safe to show to the user. */
export class UserFacingError extends Error {}

/**
 * Logs an error without its payload: name, SQLSTATE code and a sanitised
 * message only (see src/lib/log.ts).
 */
export function logError(scope: string, err: unknown) {
  console.error(`[${scope}]`, sanitizeError(err));
}
