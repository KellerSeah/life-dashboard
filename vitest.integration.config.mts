import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Integration tests talk to the real Supabase project; load local env files.
for (const f of [".env.local", ".env.test.local"]) if (existsSync(f)) process.loadEnvFile(f);

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
});
