import "server-only";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { requireEnv } from "@/lib/env";
import * as schema from "./schema";
import { preparedStatementsFor, withPreparedStatements, runAsUser, type Tx } from "./rls";
import { timed } from "@/lib/perf";

export type DB = PostgresJsDatabase<typeof schema>;
export type { Tx };

/**
 * Connection as the restricted `dashboard_app` role (see drizzle/0001_security.sql).
 * Cached on globalThis so dev hot-reloads reuse the pool.
 */
const g = globalThis as unknown as { __lifeDb?: DB };

function getDb(): DB {
  if (!g.__lifeDb) {
    const { DATABASE_URL } = requireEnv();
    const prepare = preparedStatementsFor(DATABASE_URL);
    const client = postgres(DATABASE_URL, {
      prepare,
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: /localhost|127\.0\.0\.1/.test(DATABASE_URL) ? false : "require",
      // Never let the driver print queries/parameters (which may hold personal data).
      debug: false,
      onnotice: () => {},
    });
    g.__lifeDb = drizzle(withPreparedStatements(client, prepare), { schema });
  }
  return g.__lifeDb;
}

/** The only way the app reads or writes user data: as `userId`, under RLS. */
export function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>, label = "tx"): Promise<T> {
  return timed(`db ${label}`, () => runAsUser(getDb(), userId, fn));
}

/** Raw access for infrastructure that runs outside a user context (rate limiter only). */
export function getAppDb(): DB {
  return getDb();
}

/**
 * Health check: `select 1` as the app role (which can't read any table),
 * with a time limit. Returns true or false, never error details.
 */
export async function pingDatabase(timeoutMs = 3000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const probe = getDb()
    .execute(sql`select 1`)
    .then(() => true)
    .catch(() => false);
  try {
    return await Promise.race([probe, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
