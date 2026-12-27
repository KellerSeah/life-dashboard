import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { SqlClient } from "./sql-client";

const ROOT = path.resolve(__dirname, "../..");

/** Fresh in-memory Postgres with the Supabase shim and every real migration applied. */
export async function createTestDatabase(): Promise<SqlClient> {
  const db = await PGlite.create();
  await db.exec(readFileSync(path.join(ROOT, "tests/helpers/supabase-shim.sql"), "utf8"));
  const dir = path.join(ROOT, "drizzle");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const statements = readFileSync(path.join(dir, file), "utf8").split("--> statement-breakpoint");
    for (const stmt of statements) if (stmt.trim()) await db.exec(stmt);
  }
  return {
    exec: async (sql) => {
      await db.exec(sql);
    },
    query: async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows,
    close: () => db.close(),
  };
}
