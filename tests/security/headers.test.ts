import { describe, expect, it } from "vitest";
import { buildCsp, safeExternalUrl, safeNextPath, staticSecurityHeaders } from "@/lib/security-headers";

describe("security headers", () => {
  const prodCsp = buildCsp("abc123", { dev: false });

  it("builds a strict nonce-based CSP for production", () => {
    expect(prodCsp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(prodCsp).not.toContain("unsafe-eval");
    expect(prodCsp).toContain("frame-ancestors 'none'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("base-uri 'self'");
    expect(prodCsp).toContain("form-action 'self'");
    expect(prodCsp).toContain("connect-src 'self'");
    expect(prodCsp).toContain("upgrade-insecure-requests");
    // No wildcard sources anywhere.
    expect(prodCsp).not.toMatch(/\s\*(\s|;|$)/);
    // Scripts never allowed inline without the nonce.
    expect(prodCsp.split(";").find((d) => d.trim().startsWith("script-src"))).not.toContain("unsafe-inline");
  });

  it("only relaxes the CSP for local development tooling", () => {
    const dev = buildCsp("n", { dev: true });
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).not.toContain("upgrade-insecure-requests");
  });

  it("sets the static headers, with HSTS only in production", () => {
    const prod = Object.fromEntries(staticSecurityHeaders({ production: true }).map((h) => [h.key, h.value]));
    expect(prod["X-Content-Type-Options"]).toBe("nosniff");
    expect(prod["X-Frame-Options"]).toBe("DENY");
    expect(prod["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(prod["Permissions-Policy"]).toContain("camera=()");
    expect(prod["Strict-Transport-Security"]).toMatch(/max-age=\d{8}/);
    const dev = staticSecurityHeaders({ production: false }).map((h) => h.key);
    expect(dev).not.toContain("Strict-Transport-Security");
  });
});

describe("redirect and link safety", () => {
  it("only allows same-site relative redirect targets", () => {
    expect(safeNextPath("/reset-password")).toBe("/reset-password");
    expect(safeNextPath("/planner?view=day")).toBe("/planner?view=day");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null, "/%0d%0aSet-Cookie:x", "\n/x"]) {
      const out = safeNextPath(bad as string);
      expect(out.startsWith("//")).toBe(false);
      expect(out).not.toContain("evil.example");
      expect(out.startsWith("/")).toBe(true);
    }
  });

  it("only renders http(s) external links", () => {
    expect(safeExternalUrl("https://vimeo.com/123")).toBe("https://vimeo.com/123");
    expect(safeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(safeExternalUrl("JaVaScRiPt:alert(1)")).toBeNull();
    expect(safeExternalUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeExternalUrl("vbscript:x")).toBeNull();
    expect(safeExternalUrl("not a url")).toBeNull();
  });
});
