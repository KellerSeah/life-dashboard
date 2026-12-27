#!/usr/bin/env node
/**
 * Secret scan of everything that would be committed (tracked files plus
 * untracked files that aren't git-ignored). Also checks that env files are
 * ignored. Exit code 1 on any finding. Complements GitHub secret scanning.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const PATTERNS = [
  ["Supabase secret key", /sb_secret_[A-Za-z0-9_-]{10,}/],
  ["JWT (e.g. legacy service_role key)", /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["Postgres URL with password", /postgres(?:ql)?:\/\/[^:\s/]+:(?!\[YOUR-PASSWORD\]|p@|password@|\$\{)[^@\s/]{6,}@/],
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["AWS access key", /AKIA[0-9A-Z]{16}/],
  ["GitHub token", /gh[pousr]_[A-Za-z0-9]{30,}/],
  ["Google API key", /AIza[0-9A-Za-z_-]{35}/],
  ["Stripe live key", /sk_live_[0-9a-zA-Z]{20,}/],
  ["Google OAuth client secret", /GOCSPX-[A-Za-z0-9_-]{20,}/],
];

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const candidates = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);

const findings = [];
for (const file of candidates) {
  const base = file.split("/").pop();
  if (/^\.env(\..*)?$/.test(base) && base !== ".env.example") {
    findings.push(`${file}: environment file would be committed`);
    continue;
  }
  let st;
  try {
    st = statSync(file);
  } catch {
    continue; // deleted in the working tree
  }
  if (!st.isFile() || st.size > 2_000_000 || base === "package-lock.json") continue;
  const text = readFileSync(file, "utf8");
  if (text.includes("\0")) continue; // binary
  for (const [name, re] of PATTERNS) if (re.test(text)) findings.push(`${file}: possible ${name}`);
}

for (const f of [".env", ".env.local", ".env.test.local", ".env.production"]) {
  try {
    git("check-ignore", "-q", f);
  } catch {
    findings.push(`${f} is not git-ignored`);
  }
}

if (findings.length) {
  console.error("✗ Secret scan found problems:\n  " + findings.join("\n  "));
  process.exit(1);
}
console.log(`✓ Secret scan: ${candidates.length} files clean; env files are git-ignored`);
