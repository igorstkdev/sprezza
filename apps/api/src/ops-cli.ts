// CLI de operação da instalação (fatia 12, §11.2). Usada pelo instalador e
// pelo administrador do servidor:
//   ops-cli init     — cria o banco, migra, cria a org a partir da licença e o Admin inicial
//   ops-cli backup   — backup manual (ou --kind pre-update)
//   ops-cli update   — backup "pre-update" e depois as migrações (INS-05)
//   ops-cli check    — confere conexão, migrações pendentes e licença
//   ops-cli demo     — carrega o cenário de demonstração (um projeto de cada tipo)
// Lê a configuração de SPREZZA_CONFIG (instalação) ou das variáveis de ambiente.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import pg from "pg";
import { BACKUP_KINDS, type BackupKind } from "./lib/backup.js";
import { loadInstallConfig } from "./lib/install-config.js";
import { publicKeys, verifyLicense, licenseState } from "./lib/license.js";
import { serverLicenseKeys } from "./lib/license-keys.js";
import { assertPasswordPolicy } from "./services/auth-service.js";
import { pendingMigrations, runMigrations } from "./db/migrate.js";
import { createOrg, createUser, saveLicense } from "./db/seed.js";
import { BackupService, updateInstallation } from "./services/backup-service.js";
import { createAccessLog } from "./lib/access-log.js";
import { runDemo } from "./demo/run-demo.js";
import { DEMO_PASSWORD } from "./demo/demo-scenario.js";

const cfg = loadInstallConfig();
const appVersion = process.env.SPREZZA_VERSION ?? "dev";
const [command, ...rest] = process.argv.slice(2);

function backupService(): BackupService {
  if (!cfg.backupDir || !cfg.pgBinDir) throw new Error("Pasta de backup e executáveis do PostgreSQL não configurados.");
  const opsLog = createAccessLog(join(cfg.logsDir, "ops.log"));
  return new BackupService({
    dir: cfg.backupDir,
    pgBinDir: cfg.pgBinDir,
    ownerUrl: cfg.databaseOwnerUrl,
    appUrl: cfg.databaseUrl,
    configPath: cfg.configPath,
    filesDir: cfg.filesDir,
    appVersion,
    timeZone: cfg.timeZone,
    opsLog: (e) => opsLog.info(e),
  });
}

/** Cria o banco da aplicação, se não existir, conectado ao banco "postgres". */
async function ensureDatabase(): Promise<void> {
  const u = new URL(cfg.databaseOwnerUrl);
  const name = decodeURIComponent(u.pathname.slice(1));
  u.pathname = "/postgres";
  const pool = new pg.Pool({ connectionString: u.toString(), max: 1 });
  try {
    const r = await pool.query("select 1 from pg_database where datname = $1", [name]);
    if (!r.rowCount) await pool.query(`create database "${name.replace(/"/g, '""')}" template template0 encoding 'UTF8'`);
  } finally {
    await pool.end();
  }
}

async function init(): Promise<void> {
  const { values } = parseArgs({
    args: rest,
    options: {
      license: { type: "string" },
      "admin-username": { type: "string" },
      "admin-name": { type: "string" },
      "admin-email": { type: "string" },
    },
  });
  // A senha provisória vem por variável de ambiente, nunca pela linha de comando.
  const password = process.env.SPREZZA_ADMIN_PASSWORD ?? "";
  if (!values.license || !values["admin-username"] || !values["admin-name"] || !values["admin-email"]) {
    throw new Error("Uso: ops-cli init --license <arquivo.lic> --admin-username <u> --admin-name <nome> --admin-email <e-mail> (senha em SPREZZA_ADMIN_PASSWORD)");
  }
  assertPasswordPolicy(password); // USR-07
  // INS-03: a licença é conferida antes de qualquer mudança.
  const signed = verifyLicense(readFileSync(values.license, "utf8"), publicKeys(serverLicenseKeys()));
  await ensureDatabase();
  await runMigrations(cfg.databaseOwnerUrl, cfg.databaseUrl);
  const pool = new pg.Pool({ connectionString: cfg.databaseOwnerUrl, max: 2 });
  try {
    const existing = await pool.query("select 1 from organization where id = $1", [signed.data.orgId]);
    if (existing.rowCount) {
      console.log("A organização da licença já existe; nada criado.");
      return;
    }
    const orgId = await createOrg(pool, signed.data.orgName, { id: signed.data.orgId });
    await saveLicense(pool, orgId, signed);
    // §11.2: usuário inicial com troca de senha obrigatória; USR-08: ele é o Proprietário.
    await createUser(pool, orgId, {
      username: values["admin-username"],
      name: values["admin-name"],
      email: values["admin-email"],
      password,
      role: "owner",
      mustChangePassword: true,
    });
    console.log(`Organização "${signed.data.orgName}" criada com o Proprietário ${values["admin-username"]}.`);
  } finally {
    await pool.end();
  }
}

async function check(): Promise<number> {
  const pool = new pg.Pool({ connectionString: cfg.databaseOwnerUrl, max: 1 });
  try {
    await pool.query("select 1");
    console.log("Banco: conexão ok.");
    const pending = await pendingMigrations(cfg.databaseOwnerUrl);
    console.log(pending ? `Migrações pendentes: ${pending} (rode ops-cli update).` : "Migrações: em dia.");
    const keys = publicKeys(serverLicenseKeys());
    const orgs = await pool.query<{ id: string; name: string; payload: string | null; signature: string | null; tz: string }>(
      `select o.id, o.name, l.payload, l.signature, o.timezone as tz
       from organization o left join license l on l.org_id = o.id where o.archived_at is null`,
    );
    let bad = 0;
    for (const o of orgs.rows) {
      let state = "missing";
      if (o.payload && o.signature) {
        try {
          const d = verifyLicense(JSON.stringify({ format: "sprezza-license/1", payload: o.payload, signature: o.signature }), keys, o.id).data;
          const today = new Intl.DateTimeFormat("en-CA", { timeZone: o.tz }).format(new Date());
          state = `${licenseState(d, today)} (até ${d.validUntil}, ${d.maxActiveUsers} usuários)`;
        } catch {
          state = "inválida (assinatura)";
        }
      }
      if (!state.startsWith("valid") && !state.startsWith("expiring")) bad++;
      console.log(`Licença de "${o.name}" [${o.id}]: ${state}`);
    }
    return pending || bad ? 1 : 0;
  } finally {
    await pool.end();
  }
}

try {
  switch (command) {
    case "init":
      await init();
      break;
    case "backup": {
      const { values } = parseArgs({ args: rest, options: { kind: { type: "string", default: "manual" } } });
      if (!BACKUP_KINDS.includes(values.kind as BackupKind)) throw new Error(`Tipo de backup inválido: ${values.kind}`);
      const b = await backupService().backup(values.kind as BackupKind, "ops-cli");
      console.log(`Backup gravado: ${join(cfg.backupDir!, b.name)}`);
      break;
    }
    case "update": {
      const r = await updateInstallation(backupService());
      console.log(`Backup antes da atualização: ${r.backup}. Migrações aplicadas: ${r.applied}.`);
      break;
    }
    case "demo": {
      const { values } = parseArgs({ args: rest, options: { "org-id": { type: "string" } } });
      const r = await runDemo({
        ownerUrl: cfg.databaseOwnerUrl,
        appUrl: cfg.databaseUrl,
        ...(values["org-id"] ? { orgId: values["org-id"] } : {}),
        log: (m) => console.log(`- ${m}`),
      });
      console.log(`Demonstração carregada em "${r.orgName}". Senha de todos os usuários: ${DEMO_PASSWORD}`);
      for (const u of r.users) console.log(`  ${u.username.padEnd(16)} ${u.name} (${u.role})`);
      break;
    }
    case "check":
      process.exitCode = await check();
      break;
    default:
      console.error("Comandos: init | backup [--kind manual|pre-update] | update | check | demo [--org-id <uuid>]");
      process.exitCode = 2;
  }
} catch (e) {
  const err = e as { code?: string; message: string; missing?: string[] };
  console.error(`Erro${err.code ? ` ${err.code}` : ""}: ${err.message}${err.missing?.length ? `\n  - ${err.missing.join("\n  - ")}` : ""}`);
  process.exitCode = 1;
}
