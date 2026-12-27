import { describe, expect, it } from "vitest";
import { publicUrl } from "./public-url";

describe("publicUrl", () => {
  it("uses SITE_URL's origin, not the server's bind address, behind a tunnel", () => {
    expect(publicUrl("/login", "http://localhost:3000/", "https://app.example.com").href).toBe("https://app.example.com/login");
  });

  it("keeps the query string of the target path", () => {
    expect(publicUrl("/login?reason=expired", "http://localhost:3000/x", "https://app.example.com").href).toBe(
      "https://app.example.com/login?reason=expired",
    );
  });

  it("ignores any path or trailing slash in SITE_URL", () => {
    expect(publicUrl("/", "http://localhost:3000/", "https://app.example.com/some/base/").href).toBe("https://app.example.com/");
  });

  it("falls back to the request URL when SITE_URL isn't set (development)", () => {
    expect(publicUrl("/login/mfa", "http://localhost:3000/settings").href).toBe("http://localhost:3000/login/mfa");
  });
});
