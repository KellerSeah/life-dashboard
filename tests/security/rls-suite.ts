import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SqlClient } from "../helpers/sql-client";

/**
 * Database authorisation suite. Runs against the embedded test database and
 * (in `npm run test:integration`) against the real Supabase database, proving
 * that Row Level Security — not application code — isolates accounts.
 */

type TableSpec = {
  owner: "id" | "user_id";
  insert: string; // $1 = owner id; must RETURN the primary key as "pk"
  pk: string;
  column: string; // a column we try to tamper with
  value?: string; // tamper value (default 'hijacked')
};

/** Every table the app stores user data in. A new table must be added here (the coverage test enforces it). */
export const APP_TABLES: Record<string, TableSpec> = {
  profiles: { owner: "id", pk: "id", column: "name", insert: `insert into public.profiles (id, name) values ($1, 'Owner') returning id::text as pk` },
  user_settings: { owner: "user_id", pk: "user_id", column: "reminder", insert: `insert into public.user_settings (user_id, reminder) values ($1, 'private reminder') returning user_id::text as pk` },
  task_categories: { owner: "user_id", pk: "id", column: "name", insert: `insert into public.task_categories (user_id, name, color) values ($1, 'Private', '#aabbcc') returning id::text as pk` },
  tasks: { owner: "user_id", pk: "id", column: "title", insert: `insert into public.tasks (user_id, title, week_start) values ($1, 'Private task', '2026-11-23') returning id::text as pk` },
  weekly_items: { owner: "user_id", pk: "id", column: "title", insert: `insert into public.weekly_items (user_id, week_start, kind, title) values ($1, '2026-11-23', 'priority', 'Private priority') returning id::text as pk` },
  weekly_reflections: { owner: "user_id", pk: "id", column: "went_well", insert: `insert into public.weekly_reflections (user_id, week_start, went_well) values ($1, '2026-11-23', 'Private journal text') returning id::text as pk` },
  activities: { owner: "user_id", pk: "id", column: "type", insert: `insert into public.activities (user_id, date, type) values ($1, '2026-11-23', 'Gym') returning id::text as pk` },
  books: { owner: "user_id", pk: "id", column: "title", insert: `insert into public.books (user_id, title) values ($1, 'Private book') returning id::text as pk` },
  calendar_events: { owner: "user_id", pk: "id", column: "title", insert: `insert into public.calendar_events (user_id, title, all_day, start_date, end_date, timezone) values ($1, 'Private appointment', true, '2026-11-23', '2026-11-23', 'Asia/Singapore') returning id::text as pk` },
  habits: { owner: "user_id", pk: "id", column: "name", insert: `insert into public.habits (user_id, name, icon, color, schedule, schedule_history) values ($1, 'Private habit', 'repeat', 'neutral', 127, '[{"from":"2026-11-23","days":127}]') returning id::text as pk` },
  habit_checkins: { owner: "user_id", pk: "id", column: "date", value: "2030-01-01", insert: `with h as (insert into public.habits (user_id, name, icon, color, schedule, schedule_history) values ($1, 'H', 'repeat', 'neutral', 127, '[{"from":"2026-11-23","days":127}]') returning id) insert into public.habit_checkins (user_id, habit_id, date) select $1, id, '2026-11-23' from h returning id::text as pk` },
  goals: { owner: "user_id", pk: "id", column: "title", insert: `insert into public.goals (user_id, title) values ($1, 'Private goal') returning id::text as pk` },
  goal_milestones: { owner: "user_id", pk: "id", column: "title", insert: `with g as (insert into public.goals (user_id, title) values ($1, 'G') returning id) insert into public.goal_milestones (user_id, goal_id, title) select $1, id, 'Private milestone' from g returning id::text as pk` },
  dashboard_layouts: { owner: "user_id", pk: "id", column: "name", insert: `insert into public.dashboard_layouts (user_id, name, config) values ($1, 'Private layout', '{"version":1,"widgets":[]}') returning id::text as pk` },
};

/** Tables that intentionally have RLS with no policies (only reachable via SECURITY DEFINER functions). */
const LOCKED_TABLES = ["rate_limits"];

const TEST_EMAIL_DOMAIN = "rls-test.invalid";

/**
 * @param connect     privileged connection (migration owner) used for fixtures and checks
 * @param connectApp  optional real login as `dashboard_app`. Where the owner can't
 *                    SET ROLE to it (Supabase), app-role checks use this connection
 *                    instead, so they test the genuine login role.
 */
export function defineRlsSuite(label: string, connect: () => Promise<SqlClient>, connectApp?: () => Promise<SqlClient>) {
  describe(`Row Level Security — ${label}`, () => {
    let main: SqlClient;
    let app: SqlClient | undefined;
    let current: SqlClient;
    /** Tests talk to `db`, which routes to whichever connection the current role uses. */
    const db: SqlClient = {
      exec: (q) => current.exec(q),
      query: (q, p) => current.query(q, p),
      close: async () => {},
    };
    const A = randomUUID();
    const B = randomUUID();
    const rows: Record<string, { a: string; b: string }> = {};

    /** Run `fn` inside a transaction as `role`, optionally with a verified user id, then roll back. */
    async function as<T>(role: "anon" | "authenticated" | "dashboard_app", sub: string | null, fn: () => Promise<T>): Promise<T> {
      const realLogin = role === "dashboard_app" && app;
      current = realLogin ? app! : main;
      await db.exec("begin");
      try {
        if (!realLogin) await db.exec(`set local role ${role}`);
        if (sub) await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: "authenticated" })]);
        return await fn();
      } finally {
        await db.exec("rollback");
        current = main;
      }
    }

    /** Like `as`, but commits (used to create fixture rows through RLS). */
    async function commitAs<T>(sub: string, fn: () => Promise<T>): Promise<T> {
      await db.exec("begin");
      try {
        await db.exec("set local role authenticated");
        await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: "authenticated" })]);
        const out = await fn();
        await db.exec("commit");
        return out;
      } catch (e) {
        await db.exec("rollback");
        throw e;
      }
    }

    const expectDenied = async (p: Promise<unknown>, pattern = /permission denied|row-level security|violates/i) => {
      await expect(p).rejects.toThrow(pattern);
    };

    beforeAll(async () => {
      main = await connect();
      app = connectApp ? await connectApp() : undefined;
      current = main;
      await db.query(`insert into auth.users (id, email) values ($1, $2), ($3, $4)`, [
        A, `a-${A}@${TEST_EMAIL_DOMAIN}`, B, `b-${B}@${TEST_EMAIL_DOMAIN}`,
      ]);
      // Fixture rows are created *through* RLS as each user.
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        const [a] = await commitAs(A, () => db.query<{ pk: string }>(spec.insert, [A]));
        const [b] = await commitAs(B, () => db.query<{ pk: string }>(spec.insert, [B]));
        rows[table] = { a: a.pk, b: b.pk };
      }
    });

    afterAll(async () => {
      if (!main) return;
      current = main;
      // Deleting the auth users cascades to every owned row.
      await db.query(`delete from auth.users where id in ($1, $2)`, [A, B]);
      await app?.close();
      await main.close();
    });

    it("covers every table in the public schema (new tables must be reviewed and added)", async () => {
      const tables = await db.query<{ relname: string }>(
        `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by 1`,
      );
      expect(tables.map((t) => t.relname).sort()).toEqual([...Object.keys(APP_TABLES), ...LOCKED_TABLES].sort());
    });

    it("has RLS enabled on every public table", async () => {
      const off = await db.query<{ relname: string }>(
        `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`,
      );
      expect(off).toEqual([]);
    });

    it("has explicit SELECT, INSERT, UPDATE and DELETE policies for authenticated on every app table", async () => {
      const policies = await db.query<{ tablename: string; cmd: string; roles: string[] | string; qual: string | null; with_check: string | null }>(
        `select tablename, cmd, roles, qual, with_check from pg_policies where schemaname = 'public'`,
      );
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        const mine = policies.filter((p) => p.tablename === table);
        expect(mine.map((p) => p.cmd).sort(), table).toEqual(["DELETE", "INSERT", "SELECT", "UPDATE"]);
        for (const p of mine) {
          expect(String(p.roles), `${table} ${p.cmd} role`).toContain("authenticated");
          const expr = `${p.qual ?? ""} ${p.with_check ?? ""}`;
          expect(expr, `${table} ${p.cmd} uses auth.uid()`).toContain("auth.uid()");
          expect(expr, `${table} ${p.cmd} checks owner column`).toContain(spec.owner);
        }
        const update = mine.find((p) => p.cmd === "UPDATE")!;
        expect(update.qual, `${table} UPDATE USING`).toBeTruthy();
        expect(update.with_check, `${table} UPDATE WITH CHECK`).toBeTruthy();
      }
      expect(policies.filter((p) => LOCKED_TABLES.includes(p.tablename))).toEqual([]);
    });

    it("gives anon no access to any table", async () => {
      for (const table of [...Object.keys(APP_TABLES), ...LOCKED_TABLES]) {
        await expectDenied(as("anon", null, () => db.query(`select * from public.${table}`)));
        await expectDenied(as("anon", A, () => db.query(APP_TABLES[table]?.insert ?? `insert into public.rate_limits values ('x', 1, now())`, APP_TABLES[table] ? [A] : [])));
      }
    });

    it("gives the app's login role no table access unless it switches to authenticated", async () => {
      for (const table of [...Object.keys(APP_TABLES), ...LOCKED_TABLES]) {
        await expectDenied(as("dashboard_app", A, () => db.query(`select * from public.${table}`)), /permission denied for (table|relation)/i);
      }
      const [m] = await db.query<{ member: boolean; inherits: boolean }>(
        `select pg_has_role('dashboard_app', 'authenticated', 'MEMBER') as member,
                pg_has_role('dashboard_app', 'authenticated', 'USAGE') as inherits`,
      );
      expect(m).toEqual({ member: true, inherits: false });
    });

    it("shows nothing to an authenticated role without a verified user id, and refuses writes", async () => {
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        expect(await as("authenticated", null, () => db.query(`select * from public.${table}`)), table).toEqual([]);
        await expectDenied(as("authenticated", null, () => db.query(spec.insert, [A])));
      }
    });

    it("lets each user read only their own rows", async () => {
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        const seenByA = await as("authenticated", A, () => db.query<{ owner: string }>(`select ${spec.owner}::text as owner from public.${table}`));
        expect(seenByA.length, table).toBeGreaterThan(0);
        expect(new Set(seenByA.map((r) => r.owner)), table).toEqual(new Set([A]));
      }
    });

    it("blocks reading another user's record by guessing its id (IDOR)", async () => {
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        const r = await as("authenticated", A, () => db.query(`select * from public.${table} where ${spec.pk}::text = $1`, [rows[table].b]));
        expect(r, table).toEqual([]);
      }
    });

    it("blocks updating another user's records", async () => {
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        const updated = await as("authenticated", A, () =>
          db.query(`update public.${table} set ${spec.column} = $2 where ${spec.pk}::text = $1 returning 1`, [rows[table].b, spec.value ?? "hijacked"]),
        );
        expect(updated, table).toEqual([]);
      }
    });

    it("blocks deleting another user's records", async () => {
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        const deleted = await as("authenticated", A, () =>
          db.query(`delete from public.${table} where ${spec.pk}::text = $1 returning 1`, [rows[table].b]),
        );
        expect(deleted, table).toEqual([]);
      }
      // B's data is untouched.
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        const r = await as("authenticated", B, () => db.query(`select 1 from public.${table} where ${spec.pk}::text = $1`, [rows[table].b]));
        expect(r.length, table).toBe(1);
      }
    });

    it("blocks inserting rows owned by someone else (a forged user_id)", async () => {
      for (const spec of Object.values(APP_TABLES)) {
        await expectDenied(as("authenticated", A, () => db.query(spec.insert, [B])));
      }
    });

    it("blocks transferring ownership of your own rows to another user", async () => {
      for (const [table, spec] of Object.entries(APP_TABLES)) {
        if (spec.owner === "id" || spec.pk === "user_id") {
          await expectDenied(as("authenticated", A, () => db.query(`update public.${table} set ${spec.owner} = $1 where ${spec.owner} = $2`, [B, A])));
        } else {
          await expectDenied(as("authenticated", A, () => db.query(`update public.${table} set user_id = $1 where ${spec.pk}::text = $2`, [B, rows[table].a])));
        }
      }
    });

    it("blocks a task from referencing another user's category", async () => {
      await expectDenied(
        as("authenticated", A, () =>
          db.query(`insert into public.tasks (user_id, title, week_start, category_id) values ($1, 'x', '2026-11-23', $2)`, [A, rows.task_categories.b]),
        ),
        /foreign key|violates/i,
      );
      // Referencing your own category works.
      const ok = await as("authenticated", A, () =>
        db.query(`insert into public.tasks (user_id, title, week_start, category_id) values ($1, 'x', '2026-11-23', $2) returning 1`, [A, rows.task_categories.a]),
      );
      expect(ok.length).toBe(1);
    });

    it("blocks linking to another user's habit, goal or dashboard layout", async () => {
      const [bHabit] = await as("authenticated", B, () => db.query<{ id: string }>(`select habit_id::text as id from public.habit_checkins limit 1`));
      const [bGoal] = await as("authenticated", B, () => db.query<{ id: string }>(`select goal_id::text as id from public.goal_milestones limit 1`));
      await expectDenied(
        as("authenticated", A, () => db.query(`insert into public.habit_checkins (user_id, habit_id, date) values ($1, $2, '2026-12-01')`, [A, bHabit.id])),
        /foreign key|violates/i,
      );
      await expectDenied(
        as("authenticated", A, () => db.query(`insert into public.goal_milestones (user_id, goal_id, title) values ($1, $2, 'x')`, [A, bGoal.id])),
        /foreign key|violates/i,
      );
      await expectDenied(
        as("authenticated", A, () => db.query(`update public.user_settings set active_layout_id = $1 where user_id = $2`, [rows.dashboard_layouts.b, A])),
        /foreign key|violates/i,
      );
      // Your own layout is fine.
      const ok = await as("authenticated", A, () =>
        db.query(`update public.user_settings set active_layout_id = $1 where user_id = $2 returning 1`, [rows.dashboard_layouts.a, A]),
      );
      expect(ok.length).toBe(1);
    });

    it("blocks links to another user's task or goal (subtasks, task goals, weekly items)", async () => {
      const cases: [string, unknown[]][] = [
        [`insert into public.tasks (user_id, title, parent_id) values ($1, 'x', $2)`, [A, rows.tasks.b]],
        [`insert into public.tasks (user_id, title, goal_id) values ($1, 'x', $2)`, [A, rows.goals.b]],
        [`insert into public.weekly_items (user_id, week_start, kind, title, task_id) values ($1, '2026-11-23', 'priority', 'x', $2)`, [A, rows.tasks.b]],
        [`insert into public.weekly_items (user_id, week_start, kind, title, goal_id) values ($1, '2026-11-23', 'goal', 'x', $2)`, [A, rows.goals.b]],
        [`update public.tasks set goal_id = $2 where user_id = $1`, [A, rows.goals.b]],
      ];
      for (const [q, params] of cases) await expectDenied(as("authenticated", A, () => db.query(q, params)), /foreign key|violates/i);
      // Your own records link fine.
      const ok = await as("authenticated", A, async () => {
        const [t] = await db.query<{ id: string }>(`insert into public.tasks (user_id, title, goal_id) values ($1, 'mine', $2) returning id::text`, [A, rows.goals.a]);
        await db.query(`insert into public.tasks (user_id, title, parent_id) values ($1, 'sub', $2)`, [A, t.id]);
        return db.query(`insert into public.weekly_items (user_id, week_start, kind, title, task_id, goal_id) values ($1, '2026-11-23', 'priority', 'x', $2, $3) returning 1`, [A, t.id, rows.goals.a]);
      });
      expect(ok.length).toBe(1);
    });

    it("allows one level of subtasks only, and no task as its own parent", async () => {
      await as("authenticated", A, async () => {
        const [p] = await db.query<{ id: string }>(`insert into public.tasks (user_id, title) values ($1, 'parent') returning id::text`, [A]);
        const [c] = await db.query<{ id: string }>(`insert into public.tasks (user_id, title, parent_id) values ($1, 'child', $2) returning id::text`, [A, p.id]);
        await db.exec("savepoint s1");
        await expect(db.query(`insert into public.tasks (user_id, title, parent_id) values ($1, 'grandchild', $2)`, [A, c.id])).rejects.toThrow(/subtasks of its own|violates/i);
        await db.exec("rollback to savepoint s1");
        const [other] = await db.query<{ id: string }>(`insert into public.tasks (user_id, title) values ($1, 'other') returning id::text`, [A]);
        await expect(db.query(`update public.tasks set parent_id = $1 where id = $2`, [other.id, p.id])).rejects.toThrow(/can't become a subtask|violates/i);
        await db.exec("rollback to savepoint s1");
        await expect(db.query(`update public.tasks set parent_id = id where id = $1`, [p.id])).rejects.toThrow(/violates|subtask/i);
      });
    });

    it("deleting a parent removes its subtasks; deleting a goal or task keeps the records that pointed at it", async () => {
      await as("authenticated", A, async () => {
        const [g] = await db.query<{ id: string }>(`insert into public.goals (user_id, title) values ($1, 'g') returning id::text`, [A]);
        const [p] = await db.query<{ id: string }>(`insert into public.tasks (user_id, title, goal_id) values ($1, 'p', $2) returning id::text`, [A, g.id]);
        await db.query(`insert into public.tasks (user_id, title, parent_id) values ($1, 'c', $2)`, [A, p.id]);
        const [w] = await db.query<{ id: string }>(`insert into public.weekly_items (user_id, week_start, kind, title, task_id, goal_id) values ($1, '2026-11-23', 'priority', 'keep my words', $2, $3) returning id::text`, [A, p.id, g.id]);
        await db.query(`delete from public.goals where id = $1`, [g.id]);
        const [afterGoal] = await db.query<{ goal_id: string | null }>(`select goal_id::text from public.tasks where id = $1`, [p.id]);
        expect(afterGoal.goal_id).toBeNull();
        await db.query(`delete from public.tasks where id = $1`, [p.id]);
        expect(await db.query(`select 1 from public.tasks where parent_id = $1`, [p.id])).toEqual([]);
        const [item] = await db.query<{ title: string; task_id: string | null; goal_id: string | null }>(`select title, task_id::text, goal_id::text from public.weekly_items where id = $1`, [w.id]);
        expect(item).toEqual({ title: "keep my words", task_id: null, goal_id: null });
      });
    });

    it("allows at most one check-in per habit per day", async () => {
      const [h] = await as("authenticated", A, () => db.query<{ id: string }>(`select habit_id::text as id from public.habit_checkins limit 1`));
      await expectDenied(
        as("authenticated", A, () => db.query(`insert into public.habit_checkins (user_id, habit_id, date) values ($1, $2, '2026-11-23')`, [A, h.id])),
        /duplicate key|unique/i,
      );
    });

    it("rejects malformed calendar events, goals, habits and tasks at the database level", async () => {
      const bad = [
        // Timed event ending before it starts; all-day event with times; mixed shapes.
        `insert into public.calendar_events (user_id, title, all_day, starts_at, ends_at, timezone) values ($1, 'x', false, '2026-11-23T10:00Z', '2026-11-23T09:00Z', 'UTC')`,
        `insert into public.calendar_events (user_id, title, all_day, start_date, end_date, starts_at, timezone) values ($1, 'x', true, '2026-11-23', '2026-11-23', now(), 'UTC')`,
        `insert into public.calendar_events (user_id, title, all_day, start_date, end_date, timezone) values ($1, 'x', true, '2026-11-24', '2026-11-23', 'UTC')`,
        `insert into public.calendar_events (user_id, title, all_day, starts_at, ends_at, timezone) values ($1, 'x', false, '2026-01-01T00:00Z', '2026-03-01T00:00Z', 'UTC')`,
        // Goals: progress out of range, quantity without target, quarter without year.
        `insert into public.goals (user_id, title, progress) values ($1, 'x', 101)`,
        `insert into public.goals (user_id, title, kind) values ($1, 'x', 'quantity')`,
        `insert into public.goals (user_id, title, timeframe, period_quarter) values ($1, 'x', 'quarter', 2)`,
        // Habits: empty schedule, bad icon, non-array history.
        `insert into public.habits (user_id, name, icon, color, schedule, schedule_history) values ($1, 'x', 'repeat', 'neutral', 0, '[{"from":"2026-11-23","days":1}]')`,
        `insert into public.habits (user_id, name, icon, color, schedule, schedule_history) values ($1, 'x', '<svg>', 'neutral', 1, '[{"from":"2026-11-23","days":1}]')`,
        `insert into public.habits (user_id, name, icon, color, schedule, schedule_history) values ($1, 'x', 'repeat', 'neutral', 1, '{}')`,
        // Tasks: planned day without a week; due time without a due date; bad time.
        `insert into public.tasks (user_id, title, day) values ($1, 'x', '2026-11-23')`,
        `insert into public.tasks (user_id, title, week_start, due_time) values ($1, 'x', '2026-11-23', '09:00')`,
        `insert into public.tasks (user_id, title, week_start, deadline, due_time) values ($1, 'x', '2026-11-23', '2026-11-24', '25:00')`,
        // Layouts: non-object config; custom accent that isn't a hex colour.
        `insert into public.dashboard_layouts (user_id, name, config) values ($1, 'x', '[]')`,
        `update public.user_settings set accent_custom = 'red; background:url(x)' where user_id = $1`,
      ];
      for (const q of bad) {
        const outcome = await as("authenticated", A, () => db.query(q, [A])).then(
          () => "accepted",
          (e: Error) => (/check constraint|violates/i.test(e.message) ? "rejected" : `error: ${e.message}`),
        );
        expect(outcome, q).toBe("rejected");
      }
      // Valid shapes are accepted, including an unplanned (backlog) task.
      const good = [
        `insert into public.tasks (user_id, title) values ($1, 'Backlog task') returning 1`,
        `insert into public.calendar_events (user_id, title, all_day, starts_at, ends_at, timezone) values ($1, 'x', false, '2026-11-23T09:00Z', '2026-11-23T10:00Z', 'Asia/Singapore') returning 1`,
        `insert into public.goals (user_id, title, kind, target_value, current_value, unit, timeframe, period_year, period_quarter) values ($1, 'x', 'quantity', 12, 0, 'films', 'quarter', 2027, 1) returning 1`,
      ];
      for (const q of good) expect((await as("authenticated", A, () => db.query(q, [A]))).length, q).toBe(1);
    });

    it("denies schema changes and bulk destruction to the app roles", async () => {
      await expectDenied(as("authenticated", A, () => db.exec(`truncate public.tasks`)));
      await expectDenied(as("authenticated", A, () => db.exec(`drop table public.tasks`)), /must be owner|permission denied/i);
      await expectDenied(as("authenticated", A, () => db.exec(`alter table public.tasks disable row level security`)), /must be owner|permission denied/i);
      await expectDenied(as("authenticated", A, () => db.exec(`create table public.evil (id int)`)), /permission denied for schema/i);
      await expectDenied(as("dashboard_app", A, () => db.exec(`create table public.evil (id int)`)), /permission denied for schema/i);
    });

    it("stores SQL-injection payloads as plain text without executing them", async () => {
      const payload = `'); drop table public.tasks; --`;
      const [r] = await as("authenticated", A, () =>
        db.query<{ title: string }>(`insert into public.tasks (user_id, title, week_start) values ($1, $2, '2026-11-23') returning title`, [A, payload]),
      );
      expect(r.title).toBe(payload);
      const [exists] = await db.query<{ n: number }>(`select count(*)::int as n from pg_class where relname = 'tasks'`);
      expect(exists.n).toBe(1);
    });

    it("rejects oversized and out-of-range values at the database level", async () => {
      await expectDenied(
        as("authenticated", A, () => db.query(`insert into public.tasks (user_id, title, week_start) values ($1, $2, '2026-11-23')`, [A, "x".repeat(201)])),
        /check constraint/i,
      );
      await expectDenied(
        as("authenticated", A, () => db.query(`insert into public.weekly_reflections (user_id, week_start, rating) values ($1, '2026-12-07', 9)`, [A])),
        /check constraint/i,
      );
    });

    it("rejects invalid workspace preferences at the database level", async () => {
      const bad: [string, unknown][] = [
        ["theme", "neon"],
        ["accent", "#ff0000"],
        ["density", "huge"],
        ["landing_page", "https://evil.example"],
        ["workspace_preset", "x; drop table"],
        ["modules", JSON.stringify({ not: "an array" })],
        ["modules", JSON.stringify(Array.from({ length: 2000 }, (_, i) => ({ id: `m${i}`, enabled: true, pad: "x".repeat(20) })))],
        ["dashboard_layout", JSON.stringify("string")],
        ["density", "comfortable-ish"],
        ["mobile_nav", JSON.stringify({ not: "an array" })],
        ["mobile_nav", JSON.stringify([])],
        ["mobile_nav", JSON.stringify(["home", "my-day", "calendar", "tasks"])],
        ["mobile_nav", JSON.stringify(["x".repeat(300)])],
      ];
      for (const [column, value] of bad) {
        await expectDenied(
          // JSON is sent as text and cast, so every driver parses it the same way.
          as("authenticated", A, () =>
            db.query(`update public.user_settings set ${column} = $1::text${/modules|layout|mobile_nav/.test(column) ? "::jsonb" : ""} where user_id = $2`, [value, A]),
          ),
          /check constraint/i,
        );
      }
      const [ok] = await as("authenticated", A, () =>
        db.query<{ n: number }>(
          `update public.user_settings set theme = 'dark', accent = 'moss', density = 'balanced', reduced_motion = true,
             landing_page = 'planner', workspace_preset = 'student', modules = $1::text::jsonb, mobile_nav = $3::text::jsonb where user_id = $2 returning 1 as n`,
          [JSON.stringify([{ id: "planner", enabled: true }]), A, JSON.stringify(["home", "my-day", "calendar"])],
        ),
      );
      expect(ok.n).toBe(1);
    });

    it("only lets the app role use the rate limiter, and the limiter enforces its limit", async () => {
      await expectDenied(as("authenticated", A, () => db.query(`select * from public.rate_limit_hit('k', 1, 60)`)), /permission denied for function/i);
      await expectDenied(as("anon", null, () => db.query(`select * from public.rate_limit_hit('k', 1, 60)`)), /permission denied for function/i);
      const key = `test:${randomUUID()}`;
      const results = await as("dashboard_app", null, async () => {
        const out: { allowed: boolean; retry_after_seconds: number }[] = [];
        for (let i = 0; i < 4; i++) out.push((await db.query<{ allowed: boolean; retry_after_seconds: number }>(`select * from public.rate_limit_hit($1, 3, 60)`, [key]))[0]);
        return out;
      });
      expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
      expect(results[3].retry_after_seconds).toBeGreaterThan(0);
    });

    it("deletes all of a user's data when their account is deleted", async () => {
      const C = randomUUID();
      await db.query(`insert into auth.users (id, email) values ($1, $2)`, [C, `c-${C}@${TEST_EMAIL_DOMAIN}`]);
      await commitAs(C, () => db.query(APP_TABLES.tasks.insert, [C]));
      await db.query(`delete from auth.users where id = $1`, [C]);
      const [left] = await db.query<{ n: number }>(`select count(*)::int as n from public.tasks where user_id = $1`, [C]);
      expect(left.n).toBe(0);
    });
  });
}
