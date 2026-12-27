import { describe, expect, it } from "vitest";
import { hardenCookie } from "@/lib/supabase/cookies";

describe("auth cookie hardening", () => {
  it("forces HttpOnly, SameSite=Lax and path=/ whatever the library asks for", () => {
    const c = hardenCookie({ httpOnly: false, sameSite: "none", path: "/x", maxAge: 400 * 86400 });
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe("lax");
    expect(c.path).toBe("/");
  });

  it("caps cookie lifetime at 30 days but still allows deletion (maxAge 0)", () => {
    expect(hardenCookie({ maxAge: 400 * 86400 }).maxAge).toBe(30 * 86400);
    expect(hardenCookie({ maxAge: 0 }).maxAge).toBe(0);
  });
});
