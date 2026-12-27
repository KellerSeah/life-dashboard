#!/usr/bin/env node
/**
 * Scans the built browser bundles for anything secret: Supabase keys, database
 * URLs, private keys, and the literal values of server-only env variables.
 * Run after `next build`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const dist = process.env.NEXT_DIST_DIR || ".next";
const dir = path.join(dist, "static");
if (!existsSync(dir)) {
  console.error(`✗ ${dir} not found — run \`npm run build\` first.`);
  process.exit(1);
}
for (const f of [".env.local", ".env.test.local"]) if (existsSync(f)) process.loadEnvFile(f);

const SERVER_ONLY = ["SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "DATABASE_URL", "MIGRATION_DATABASE_URL"];
const literals = SERVER_ONLY.map((k) => [k, process.env[k]]).filter(([, v]) => v && v.length >= 12);
const PATTERNS = [
  ["Supabase secret key", /sb_secret_/],
  ["Supabase publishable key", /sb_publishable_[A-Za-z0-9]/],
  ["database URL", /postgres(?:ql)?:\/\/\w/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["service role reference", /service_role/],
  ["app DB role", /dashboard_app/],
];

const walk = (d) =>
  readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : [path.join(d, f)]));
const files = walk(dir).filter((f) => /\.(js|css|html|json|map|txt)$/.test(f));
const findings = [];
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const [name, re] of PATTERNS) if (re.test(text)) findings.push(`${f}: ${name}`);
  for (const [k, v] of literals) if (text.includes(v)) findings.push(`${f}: value of ${k}`);
}
if (findings.length) {
  console.error("✗ Client bundle contains secrets:\n  " + findings.join("\n  "));
  process.exit(1);
}
console.log(`✓ Bundle scan: ${files.length} client files clean (${literals.length} env values checked)`);
