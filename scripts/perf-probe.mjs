#!/usr/bin/env node
/**
 * Measures the network costs that dominate server response times:
 * database round trips (and how transactions and pipelining change them) and
 * Supabase Auth latency. Read-only: queries run as the restricted app role
 * under RLS with a random user id, so they touch no one's data.
 *
 *   npm run perf:probe
 *
 * Reads DATABASE_URL, SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY from the
 * environment (e.g. node --env-file=…) or else from .env.local. Prints
 * timings only, never a credential.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";

const env = process.env.DATABASE_URL ? process.env : Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .map((l) => l.match(/^([A-Z_]+)=(.*)$/))
    .filter(Boolean)
    .map(([, k, v]) => [k, v.replace(/^["']|["']$/g, "")]),
);
for (const k of ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"]) {
  if (!env[k]) {
    console.error(`✗ ${k} is missing from .env.local`);
    process.exit(1);
  }
}

const N = Number(process.env.PROBE_RUNS ?? 7);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
async function time(label, fn, runs = N) {
  await fn(); // warm-up (connection, TLS, DNS)
  const out = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    await fn();
    out.push(performance.now() - t);
  }
  const fmt = (n) => `${n.toFixed(0).padStart(5)} ms`;
  console.log(`${label.padEnd(58)} median ${fmt(median(out))}   min ${fmt(Math.min(...out))}   max ${fmt(Math.max(...out))}`);
  return median(out);
}

const sql = postgres(env.DATABASE_URL, { prepare: false, max: 2, ssl: "require", connect_timeout: 15, onnotice: () => {}, debug: false });
const uid = randomUUID();
const claims = JSON.stringify({ sub: uid, role: "authenticated" });
const Q = (tx) => tx`select id from public.tasks where user_id = ${uid} limit 1`;

console.log(`\nDatabase (${new URL(env.DATABASE_URL).hostname}), ${N} runs after one warm-up\n`);
const rtt = await time("select 1 (one round trip)", () => sql`select 1`);
await time("transaction, current: begin + set role + set_config + 1 query", () =>
  sql.begin(async (tx) => {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await Q(tx);
  }),
);
await time("transaction, merged: begin + one set_config call + 1 query", () =>
  sql.begin(async (tx) => {
    await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${claims}, true)`;
    await Q(tx);
  }),
);
await time("8 queries sequential in one transaction", () =>
  sql.begin(async (tx) => {
    await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${claims}, true)`;
    for (let i = 0; i < 8; i++) await Q(tx);
  }),
);
await time("8 queries with Promise.all in one transaction", () =>
  sql.begin(async (tx) => {
    await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${claims}, true)`;
    await Promise.all(Array.from({ length: 8 }, () => Q(tx)));
  }),
);
const [{ role }] = await sql.begin(async (tx) => {
  await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${claims}, true)`;
  return tx`select current_user as role`;
});
console.log(`  check: set_config('role') switches the session role to "${role}"`);
await sql.end();

// Prepared statements: postgres.js asks the server to describe an unprepared
// parameterised query before running it (two round trips). Named statements
// are described once per connection, then run in one round trip. Works on
// Supabase's session pooler (port 5432), not on the transaction pooler (6543).
const port = new URL(env.DATABASE_URL).port;
if (port !== "6543") {
  const psql = postgres(env.DATABASE_URL, { prepare: true, max: 1, ssl: "require", onnotice: () => {}, debug: false });
  console.log(`\nSame, with prepared statements (one connection, statements cached after warm-up)\n`);
  await time("transaction, merged + 1 query (prepared)", () =>
    psql.begin(async (tx) => {
      await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${claims}, true)`;
      await Q(tx);
    }),
  );
  await time("8 queries sequential in one transaction (prepared)", () =>
    psql.begin(async (tx) => {
      await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${claims}, true)`;
      for (let i = 0; i < 8; i++) await Q(tx);
    }),
  );
  await time("8 queries with Promise.all in one transaction (prepared)", () =>
    psql.begin(async (tx) => {
      await tx`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', ${claims}, true)`;
      await Promise.all(Array.from({ length: 8 }, () => Q(tx)));
    }),
  );
  await psql.end();
}

console.log(`\nSupabase Auth (${new URL(env.SUPABASE_URL).hostname})\n`);
const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY };
let t = performance.now();
await fetch(`${env.SUPABASE_URL}/auth/v1/health`, { headers }).then((r) => r.arrayBuffer());
console.log(`${"first request (DNS + TCP + TLS + request)".padEnd(58)}        ${(performance.now() - t).toFixed(0).padStart(5)} ms`);
await time("GET /auth/v1/health (connection reused)", () =>
  fetch(`${env.SUPABASE_URL}/auth/v1/health`, { headers }).then((r) => r.arrayBuffer()),
);
await time("GET /auth/v1/user with an invalid token (401 path)", () =>
  fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { ...headers, authorization: "Bearer invalid" } }).then((r) =>
    r.arrayBuffer(),
  ),
);
console.log(`\nOne database round trip ≈ ${rtt.toFixed(0)} ms.\n`);
