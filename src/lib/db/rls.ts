import { sql } from "drizzle-orm";
import { sanitizeError } from "@/lib/log";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyDb = PgDatabase<PgQueryResultHKT, any, any>;
export type Tx = Parameters<Parameters<AnyDb["transaction"]>[0]>[0];


/**
 * Prepared statements halve the round trips per query: without them,
 * postgres.js asks the server to describe each parameterised query before
 * running it. Supabase's session pooler (port 5432) and direct connections
 * support them; the transaction pooler (port 6543) doesn't, so they're off
 * there. DATABASE_PREPARE=false turns them off explicitly.
 * Plans stay correct under RLS: Postgres re-plans a cached statement when the
 * role changes, and auth.uid() is read at execution time.
 */
export function preparedStatementsFor(url: string, flag = process.env.DATABASE_PREPARE): boolean {
  if (flag === "false") return false;
  try {
    return new URL(url).port !== "6543";
  } catch {
    return false;
  }
}

/**
 * Drizzle sends every query through postgres.js `unsafe()` with
 * `prepare: false` (unless the query is explicitly named), and `unsafe()`
 * itself defaults to `prepare: false`, so the connection's `prepare` option
 * is never used. When `enabled`, this wrapper marks each query as prepared,
 * on the client and inside transactions; postgres.js then names, caches and
 * reuses statements per connection. When not enabled, it changes nothing.
 * Everything else passes through unchanged.
 */
type UnsafeFn = (query: string, params?: unknown[], options?: Record<string, unknown>) => unknown;
type BeginFn = (...args: unknown[]) => unknown;

export function withPreparedStatements<T extends object>(client: T, enabled: boolean): T {
  if (!enabled) return client;
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === "unsafe" && typeof value === "function") {
        return (query: string, params?: unknown[], options?: Record<string, unknown>) =>
          (value as UnsafeFn).call(target, query, params, { ...options, prepare: true });
      }
      if (prop === "begin" && typeof value === "function") {
        return (...args: unknown[]) =>
          (value as BeginFn).apply(
            target,
            args.map((a) => (typeof a === "function" ? (tx: object) => a(withPreparedStatements(tx, true)) : a)),
          );
      }
      return value;
    },
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in a transaction as Postgres role `authenticated` with the given
 * **server-verified** user id as the JWT `sub`, so `auth.uid()` and every RLS
 * policy apply. The connection's own role (`dashboard_app`) has no table
 * privileges, so any query outside this wrapper fails closed.
 */
export async function runAsUser<T>(db: AnyDb, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID_RE.test(userId)) throw new Error("runAsUser: invalid user id");
  try {
    return await db.transaction(async (tx) => {
      // One round trip: set_config('role', …, true) is SET LOCAL ROLE.
      // Await it before any query: postgres.js may send a later, already
      // prepared query before an unprepared one finishes, so sending them
      // together doesn't guarantee the order (tested: queries then ran as
      // dashboard_app and were refused).
      await tx.execute(
        sql`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true)`,
      );
      return fn(tx);
    });
  } catch (err) {
    throw toSafeDbError(err);
  }
}

/**
 * Database errors carry the SQL and its parameters (Drizzle: "Failed query:
 * … params: …") and Postgres details can quote stored values. If such an
 * error escapes (e.g. an uncaught error while rendering a page), the
 * framework logs it verbatim. So every error leaving the RLS wrapper is
 * replaced by one with a redacted message and only the SQLSTATE code kept.
 * Errors the app throws on purpose (no SQLSTATE) pass through unchanged.
 */
export class DatabaseError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "DatabaseError";
  }
}

function toSafeDbError(err: unknown): unknown {
  const e = err as { code?: unknown; cause?: { code?: unknown }; message?: unknown };
  const code = typeof e?.cause?.code === "string" ? e.cause.code : typeof e?.code === "string" ? e.code : undefined;
  const looksLikeDb = !!code || (typeof e?.message === "string" && /Failed query|params:/i.test(e.message));
  if (!looksLikeDb) return err;
  const safe = sanitizeError(err);
  return new DatabaseError(`Database error${safe.code ? ` ${safe.code}` : ""}: ${safe.message}`, safe.code);
}
