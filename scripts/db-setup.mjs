#!/usr/bin/env node
/**
 * Applies migrations to Supabase and provisions the restricted app role.
 *
 *   npm run db:setup             apply migrations; create DATABASE_URL if missing
 *   npm run db:setup -- --rotate also rotate the dashboard_app password
 *
 * Reads MIGRATION_DATABASE_URL (postgres role) from .env.local and writes the
 * app's DATABASE_URL (dashboard_app role) back to .env.local. No credential is
 * ever printed. The new password is sent to Postgres as a SCRAM-SHA-256
 * verifier, so the plaintext never reaches the server or its logs.
 */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

const ENV_FILE = ".env.local";
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

/** Root cause of a (Drizzle-wrapped) error, with any credentials masked, plus a hint. */
function explain(err) {
  const root = err?.cause ?? err;
  const code = root?.code ? ` [${root.code}]` : "";
  const msg = String(root?.message ?? err).replace(/\/\/[^@\s]*@/g, "//***@");
  const hints = [
    [/db\.[a-z0-9]+\.supabase\.co/i, "That's the Direct connection (IPv6-only). In Supabase → Connect, copy the *Session pooler* string instead (host ends in .pooler.supabase.com, user is postgres.<project-ref>)."],
    [/password authentication failed|SASL|28P01/i, "The database password in MIGRATION_DATABASE_URL is wrong. Reset it in Supabase → Project Settings → Database, then update .env.local."],
    [/tenant or user not found|XX000/i, "The pooler user/host don't match your project. Copy the Session pooler string again from Supabase → Connect (user must be postgres.<project-ref>)."],
    [/ENOTFOUND|EAI_AGAIN/i, "The database host name can't be resolved — check the host part of the URL, or your internet connection."],
    [/ETIMEDOUT|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH/i, "Can't reach the database. Use the Session pooler string (port 5432 on *.pooler.supabase.com), not the Direct connection, which needs IPv6."],
    [/self.signed|certificate/i, "TLS certificate problem — make sure you copied the pooler URL from Supabase unchanged."],
    [/permission denied|must be owner|42501/i, "The connecting role lacks a permission the migration needs — paste this message to Claude."],
  ];
  const hint = hints.find(([re]) => re.test(`${msg} ${root?.code ?? ""}`))?.[1];
  return `${msg}${code}${hint ? `\n  → ${hint}` : ""}`;
}

if (!existsSync(ENV_FILE)) fail(`${ENV_FILE} not found. Copy .env.example and follow docs/SUPABASE_SETUP.md.`);
process.loadEnvFile(ENV_FILE);
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!migrationUrl) fail("MIGRATION_DATABASE_URL is not set in .env.local (Supabase → Connect → Session pooler).");
if (migrationUrl.includes("[YOUR-PASSWORD]")) fail("Replace [YOUR-PASSWORD] in MIGRATION_DATABASE_URL with your database password.");

const local = /localhost|127\.0\.0\.1/.test(migrationUrl);
const connect = (url) =>
  postgres(url, { prepare: false, max: 1, ssl: local ? false : "require", onnotice: () => {}, connect_timeout: 15 });

/** SCRAM-SHA-256 verifier, as produced by psql's \password (RFC 5802 / RFC 7677). */
function scramVerifier(password, iterations = 4096) {
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

const admin = connect(migrationUrl);
try {
  await migrate(drizzle(admin), { migrationsFolder: "drizzle" });
  console.log("✓ Migrations applied (tables, RLS policies, grants, storage bucket)");

  const envText = readFileSync(ENV_FILE, "utf8");
  const hasAppUrl = /^DATABASE_URL=\S+/m.test(envText);
  const rotate = process.argv.includes("--rotate");

  if (!hasAppUrl || rotate) {
    const password = randomBytes(32).toString("base64url"); // ASCII, so SASLprep is the identity
    // format(%L) quotes the verifier safely; nothing user-controlled is involved.
    const [{ stmt }] = await admin`select format('alter role dashboard_app with login password %L', ${scramVerifier(password)}::text) as stmt`;
    await admin.unsafe(stmt);

    const u = new URL(migrationUrl);
    const user = decodeURIComponent(u.username);
    // Supabase poolers address roles as "<role>.<project-ref>".
    u.username = user.includes(".") ? `dashboard_app.${user.slice(user.indexOf(".") + 1)}` : "dashboard_app";
    u.password = password;
    const line = `DATABASE_URL=${u.toString()}`;
    const next = /^DATABASE_URL=.*$/m.test(envText) ? envText.replace(/^DATABASE_URL=.*$/m, () => line) : `${envText.replace(/\s*$/, "")}\n${line}\n`;
    writeFileSync(ENV_FILE, next);
    chmodSync(ENV_FILE, 0o600);
    console.log(`✓ ${rotate ? "Rotated" : "Created"} the dashboard_app password and wrote DATABASE_URL to ${ENV_FILE}`);
  } else {
    console.log("• DATABASE_URL already present (use --rotate to issue a new password)");
  }
} catch (err) {
  fail(`Setup failed: ${explain(err)}`);
} finally {
  await admin.end();
}

// Verify the app role is exactly as restricted as intended.
delete process.env.DATABASE_URL;
process.loadEnvFile(ENV_FILE);
const app = connect(process.env.DATABASE_URL);
try {
  try {
    await app`select 1 from public.tasks limit 1`;
    fail("dashboard_app can read tables directly — the security migration did not apply correctly.");
  } catch (err) {
    if (!/permission denied/i.test(err.message)) throw err;
  }
  const rows = await app.begin(async (tx) => {
    await tx`set local role authenticated`;
    return tx`select count(*)::int as n from public.tasks`;
  });
  if (rows[0].n !== 0) fail("authenticated without a user id could see rows — RLS is not enforced.");
  console.log("✓ Verified: dashboard_app has no direct table access, and RLS hides all rows without a verified user");
} catch (err) {
  fail(`Verification failed: ${explain(err)}`);
} finally {
  await app.end();
}
