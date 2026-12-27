import { describe, expect, it } from "vitest";
import { sanitizeError } from "@/lib/log";

describe("log sanitisation", () => {
  it("strips Drizzle query parameters (which may hold journal text)", () => {
    const err = Object.assign(new Error('Failed query: insert into "weekly_reflections" ("went_well") values ($1)\nparams: My private journal entry about money'), {
      cause: Object.assign(new Error("connection terminated unexpectedly"), { code: "08006" }),
    });
    const out = sanitizeError(err);
    expect(JSON.stringify(out)).not.toContain("journal");
    expect(out).toMatchObject({ code: "08006", message: "connection terminated unexpectedly" });
  });

  it("redacts params even without a cause", () => {
    const out = sanitizeError(new Error("Failed query: select 1\nparams: secret-value,owner@example.com"));
    expect(out.message).not.toMatch(/secret-value|owner@example\.com/);
  });

  it("redacts quoted values and emails in Postgres messages", () => {
    const out = sanitizeError(Object.assign(new Error('invalid input syntax for type date: "my secret plans"'), { code: "22007" }));
    expect(out.message).not.toContain("secret");
    expect(sanitizeError(new Error("user owner@example.com not found")).message).not.toContain("owner@");
  });

  it("caps message length", () => {
    expect(sanitizeError(new Error("x ".repeat(1000))).message.length).toBeLessThanOrEqual(200);
  });
});

describe("database errors leaving the RLS wrapper", () => {
  it("never carry SQL parameters or quoted values, even if a page crashes", async () => {
    const { runAsUser, DatabaseError } = await import("@/lib/db/rls");
    const secret = "my private journal text";
    const fakeDb = {
      transaction: async () => {
        const cause = Object.assign(new Error(`duplicate key value violates unique constraint "x"`), { code: "23505", detail: `Key (title)=(${secret}) already exists.` });
        throw Object.assign(new Error(`Failed query: insert into "tasks" ("title") values ($1)\nparams: ${secret}`), { cause });
      },
    };
    const err = await runAsUser(fakeDb as never, "6f1b1b7e-8c1e-4d2a-9a3b-2f0c9d1e2a3b", async () => 1).catch((e) => e);
    expect(err).toBeInstanceOf(DatabaseError);
    expect(err.code).toBe("23505");
    expect(String(err.message)).not.toContain(secret);
    expect(JSON.stringify(err)).not.toContain(secret);
    expect(err.cause).toBeUndefined();
  });

  it("lets the app's own errors through unchanged", async () => {
    const { runAsUser } = await import("@/lib/db/rls");
    const mine = new Error("That task no longer exists.");
    const fakeDb = { transaction: async () => { throw mine; } };
    await expect(runAsUser(fakeDb as never, "6f1b1b7e-8c1e-4d2a-9a3b-2f0c9d1e2a3b", async () => 1)).rejects.toBe(mine);
  });
});
