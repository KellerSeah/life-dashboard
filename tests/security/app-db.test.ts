import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { preparedStatementsFor, runAsUser, withPreparedStatements } from "@/lib/db/rls";
import { goalCols, taskListCols, weeklyItemCols } from "@/lib/queries";
import { eq } from "drizzle-orm";

/** Exercises the exact wrapper the app uses (`withUser` → `runAsUser`) with Drizzle. */
describe("app database wrapper (runAsUser)", () => {
  const root = path.resolve(__dirname, "../..");
  let client: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const A = randomUUID();
  const B = randomUUID();

  beforeAll(async () => {
    client = await PGlite.create();
    await client.exec(readFileSync(path.join(root, "tests/helpers/supabase-shim.sql"), "utf8"));
    for (const f of readdirSync(path.join(root, "drizzle")).filter((x) => x.endsWith(".sql")).sort()) {
      for (const stmt of readFileSync(path.join(root, "drizzle", f), "utf8").split("--> statement-breakpoint")) {
        if (stmt.trim()) await client.exec(stmt);
      }
    }
    await client.query(`insert into auth.users (id) values ($1), ($2)`, [A, B]);
    db = drizzle(client, { schema });
  });
  afterAll(() => client.close());

  it("scopes Drizzle queries to the verified user", async () => {
    await runAsUser(db, A, (tx) => tx.insert(schema.tasks).values({ userId: A, title: "A's task", weekStart: "2026-11-23" }));
    await runAsUser(db, B, (tx) => tx.insert(schema.tasks).values({ userId: B, title: "B's task", weekStart: "2026-11-23" }));
    const seenByA = await runAsUser(db, A, (tx) => tx.select().from(schema.tasks));
    expect(seenByA.map((t) => t.title)).toEqual(["A's task"]);
  });

  it("ignores a forged user_id even if application code passed one through", async () => {
    await expect(
      runAsUser(db, A, (tx) => tx.insert(schema.tasks).values({ userId: B, title: "forged", weekStart: "2026-11-23" })),
    ).rejects.toThrow();
  });

  it("counts subtasks, goal progress and linked-item state in list queries (Refinement 1.3)", async () => {
    const out = await runAsUser(db, A, async (tx) => {
      const [goal] = await tx.insert(schema.goals).values({ userId: A, title: "G", progressMethod: "tasks" }).returning();
      await tx.insert(schema.goalMilestones).values([
        { userId: A, goalId: goal.id, title: "m1", done: true },
        { userId: A, goalId: goal.id, title: "m2" },
      ]);
      const [parent] = await tx.insert(schema.tasks).values({ userId: A, title: "P", goalId: goal.id, completedAt: new Date() }).returning();
      await tx.insert(schema.tasks).values({ userId: A, title: "other", goalId: goal.id });
      await tx.insert(schema.tasks).values([
        { userId: A, title: "s1", parentId: parent.id, completedAt: new Date() },
        { userId: A, title: "s2", parentId: parent.id },
        { userId: A, title: "s3", parentId: parent.id },
      ]);
      const [item] = await tx.insert(schema.weeklyItems).values({ userId: A, weekStart: "2026-11-23", kind: "priority", title: "W", taskId: parent.id, goalId: goal.id }).returning();
      const [p] = await tx.select(taskListCols).from(schema.tasks).where(eq(schema.tasks.id, parent.id));
      const [g] = await tx.select(goalCols).from(schema.goals).where(eq(schema.goals.id, goal.id));
      const [w] = await tx.select(weeklyItemCols).from(schema.weeklyItems).where(eq(schema.weeklyItems.id, item.id));
      return { p, g, w };
    });
    expect([out.p.subtaskDone, out.p.subtaskTotal]).toEqual([1, 3]);
    // Linked tasks count top-level tasks only (P done, "other" open), never subtasks.
    expect([out.g.tasksDone, out.g.tasksTotal, out.g.milestonesDone, out.g.milestonesTotal]).toEqual([1, 2, 1, 2]);
    expect([out.w.linkedTaskTitle, out.w.linkedTaskDone, out.w.linkedGoalTitle]).toEqual(["P", true, "G"]);
  });

  it("refuses to run without a valid user id", async () => {
    await expect(runAsUser(db, "' or 1=1 --", async () => 1)).rejects.toThrow(/invalid user id/);
    await expect(runAsUser(db, "", async () => 1)).rejects.toThrow(/invalid user id/);
  });

  it("does not leak the role or identity outside the transaction", async () => {
    await runAsUser(db, A, async () => undefined);
    const [r] = (await client.query<{ role: string; claims: string | null }>(
      `select current_user as role, nullif(current_setting('request.jwt.claims', true), '') as claims`,
    )).rows;
    expect(r.role).toBe("postgres");
    expect(r.claims).toBeNull();
  });
});

describe("prepared statements setting", () => {
  it("is on for the session pooler and direct connections, off for the transaction pooler", () => {
    expect(preparedStatementsFor("postgres://u:p@aws-0-x.pooler.supabase.com:5432/postgres", undefined)).toBe(true);
    expect(preparedStatementsFor("postgres://u:p@aws-0-x.pooler.supabase.com:6543/postgres", undefined)).toBe(false);
    expect(preparedStatementsFor("postgres://u:p@localhost/db", undefined)).toBe(true);
  });
  it("can be turned off explicitly, and is off for an unparsable URL", () => {
    expect(preparedStatementsFor("postgres://u:p@h:5432/db", "false")).toBe(false);
    expect(preparedStatementsFor("not a url", undefined)).toBe(false);
  });
});

describe("withPreparedStatements", () => {
  type Call = { query: string; options?: Record<string, unknown> };
  const fake = (calls: Call[]) => {
    const client = {
      options: { parsers: {} as Record<string, unknown> },
      unsafe: (query: string, _params?: unknown[], options?: Record<string, unknown>) => {
        calls.push({ query, options });
        return Promise.resolve([]);
      },
      begin: (fn: (tx: unknown) => unknown) => fn(fake(calls)),
    };
    return client;
  };

  it("marks Drizzle's queries as prepared, on the client and inside transactions", async () => {
    const calls: Call[] = [];
    const client = withPreparedStatements(fake(calls), true);
    await client.unsafe("select 1", [], { prepare: false });
    await client.begin((tx) => (tx as ReturnType<typeof fake>).unsafe("select 2", [], { prepare: false }));
    expect(calls).toEqual([
      { query: "select 1", options: { prepare: true } },
      { query: "select 2", options: { prepare: true } },
    ]);
  });

  it("keeps other options and properties, and changes nothing when disabled", async () => {
    const calls: Call[] = [];
    const client = withPreparedStatements(fake(calls), true);
    await client.unsafe("select 3", [], { other: 1 });
    client.options.parsers["1184"] = "x";
    expect(calls[0].options).toEqual({ other: 1, prepare: true });
    expect(client.options.parsers["1184"]).toBe("x");
    const plain = fake([]);
    expect(withPreparedStatements(plain, false)).toBe(plain);
  });
});
