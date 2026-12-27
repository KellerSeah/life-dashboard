import { describe, expect, it } from "vitest";
import { pickClientIp } from "./client-ip";

const from = (h: Record<string, string>) => (n: string) => h[n] ?? null;

describe("pickClientIp", () => {
  it("uses CF-Connecting-IP behind Cloudflare and ignores a forged X-Forwarded-For", () => {
    const h = from({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4, 203.0.113.7" });
    expect(pickClientIp(h, "cloudflare")).toBe("203.0.113.7");
  });

  it("takes the last X-Forwarded-For hop (added by the trusted proxy), not the first", () => {
    expect(pickClientIp(from({ "x-forwarded-for": "6.6.6.6, 198.51.100.2" }), "x-forwarded-for")).toBe("198.51.100.2");
  });

  it("accepts IPv6 and rejects junk", () => {
    expect(pickClientIp(from({ "cf-connecting-ip": "2001:DB8::1" }), "cloudflare")).toBe("2001:db8::1");
    expect(pickClientIp(from({ "cf-connecting-ip": "999.1.1.1" }), "cloudflare")).toBe("unknown");
    expect(pickClientIp(from({ "cf-connecting-ip": "<script>" }), "cloudflare")).toBe("unknown");
    expect(pickClientIp(from({}), "cloudflare")).toBe("unknown");
  });

  it("trusts no header unless configured", () => {
    const h = from({ "x-forwarded-for": "1.2.3.4", "cf-connecting-ip": "1.2.3.4", "x-real-ip": "1.2.3.4" });
    expect(pickClientIp(h, undefined)).toBe("unknown");
    expect(pickClientIp(h, "none")).toBe("unknown");
    expect(pickClientIp(h, "x-real-ip")).toBe("1.2.3.4");
  });
});
