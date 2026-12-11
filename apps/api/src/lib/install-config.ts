// Configuração da instalação (fatia 12): um arquivo JSON na pasta de dados,
// gravado pelo instalador e protegido por ACL (só SYSTEM e Administradores).
// Sem SPREZZA_CONFIG, o servidor usa as variáveis de ambiente (desenvolvimento).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requireEnv } from "./env.js";

export interface InstallConfig {
  /** Conexão do papel da aplicação (sprezza_app, com RLS). */
  databaseUrl: string;
  /** Conexão do dono do banco (migrações, backup, restauração). */
  databaseOwnerUrl: string;
  port: number;
  host: string;
  tls: { pfx: string; passphrase: string } | null;
  filesDir: string;
  backupDir: string | null;
  logsDir: string;
  pgBinDir: string | null;
  webDist: string | null;
  timeZone: string;
  /** Caminho do próprio arquivo (a retenção do backup é gravada nele). */
  configPath: string;
}

export function loadInstallConfig(env: NodeJS.ProcessEnv = process.env): InstallConfig {
  const path = env.SPREZZA_CONFIG;
  if (path) {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<InstallConfig> & { dataDir?: string };
    const dataDir = raw.dataDir ?? ".";
    return {
      databaseUrl: raw.databaseUrl!,
      databaseOwnerUrl: raw.databaseOwnerUrl!,
      port: raw.port ?? 8443,
      host: raw.host ?? "0.0.0.0",
      tls: raw.tls ?? null,
      filesDir: raw.filesDir ?? join(dataDir, "files"),
      backupDir: raw.backupDir ?? join(dataDir, "backups"),
      logsDir: raw.logsDir ?? join(dataDir, "logs"),
      pgBinDir: raw.pgBinDir ?? null,
      webDist: raw.webDist ?? null,
      timeZone: raw.timeZone ?? "America/Sao_Paulo",
      configPath: path,
    };
  }
  return {
    databaseUrl: requireEnv("DATABASE_URL"),
    databaseOwnerUrl: env.DATABASE_OWNER_URL ?? "",
    port: Number(env.API_PORT ?? 3401),
    host: "0.0.0.0",
    tls: env.TLS_PFX ? { pfx: env.TLS_PFX, passphrase: env.TLS_PFX_PASSPHRASE ?? "" } : null,
    filesDir: env.FILES_DIR ?? "data/files",
    backupDir: env.BACKUP_DIR ?? null,
    logsDir: "logs",
    pgBinDir: env.PG_BIN_DIR ?? null,
    webDist: env.WEB_DIST ?? null,
    timeZone: env.SPREZZA_TZ ?? "America/Sao_Paulo",
    configPath: env.SPREZZA_SETTINGS ?? "data/sprezza.config.json",
  };
}
