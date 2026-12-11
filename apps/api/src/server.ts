import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApp } from "./app.js";
import { createAccessLog } from "./lib/access-log.js";
import { loadInstallConfig } from "./lib/install-config.js";

// Fatia 12: na instalação tudo vem de SPREZZA_CONFIG; em desenvolvimento, do .env.
const cfg = loadInstallConfig();
const installed = Boolean(process.env.SPREZZA_CONFIG);
const appVersion = process.env.SPREZZA_VERSION ?? "dev";
const opsLog = cfg.backupDir ? createAccessLog(join(cfg.logsDir, "ops.log")) : null;

const app = await buildApp({
  databaseUrl: cfg.databaseUrl,
  // §11.3: com HTTPS (certificado da instalação) o cookie de sessão é Secure.
  cookieSecure: cfg.tls ? true : process.env.COOKIE_SECURE === "true",
  accessLogPath: installed ? join(cfg.logsDir, "access.log") : (process.env.ACCESS_LOG_PATH ?? "logs/access.log"),
  dailySweep: process.env.DAILY_SWEEP !== "false",
  filesDir: cfg.filesDir,
  ...(process.env.WEB_ORIGIN ? { webOrigin: process.env.WEB_ORIGIN } : {}),
  ...(cfg.webDist ? { webDist: cfg.webDist } : {}),
  ...(cfg.backupDir && cfg.pgBinDir && cfg.databaseOwnerUrl
    ? {
        backup: {
          dir: cfg.backupDir,
          pgBinDir: cfg.pgBinDir,
          ownerUrl: cfg.databaseOwnerUrl,
          appUrl: cfg.databaseUrl,
          configPath: cfg.configPath,
          filesDir: cfg.filesDir,
          appVersion,
          timeZone: cfg.timeZone,
          ...(opsLog ? { opsLog: (e: Record<string, unknown>) => opsLog.info(e) } : {}),
        },
        autoBackup: process.env.AUTO_BACKUP !== "false",
      }
    : {}),
  ...(cfg.tls ? { https: { pfx: readFileSync(cfg.tls.pfx), passphrase: cfg.tls.passphrase } } : {}),
});
await app.listen({ port: cfg.port, host: cfg.host });
