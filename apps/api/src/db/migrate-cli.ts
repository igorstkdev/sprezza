import { runMigrations } from "./migrate.js";
import { requireEnv } from "../lib/env.js";

await runMigrations(requireEnv("DATABASE_OWNER_URL"), requireEnv("DATABASE_URL"));
console.log("Migrações aplicadas.");
