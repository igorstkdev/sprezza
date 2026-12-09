import { buildApp } from "./app.js";
import { requireEnv } from "./lib/env.js";

const app = await buildApp({
  databaseUrl: requireEnv("DATABASE_URL"),
  cookieSecure: process.env.COOKIE_SECURE === "true",
  accessLogPath: process.env.ACCESS_LOG_PATH ?? "logs/access.log",
  dailySweep: process.env.DAILY_SWEEP !== "false",
  filesDir: process.env.FILES_DIR ?? "data/files",
  ...(process.env.WEB_ORIGIN ? { webOrigin: process.env.WEB_ORIGIN } : {}),
});
await app.listen({ port: Number(process.env.API_PORT ?? 3401), host: "0.0.0.0" });
