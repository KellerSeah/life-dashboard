import { createTestDatabase } from "../helpers/pglite";
import { defineRlsSuite } from "./rls-suite";

defineRlsSuite("embedded Postgres with the real migrations", createTestDatabase);
