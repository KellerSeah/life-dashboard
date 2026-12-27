import { describe, expect, it } from "vitest";
import type { User } from "@supabase/supabase-js";
import { checkAccountPolicy, evaluateUser, tokenAal } from "@/lib/auth/policy";
import type { Env } from "@/lib/env";

const env = (over: Partial<Env> = {}): Env => ({
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxx",
  DATABASE_URL: "postgres://u:p@h/db",
  ALLOWED_EMAILS: "o@e.com,owner@example.com",
  MAX_SESSION_AGE_DAYS: 30,
  ...over,
});
const now = Date.parse("2026-11-29T00:00:00Z");
const recent = new Date(now - 86_400_000).toISOString();

describe("session policy", () => {
  it("allows the owner with a recent sign-in", () => {
    expect(checkAccountPolicy({ email: "Owner@Example.com", last_sign_in_at: recent }, env({ ALLOWED_EMAILS: "owner@example.com" }), now)).toBe("ok");
  });

  it("refuses any account not on the owner allow-list", () => {
    expect(checkAccountPolicy({ email: "intruder@example.com", last_sign_in_at: recent }, env({ ALLOWED_EMAILS: "owner@example.com" }), now)).toBe("forbidden");
    expect(checkAccountPolicy({ email: undefined, last_sign_in_at: recent }, env({ ALLOWED_EMAILS: "owner@example.com" }), now)).toBe("forbidden");
  });

  it("refuses everyone when the allow-list is empty", () => {
    expect(checkAccountPolicy({ email: "owner@example.com", last_sign_in_at: recent }, env({ ALLOWED_EMAILS: "" }), now)).toBe("forbidden");
    expect(checkAccountPolicy({ email: undefined, last_sign_in_at: recent }, env({ ALLOWED_EMAILS: "" }), now)).toBe("forbidden");
  });

  it("expires sessions older than the absolute limit, or with no sign-in time", () => {
    const old = new Date(now - 31 * 86_400_000).toISOString();
    expect(checkAccountPolicy({ email: "o@e.com", last_sign_in_at: old }, env(), now)).toBe("expired");
    expect(checkAccountPolicy({ email: "o@e.com", last_sign_in_at: undefined }, env(), now)).toBe("expired");
  });
});

describe("MFA level (evaluateUser)", () => {
  const jwt = (payload: object) =>
    `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
  const user = (factors: { status: string }[] = []) =>
    ({
      id: "11111111-1111-4111-8111-111111111111",
      email: "o@e.com",
      last_sign_in_at: new Date().toISOString(),
      factors,
      user_metadata: {},
    }) as unknown as User;

  it("requires MFA when the verified user has a factor and the token is aal1", () => {
    expect(evaluateUser(user([{ status: "verified" }]), env(), jwt({ aal: "aal1" })).status).toBe("mfa_required");
  });

  it("uses the verified user record, so a token without an aal claim can't skip MFA", () => {
    expect(evaluateUser(user([{ status: "verified" }]), env(), jwt({})).status).toBe("mfa_required");
    expect(evaluateUser(user([{ status: "verified" }]), env(), "not-a-jwt").status).toBe("mfa_required");
  });

  it("passes after the MFA step (aal2)", () => {
    const s = evaluateUser(user([{ status: "verified" }]), env(), jwt({ aal: "aal2" }));
    expect(s).toMatchObject({ status: "authenticated", mfaEnrolled: true });
  });

  it("ignores unverified factors", () => {
    expect(evaluateUser(user([{ status: "unverified" }]), env(), jwt({ aal: "aal1" }))).toMatchObject({
      status: "authenticated",
      mfaEnrolled: false,
    });
  });

  it("reads the aal claim from base64url tokens", () => {
    expect(tokenAal(jwt({ aal: "aal2", name: "Zoë ✓" }))).toBe("aal2");
    expect(tokenAal("garbage")).toBeNull();
  });
});
