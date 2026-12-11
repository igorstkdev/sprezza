// Backup, restauração e retenção da instalação (§11.2, INS-04 a INS-06).
//
// O backup é da instalação inteira (pg_dump do banco, todas as organizações),
// feito com a conexão de dono do banco: a RLS do papel da aplicação não deixa
// ler tudo. Cada dump tem um .json ao lado com versão, migração e autor.
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { z } from "zod";
import { assertCan, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import {
  backupFileName,
  isAutoBackupDue,
  parseBackupFileName,
  RETENTION_DEFAULT_DAYS,
  RETENTION_MAX_DAYS,
  RETENTION_MIN_DAYS,
  selectExpired,
  type BackupKind,
} from "../lib/backup.js";
import { installedMigration, pendingMigrations, runMigrations } from "../db/migrate.js";

const run = promisify(execFile);

export interface BackupConfig {
  /** Pasta dos arquivos de backup. */
  dir: string;
  /** Pasta dos executáveis do PostgreSQL (pg_dump, pg_restore). */
  pgBinDir: string;
  /** Conexão de dono do banco (DATABASE_OWNER_URL). */
  ownerUrl: string;
  /** Conexão do papel da aplicação (para reaplicar a senha nas migrações). */
  appUrl: string;
  /** Arquivo de configuração da instalação (retenção). */
  configPath: string;
  appVersion: string;
  /** Fuso da instalação para o horário do automático. */
  timeZone: string;
  /** Log de operação (backup, restauração, retenção). */
  opsLog?: (entry: Record<string, unknown>) => void;
}

export interface BackupInfo {
  name: string;
  kind: BackupKind;
  createdAt: string;
  sizeBytes: number;
  appVersion: string | null;
  /** Última migração aplicada no banco no momento do backup. */
  migration: string | null;
  createdBy: string | null;
}

interface Sidecar {
  appVersion: string;
  migration: string | null;
  createdBy: string | null;
}

export const backupSettingsSchema = z.object({
  retentionDays: z.number().int().min(RETENTION_MIN_DAYS).max(RETENTION_MAX_DAYS),
});
export type BackupSettings = z.infer<typeof backupSettingsSchema>;

/** Variáveis libpq a partir da URL (a senha não aparece na linha de comando). */
function pgEnv(url: string): NodeJS.ProcessEnv {
  const u = new URL(url);
  return {
    ...process.env,
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")),
  };
}

function bin(cfg: BackupConfig, name: string): string {
  return join(cfg.pgBinDir, process.platform === "win32" ? `${name}.exe` : name);
}

function backupRequired(): never {
  throw new RuleError(503, "VALIDATION", "O backup não está configurado nesta instalação.", [
    "Pasta de backup e executáveis do PostgreSQL configurados no servidor",
  ]);
}

export class BackupService {
  /** Uma operação de cada vez (backup, restauração, retenção). */
  private busy: Promise<unknown> = Promise.resolve();
  /** Restauração em curso: o servidor responde 503 a tudo. */
  maintenance = false;

  constructor(readonly cfg: BackupConfig | null) {}

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.busy.then(fn, fn);
    this.busy = next.catch(() => undefined);
    return next;
  }

  private get c(): BackupConfig {
    return this.cfg ?? backupRequired();
  }

  async settings(): Promise<BackupSettings> {
    try {
      const raw = JSON.parse(await readFile(this.c.configPath, "utf8")) as { backup?: { retentionDays?: unknown } };
      const r = backupSettingsSchema.safeParse({ retentionDays: raw.backup?.retentionDays });
      if (r.success) return r.data;
    } catch {
      // arquivo ausente ou ilegível: padrão
    }
    return { retentionDays: RETENTION_DEFAULT_DAYS };
  }

  async saveSettings(s: BackupSettings): Promise<void> {
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(await readFile(this.c.configPath, "utf8")) as Record<string, unknown>;
    } catch {
      raw = {};
    }
    raw.backup = { ...((raw.backup as object | undefined) ?? {}), retentionDays: s.retentionDays };
    // Atômico: o arquivo também guarda as conexões do banco; meio escrito, o serviço não subiria.
    const tmp = `${this.c.configPath}.tmp`;
    await writeFile(tmp, JSON.stringify(raw, null, 2));
    await rename(tmp, this.c.configPath);
  }

  async list(): Promise<BackupInfo[]> {
    const c = this.c;
    await mkdir(c.dir, { recursive: true });
    const out: BackupInfo[] = [];
    for (const name of await readdir(c.dir)) {
      const ref = parseBackupFileName(name);
      if (!ref) continue;
      const st = await stat(join(c.dir, name));
      let side: Partial<Sidecar>;
      try {
        side = JSON.parse(await readFile(join(c.dir, `${name}.json`), "utf8")) as Sidecar;
      } catch {
        side = {};
      }
      out.push({
        name,
        kind: ref.kind,
        createdAt: ref.at.toISOString(),
        sizeBytes: st.size,
        appVersion: side.appVersion ?? null,
        migration: side.migration ?? null,
        createdBy: side.createdBy ?? null,
      });
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** pg_dump -Fc do banco inteiro. Sem trava: quem chama já está em `exclusive`. */
  private async dump(kind: BackupKind, createdBy: string | null): Promise<BackupInfo> {
    const c = this.c;
    await mkdir(c.dir, { recursive: true });
    const name = backupFileName(new Date(), kind);
    const file = join(c.dir, name);
    const migration = await installedMigration(c.ownerUrl, "database");
    try {
      await run(bin(c, "pg_dump"), ["--format=custom", "--no-password", `--file=${file}`], {
        env: pgEnv(c.ownerUrl),
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch (e) {
      await rm(file, { force: true });
      c.opsLog?.({ event: "backup_failed", kind, error: (e as Error).message });
      throw new RuleError(500, "INS-05", "O backup falhou.", [`pg_dump: ${(e as { stderr?: string }).stderr?.trim() || (e as Error).message}`]);
    }
    const side: Sidecar = { appVersion: c.appVersion, migration, createdBy };
    await writeFile(`${file}.json`, JSON.stringify(side, null, 2));
    const st = await stat(file);
    c.opsLog?.({ event: "backup", kind, name, sizeBytes: st.size, createdBy });
    return { name, kind, createdAt: parseBackupFileName(name)!.at.toISOString(), sizeBytes: st.size, ...side };
  }

  /** Backup de um tipo (CLI de atualização: pre-update). */
  backup(kind: BackupKind, createdBy: string | null = null): Promise<BackupInfo> {
    return this.exclusive(() => this.dump(kind, createdBy));
  }

  /** INS-06: apaga os vencidos pela retenção, mantendo sempre o mais recente. */
  applyRetention(now = new Date()): Promise<string[]> {
    return this.exclusive(async () => {
      const { retentionDays } = await this.settings();
      const all = (await this.list()).map((b) => ({ ...b, at: new Date(b.createdAt) }));
      const expired = selectExpired(all, retentionDays, now);
      for (const b of expired) {
        await rm(join(this.c.dir, b.name), { force: true });
        await rm(join(this.c.dir, `${b.name}.json`), { force: true });
      }
      if (expired.length) this.c.opsLog?.({ event: "retention", retentionDays, removed: expired.map((b) => b.name) });
      return expired.map((b) => b.name);
    });
  }

  /** INS-06: backup automático do dia, se for a hora; depois a retenção. */
  async autoTick(now = new Date()): Promise<BackupInfo | null> {
    const all = (await this.list()).map((b) => ({ ...b, at: new Date(b.createdAt) }));
    if (!isAutoBackupDue(all, now, this.c.timeZone)) return null;
    const b = await this.backup("auto");
    await this.applyRetention(now);
    return b;
  }

  /**
   * Restauração do banco inteiro (INS-05): confere a versão, faz o backup do
   * estado atual, derruba as conexões, restaura numa transação só, reaplica as
   * migrações, encerra todas as sessões e audita em cada organização.
   */
  restore(name: string, actor: { userId: string; username: string; ip: string | null }): Promise<{ preRestore: string }> {
    return this.exclusive(async () => {
      const c = this.c;
      const target = (await this.list()).find((b) => b.name === name);
      if (!target) {
        throw new RuleError(404, "NOT_FOUND", "Backup não encontrado.", ["Backup da lista desta instalação"]);
      }
      const installed = await installedMigration(c.ownerUrl, "journal");
      if (!target.migration) {
        throw new RuleError(422, "INS-05", "Não dá para saber de que versão do Sprezza é este backup.", [
          "Backup feito pelo Sprezza, com o arquivo .json de informações ao lado",
        ]);
      }
      if (installed && Number(target.migration) > Number(installed)) {
        throw new RuleError(422, "INS-05", "Este backup é de uma versão do Sprezza mais nova que a instalada.", [
          `Instalar a versão do Sprezza do backup (${target.appVersion ?? "desconhecida"}) antes de restaurar`,
        ]);
      }
      const pre = await this.dump("pre-restore", actor.username);
      this.maintenance = true;
      // Restaura num banco temporário e só troca os nomes se tudo deu certo:
      // em falha, o banco em uso fica intacto. (pg_restore --clean não
      // consegue derrubar tabela particionada, como a audit_log.)
      const live = pgEnv(c.ownerUrl).PGDATABASE!;
      const temp = `${live}_restore_${Date.now()}`;
      const old = `${live}_old_${Date.now()}`;
      const adminUrl = new URL(c.ownerUrl);
      adminUrl.pathname = "/postgres";
      const server = new pg.Pool({ connectionString: adminUrl.toString(), max: 1 });
      server.on("error", () => undefined);
      const ident = (n: string) => `"${n.replace(/"/g, '""')}"`;
      try {
        await server.query(`create database ${ident(temp)} template template0`);
        try {
          await run(
            bin(c, "pg_restore"),
            ["--single-transaction", "--exit-on-error", "--no-password", `--dbname=${temp}`, join(c.dir, name)],
            { env: pgEnv(c.ownerUrl), maxBuffer: 16 * 1024 * 1024 },
          );
        } catch (e) {
          await server.query(`drop database if exists ${ident(temp)} with (force)`).catch(() => undefined);
          c.opsLog?.({ event: "restore_failed", name, by: actor.username, error: (e as Error).message });
          throw new RuleError(500, "INS-05", "A restauração falhou; o banco ficou como estava.", [
            `pg_restore: ${(e as { stderr?: string }).stderr?.trim().split("\n").slice(-3).join(" ") || (e as Error).message}`,
          ]);
        }
        // Troca: derruba as conexões do banco em uso, renomeia e apaga o antigo.
        await server.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()", [live]);
        await server.query(`alter database ${ident(live)} rename to ${ident(old)}`);
        await server.query(`alter database ${ident(temp)} rename to ${ident(live)}`);
        await server.query(`drop database ${ident(old)} with (force)`);
        await runMigrations(c.ownerUrl, c.appUrl);
        const after = new pg.Pool({ connectionString: c.ownerUrl, max: 1 });
        try {
          await after.query("update user_session set revoked_at = now() where revoked_at is null");
          // NUC-04: o registro vem depois da restauração, senão sumiria com ela.
          await after.query(
            `insert into audit_log (org_id, entity_type, entity_id, action, after, reason, actor_user_id, ip)
             select o.id, 'installation', o.id, 'method_action', $1::jsonb, 'Restauração de backup', null, $2
             from organization o`,
            [JSON.stringify({ restoredFrom: name, preRestoreBackup: pre.name, by: actor.username, byUserId: actor.userId }), actor.ip],
          );
        } finally {
          await after.end();
        }
        c.opsLog?.({ event: "restore", name, preRestore: pre.name, by: actor.username });
        return { preRestore: pre.name };
      } finally {
        await server.end().catch(() => undefined);
        this.maintenance = false;
      }
    });
  }
}

// ---- Operações das rotas (INS-04: só o Administrador) ----

export function listBackups(svc: BackupService, auth: AuthCtx) {
  assertCan(auth, "manageBackup", "INS-04");
  return Promise.all([svc.list(), svc.settings()]).then(([backups, settings]) => ({ backups, settings }));
}

export function createBackup(svc: BackupService, auth: AuthCtx, username: string) {
  assertCan(auth, "manageBackup", "INS-04");
  return svc.backup("manual", username);
}

export async function updateBackupSettings(svc: BackupService, auth: AuthCtx, input: BackupSettings) {
  assertCan(auth, "manageBackup", "INS-04");
  const s = backupSettingsSchema.parse(input);
  if (!svc.cfg) backupRequired();
  await svc.saveSettings(s);
  svc.cfg.opsLog?.({ event: "retention_changed", retentionDays: s.retentionDays, by: auth.userId });
  await svc.applyRetention();
  return svc.settings();
}

export async function restoreBackup(
  svc: BackupService,
  auth: AuthCtx,
  username: string,
  name: string,
  confirm: unknown,
) {
  assertCan(auth, "manageBackup", "INS-04");
  if (typeof confirm !== "string" || confirm.trim() !== name) {
    throw new RuleError(422, "INS-05", "Confirme a restauração digitando o nome do backup.", [`Digitar exatamente: ${name}`]);
  }
  return svc.restore(name, { userId: auth.userId, username, ip: auth.ip });
}

/** INS-06: checa o automático a cada 15 minutos (e ao subir). */
export function scheduleBackups(svc: BackupService, log: { error: (o: object, m: string) => void }): () => void {
  const tick = () => svc.autoTick().catch((err: unknown) => log.error({ err }, "Backup automático falhou"));
  void tick();
  const timer = setInterval(tick, 15 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * Atualização (§11.2, INS-05): backup "pre-update" e só então as migrações
 * da versão nova. Se o backup falha, nada é migrado.
 */
export async function updateInstallation(svc: BackupService): Promise<{ backup: string; applied: number }> {
  if (!svc.cfg) backupRequired();
  const pending = await pendingMigrations(svc.cfg.ownerUrl);
  const b = await svc.backup("pre-update");
  await runMigrations(svc.cfg.ownerUrl, svc.cfg.appUrl);
  svc.cfg.opsLog?.({ event: "update", backup: b.name, applied: pending, appVersion: svc.cfg.appVersion });
  return { backup: b.name, applied: pending };
}
