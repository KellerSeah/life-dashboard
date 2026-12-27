import postgres from "postgres";
import { describe, it } from "vitest";
import type { SqlClient } from "../helpers/sql-client";
import { defineRlsSuite } from "../security/rls-suite";

/**
 * Re-runs the full RLS suite against the real Supabase database.
 * - MIGRATION_DATABASE_URL (postgres role): fixtures, and role switches to anon/authenticated
 * - DATABASE_URL (dashboard_app): the app's real login, for the app-role checks
 * Creates two throw-away auth users and deletes them afterwards.
 */
const ownerUrl = process.env.MIGRATION_DATABASE_URL;
const appUrl = process.env.DATABASE_URL;

async function client(url: string): Promise<SqlClient> {
  const sql = postgres(url, { prepare: false, max: 1, ssl: "require", onnotice: () => {} });
  const conn = await sql.reserve(); // one connection so BEGIN / SET LOCAL apply to the same session
  return {
    exec: async (q) => {
      await conn.unsafe(q);
    },
    query: async <T,>(q: string, params: unknown[] = []) => (await conn.unsafe(q, params as never[])) as unknown as T[],
    close: async () => {
      conn.release();
      await sql.end();
    },
  };
}

if (!ownerUrl || ownerUrl.includes("[YOUR-PASSWORD]") || !appUrl) {
  describe.skip("Row Level Security — Supabase (needs MIGRATION_DATABASE_URL and DATABASE_URL in .env.local)", () => {
    it("skipped", () => {});
  });
} else {
  defineRlsSuite("live Supabase database", () => client(ownerUrl), () => client(appUrl));
}
