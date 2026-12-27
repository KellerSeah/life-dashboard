import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { preparedStatementsFor, runAsUser, withPreparedStatements } from "@/lib/db/rls";

/**
 * The app's real database path against the live Supabase project: the
 * dashboard_app login, prepared statements (as the app uses them on the
 * session pooler), `runAsUser`, and concurrent queries in one transaction.
 * One connection is shared by both users, so a cached plan or a leaked
 * setting from one user's transaction would show up in the other's.
 * Creates two throw-away auth users and deletes them afterwards.
 */
const ownerUrl = process.env.MIGRATION_DATABASE_URL;
const appUrl = process.env.DATABASE_URL;

if (!ownerUrl || ownerUrl.includes("[YOUR-PASSWORD]") || !appUrl) {
  describe.skip("app database path — Supabase (needs MIGRATION_DATABASE_URL and DATABASE_URL)", () => {
    it("skipped", () => {});
  });
} else {
  describe("app database path — live Supabase, prepared statements", () => {
    const A = randomUUID();
    const B = randomUUID();
    const owner = postgres(ownerUrl, { prepare: false, max: 1, ssl: "require", onnotice: () => {} });
    const client = postgres(appUrl, { prepare: preparedStatementsFor(appUrl), max: 1, ssl: "require", onnotice: () => {} });
    const db = drizzle(withPreparedStatements(client, preparedStatementsFor(appUrl)), { schema });
    const titles = (rows: { title: string }[]) => rows.map((r) => r.title).sort();
    const read = (id: string) =>
      runAsUser(db, id, async (tx) => {
        const [all, again, [who]] = await Promise.all([
          tx.select({ title: schema.tasks.title }).from(schema.tasks),
          tx.select({ title: schema.tasks.title }).from(schema.tasks),
          tx.execute(sql`select auth.uid()::text as uid, current_user as role`) as Promise<unknown> as Promise<
            { uid: string; role: string }[]
          >,
        ]);
        return { all, again, who };
      });

    beforeAll(async () => {
      await owner`insert into auth.users (id, email) values (${A}, ${`perf-a-${A}@example.test`}), (${B}, ${`perf-b-${B}@example.test`})`;
      await owner`insert into public.tasks (user_id, title, week_start) values (${A}, 'A only', '2026-11-23'), (${B}, 'B only', '2026-11-23')`;
    });

    afterAll(async () => {
      // Deleting the auth users cascades to every owned row.
      await owner`delete from auth.users where id in (${A}, ${B})`;
      await owner.end();
      await client.end();
    });

    it("uses prepared statements on this connection", async () => {
      expect(preparedStatementsFor(appUrl)).toBe(true);
      await read(A); // warm: statements are described once per connection
      const t = performance.now();
      await read(A);
      const warm = performance.now() - t;
      // Named statements show up in pg_prepared_statements for this session.
      const prepared = (await runAsUser(db, A, (tx) =>
        tx.execute(sql`select count(*)::int as n from pg_prepared_statements`),
      )) as unknown as { n: number }[];
      expect(prepared[0].n).toBeGreaterThan(0);
      expect(warm).toBeGreaterThan(0);
    });

    it("keeps each user's rows separate when the same prepared statements alternate users", async () => {
      for (let i = 0; i < 3; i++) {
        const a = await read(A);
        const b = await read(B);
        expect(titles(a.all)).toEqual(["A only"]);
        expect(titles(a.again)).toEqual(["A only"]);
        expect(a.who).toMatchObject({ uid: A, role: "authenticated" });
        expect(titles(b.all)).toEqual(["B only"]);
        expect(titles(b.again)).toEqual(["B only"]);
        expect(b.who).toMatchObject({ uid: B, role: "authenticated" });
      }
    });

    it("rolls the role back after the transaction, so a query outside the wrapper fails closed", async () => {
      await read(A);
      const [r] = await client`select current_user as role, nullif(current_setting('request.jwt.claims', true), '') as claims`;
      expect(r.role).toBe("dashboard_app");
      expect(r.claims).toBeNull();
      await expect(client`select title from public.tasks limit 1`).rejects.toThrow(/permission denied/);
    });

    it("rolls back the whole transaction when one of the concurrent queries fails", async () => {
      await expect(
        runAsUser(db, A, (tx) =>
          Promise.all([
            tx.insert(schema.tasks).values({ userId: A, title: "should not persist", weekStart: "2026-11-23" }),
            tx.insert(schema.tasks).values({ userId: B, title: "forged", weekStart: "2026-11-23" }),
          ]),
        ),
      ).rejects.toThrow();
      expect(titles((await read(A)).all)).toEqual(["A only"]);
    });
  });
}
