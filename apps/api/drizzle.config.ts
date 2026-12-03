import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./db/migrations",
  dbCredentials: {
    url: process.env.DATABASE_OWNER_URL ?? "postgres://sprezza_owner:sprezza_owner_dev@localhost:55432/sprezza",
  },
});
