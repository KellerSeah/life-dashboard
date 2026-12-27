#!/usr/bin/env node
/**
 * Black-box HTTP checks against a running instance:
 *   npm run security:smoke                     (http://localhost:3000)
 *   BASE_URL=https://your.domain npm run security:smoke
 *
 * Verifies: private routes and APIs refuse anonymous and forged sessions,
 * security headers are present, the auth callback can't be used as an open
 * redirect, and production uses HTTPS + HSTS.
 */
const BASE = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });

const get = (path, init = {}) => fetch(BASE + path, { redirect: "manual", ...init });
const location = (r) => r.headers.get("location") || "";
const isGate = (r) => [302, 303, 307, 308].includes(r.status) && /\/(login|not-configured)/.test(location(r));

const PRIVATE = ["/", "/planner", "/planner/2026-11-30", "/settings", "/reset-password", "/my-day", "/tasks", "/tasks/done", "/calendar", "/calendar/week/2026-11-30", "/habits", "/goals", "/welcome", "/start"];
const forged = "sb-forged-auth-token=" + encodeURIComponent(JSON.stringify({ access_token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIwMDAwIn0.x", refresh_token: "x" }));

for (const p of PRIVATE) {
  check(`anonymous GET ${p} is redirected to sign-in`, isGate(await get(p)), `${(await get(p)).status}`);
  check(`forged cookie GET ${p} is redirected to sign-in`, isGate(await get(p, { headers: { cookie: forged } })));
}

for (const [method, path] of [["GET", "/api/export"], ["POST", "/api/export"]]) {
  const r = await get(path, { method });
  check(`anonymous ${method} ${path} is refused`, [401, 405, 503].includes(r.status), String(r.status));
  const body = await r.text();
  check(`${method} ${path} leaks no data`, !/"tasks"|"weeklyReflections"/.test(body));
}

{
  // Health check: public, uncacheable, and only status words, never details.
  const r = await get("/api/health");
  const body = await r.text();
  let keys = [];
  try {
    keys = Object.keys(JSON.parse(body));
  } catch {}
  check("GET /api/health answers without a session", [200, 503].includes(r.status), String(r.status));
  check("/api/health is not cacheable", /no-store/.test(r.headers.get("cache-control") || ""));
  check("/api/health reveals only status fields", keys.length > 0 && keys.every((k) => ["status", "app", "database"].includes(k)), keys.join(","));
  const viaCf = await get("/api/health", { headers: { "cf-connecting-ip": "203.0.113.9" } });
  check("/api/health via Cloudflare skips the database check", (await viaCf.text()) === '{"status":"ok"}');
}

const login = await get("/login");
const final = login.status >= 300 && login.status < 400 ? await get(location(login).replace(BASE, "")) : login;
const h = final.headers;
const csp = h.get("content-security-policy") || "";
check("CSP present", !!csp);
check("CSP uses a script nonce + strict-dynamic", /script-src[^;]*'nonce-[A-Za-z0-9+/=]+'[^;]*'strict-dynamic'/.test(csp));
check("CSP has no unsafe-inline scripts", !/script-src[^;]*'unsafe-inline'/.test(csp));
check("CSP frame-ancestors 'none'", csp.includes("frame-ancestors 'none'"));
check("CSP object-src 'none'", csp.includes("object-src 'none'"));
check("CSP nonce changes per request", csp !== ((await get("/login")).headers.get("content-security-policy") || ""));
check("X-Content-Type-Options: nosniff", h.get("x-content-type-options") === "nosniff");
check("X-Frame-Options: DENY", h.get("x-frame-options") === "DENY");
check("Referrer-Policy set", !!h.get("referrer-policy"));
check("Permissions-Policy set", (h.get("permissions-policy") || "").includes("camera=()"));
check("No X-Powered-By header", !h.get("x-powered-by"));

const cb = await get("/auth/callback?code=invalid&next=//evil.example/steal");
check("auth callback is not an open redirect", !location(cb).includes("evil.example"), location(cb));
const cb2 = await get("/auth/callback?code=invalid&next=https://evil.example");
check("auth callback rejects absolute next URLs", !location(cb2).includes("evil.example"), location(cb2));

// Server actions: oversized payloads and cross-origin (CSRF) calls must be rejected
// before any action code runs. Needs an action id from the local build.
const { existsSync, readFileSync } = await import("node:fs");
const manifest = `${process.env.NEXT_DIST_DIR || ".next"}/server/server-reference-manifest.json`;
const actionId = existsSync(manifest) ? Object.keys(JSON.parse(readFileSync(manifest, "utf8")).node ?? {})[0] : undefined;
if (actionId) {
  const post = (origin, size) => {
    const fd = new FormData();
    fd.set("email", "probe@example.com");
    fd.set("password", "x".repeat(size));
    return get("/login", { method: "POST", headers: { "Next-Action": actionId, Origin: origin }, body: fd });
  };
  const big = await post(BASE, 2_000_000);
  check("oversized server-action body is rejected", big.status >= 300 && !big.headers.get("set-cookie"), String(big.status));
  const csrf = await post("https://evil.example", 10);
  check("cross-origin server action (CSRF) is rejected", csrf.status >= 300 && !csrf.headers.get("set-cookie"), String(csrf.status));
} else {
  check("(server-action checks skipped: no local build manifest)", true);
}

if (BASE.startsWith("https://")) {
  check("HSTS present over HTTPS", /max-age=\d+/.test(h.get("strict-transport-security") || ""));
  const http = await fetch(BASE.replace("https://", "http://") + "/login", { redirect: "manual" }).catch(() => null);
  check("HTTP redirects to HTTPS", !http || (http.status >= 300 && http.status < 400 && location(http).startsWith("https://")));
} else {
  check("(HTTPS/HSTS checks skipped for a non-HTTPS base URL)", true);
}

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? "✓" : "✗"} ${r.name}${!r.ok && r.detail ? `  [${r.detail}]` : ""}`);
}
console.log(`\n${results.length - failed}/${results.length} checks passed against ${BASE}`);
process.exit(failed ? 1 : 0);
