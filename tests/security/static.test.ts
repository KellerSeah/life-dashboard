import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Source-code rules that keep risky patterns out of the codebase. */
const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|mjs|js)$/.test(f) ? [p] : [];
  });
}
const sources = files(SRC).map((p) => ({ path: path.relative(ROOT, p), text: readFileSync(p, "utf8") }));

describe("static security rules", () => {
  it("never renders raw HTML or evaluates code", () => {
    for (const f of sources) {
      expect(f.text, f.path).not.toMatch(/dangerouslySetInnerHTML|\beval\s*\(|new Function\s*\(|child_process|execSync|innerHTML\s*=/);
    }
  });

  it("never builds raw SQL from strings", () => {
    for (const f of sources) {
      expect(f.text, f.path).not.toMatch(/sql\.raw\s*\(|\.unsafe\s*\(/);
    }
  });

  it("exposes no secrets via NEXT_PUBLIC_ variables", () => {
    for (const f of sources) {
      expect(f.text, f.path).not.toMatch(/NEXT_PUBLIC_\w*(SECRET|SERVICE|PASSWORD|DATABASE|PRIVATE|KEY)\w*/);
    }
  });

  it("never stores auth tokens in web storage", () => {
    for (const f of sources) {
      expect(f.text, f.path).not.toMatch(/localStorage|sessionStorage/);
    }
  });

  it("has no browser-side Supabase client", () => {
    for (const f of sources) {
      expect(f.text, f.path).not.toMatch(/createBrowserClient/);
      if (f.text.startsWith('"use client"')) expect(f.text, f.path).not.toMatch(/@supabase\//);
    }
  });

  it("authenticates every exported server action", () => {
    const PUBLIC_ACTIONS = new Set(["signInAction", "verifyMfaAction", "signOutAction", "requestPasswordResetAction", "setNewPasswordAction"]);
    const actionFiles = sources.filter((f) => /^["']use server["']/.test(f.text.trimStart()));
    expect(actionFiles.length).toBeGreaterThan(0);
    for (const f of actionFiles) {
      const fns = [...f.text.matchAll(/export async function (\w+)\s*\(/g)];
      for (const m of fns) {
        const name = m[1];
        const start = m.index!;
        const next = f.text.indexOf("\nexport ", start + 1);
        const body = f.text.slice(start, next === -1 ? undefined : next);
        if (PUBLIC_ACTIONS.has(name)) continue;
        expect(body, `${f.path} → ${name} must call requireUserForAction()`).toMatch(/requireUserForAction\(\)/);
      }
    }
  });

  it("only touches user data through the RLS wrapper", () => {
    for (const f of sources) {
      if (f.path.startsWith(path.join("src", "lib", "db"))) continue;
      if (f.path === path.join("src", "lib", "rate-limit.ts")) continue; // calls the definer function only
      expect(f.text, f.path).not.toMatch(/getAppDb\s*\(/);
      expect(f.text, f.path).not.toMatch(/from ["']postgres["']/);
    }
  });

  it("keeps the service-role / secret key out of the application", () => {
    for (const f of sources) {
      expect(f.text, f.path).not.toMatch(/SERVICE_ROLE|SUPABASE_SECRET_KEY|sb_secret_/);
    }
  });
});

describe("data portability", () => {
  it("exports every user-data table (a new table must be added to /api/export)", async () => {
    const { APP_TABLES } = await import("./rls-suite");
    const route = readFileSync(path.join(SRC, "app/api/export/route.ts"), "utf8");
    const camel = (t: string) => t.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
    for (const table of Object.keys(APP_TABLES)) {
      expect(route, `export is missing ${table}`).toMatch(new RegExp(`\\.from\\(${camel(table)}\\)`));
    }
  });
});
