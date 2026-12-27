#!/usr/bin/env node
/**
 * Prompts (hidden input) for the Supabase database password and writes
 * MIGRATION_DATABASE_URL to .env.local using the Session pooler, then runs
 * `npm run db:setup`. The password is never echoed, logged or put in shell history.
 *
 *   npm run db:password
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const ENV_FILE = ".env.local";

if (!existsSync(ENV_FILE)) {
  console.error(`✗ ${ENV_FILE} not found in this folder.`);
  process.exit(1);
}

// Reads the project ref and pooler host from the Session pooler string already in .env.local.
const current = readFileSync(ENV_FILE, "utf8").match(/^MIGRATION_DATABASE_URL=.*?postgres\.([a-z0-9]{20}):.*@([a-z0-9.-]+\.pooler\.supabase\.com):/m);
if (!current) {
  console.error(`✗ Paste your Supabase Session pooler string into MIGRATION_DATABASE_URL in ${ENV_FILE} first (leave [YOUR-PASSWORD] as it is).`);
  process.exit(1);
}
const [, PROJECT_REF, POOLER_HOST] = current;

function askHidden(question) {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    stdout.write(question);
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u0003") process.exit(130); // Ctrl-C
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

const password = (await askHidden("Database password (input hidden): "))
  // Bracketed-paste markers and other control characters some terminals add when pasting.
  .replace(/\u001b\[20[01]~/g, "")
  .replace(/[\u0000-\u001f\u007f]/g, "")
  .trim();
if (!password) {
  console.error("✗ No password entered.");
  process.exit(1);
}
console.log(`  (received ${password.length} characters — compare with your password's length)`);

const line = `MIGRATION_DATABASE_URL=postgresql://postgres.${PROJECT_REF}:${encodeURIComponent(password)}@${POOLER_HOST}:5432/postgres`;
let text = readFileSync(ENV_FILE, "utf8");
text = /^MIGRATION_DATABASE_URL=.*$/m.test(text)
  ? text.replace(/^MIGRATION_DATABASE_URL=.*$/m, () => line)
  : `${text.replace(/\s*$/, "")}\n${line}\n`;
writeFileSync(ENV_FILE, text);
chmodSync(ENV_FILE, 0o600);
console.log(`✓ Saved to ${ENV_FILE}. Running database setup…\n`);

const r = spawnSync(process.execPath, ["scripts/db-setup.mjs"], { stdio: "inherit" });
process.exit(r.status ?? 1);
