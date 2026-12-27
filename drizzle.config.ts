import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  // Supabase already provides anon / authenticated / service_role and auth.users.
  entities: { roles: { provider: "supabase" } },
  schemaFilter: ["public"],
});
