// Fatia 12 (§11.2): licença (INS-01 a 04) e backup, restauração, atualização
// e retenção (INS-04 a 06), contra Postgres real.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { inject } from "vitest";
import { buildApp } from "../src/app.js";
import { createOrg, createPerson, createUser } from "../src/db/seed.js";
import { devLicenseText, installDevLicense } from "../src/db/dev-license.js";
import { runMigrations } from "../src/db/migrate.js";
import { backupFileName } from "../src/lib/backup.js";
import { BackupService, updateInstallation, type BackupConfig } from "../src/services/backup-service.js";
import { PASSWORD, setupSuite } from "./helpers.js";

const s = await setupSuite();
const orgName = (tag: string) => `Org ${tag}`;

async function newPerson(orgId: string) {
  const tag = randomUUID().slice(0, 8);
  return createPerson(s.owner, orgId, { name: `Pessoa ${tag}`, email: `p-${tag}@exemplo.test` });
}

function createUserCall(cookie: string, personId: string) {
  return s.call(cookie, "POST", "/api/users", {
    personId,
    username: `u-${randomUUID().slice(0, 8)}`,
    globalRole: "contributor",
    temporaryPassword: "provisoria-123",
  });
}

describe("INS — licença", () => {
  test("INS-01 criar ou reativar usuário acima do limite da licença é recusado", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin", "contributor"]);
    await installDevLicense(s.owner, orgId, orgName(tag), { maxActiveUsers: 3 });
    const admin = await s.login(users.admin!);

    const third = await createUserCall(admin, await newPerson(orgId));
    expect(third.statusCode).toBe(201);

    const fourth = await createUserCall(admin, await newPerson(orgId));
    expect(fourth.statusCode).toBe(422);
    expect(fourth.json().code).toBe("INS-01");
    expect(fourth.json().missing.length).toBeGreaterThan(0);

    // desativar libera a vaga; reativar alguém com o limite cheio é recusado
    expect((await s.call(admin, "POST", `/api/users/${users.contributor!.userId}/deactivate`)).statusCode).toBe(200);
    const again = await createUserCall(admin, await newPerson(orgId));
    expect(again.statusCode).toBe(201);
    const back = await s.call(admin, "POST", `/api/users/${users.contributor!.userId}/reactivate`);
    expect(back.statusCode).toBe(422);
    expect(back.json().code).toBe("INS-01");

    const { rows } = await s.ownerQuery<{ n: number }>(orgId, "select count(*)::int as n from app_user where active and org_id = $1", [orgId]);
    expect(rows[0]!.n).toBe(3);
  });

  test("INS-01 licença com limite abaixo dos ativos é aceita com aviso e ninguém é desativado", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin", "pmo", "contributor"]);
    const admin = await s.login(users.admin!);
    const res = await s.call(admin, "POST", "/api/license", {
      license: devLicenseText({ orgId, orgName: orgName(tag), maxActiveUsers: 2 }),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ overLimit: true, activeUsers: 3, maxActiveUsers: 2, state: "valid" });
    const { rows } = await s.ownerQuery<{ n: number }>(orgId, "select count(*)::int as n from app_user where active and org_id = $1", [orgId]);
    expect(rows[0]!.n).toBe(3);
    const blocked = await createUserCall(admin, await newPerson(orgId));
    expect(blocked.json().code).toBe("INS-01");
  });

  test("INS-02 licença vencida deixa o sistema somente leitura; entrar, sair, trocar senha e instalar licença continuam", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin", "pmo"]);
    await installDevLicense(s.owner, orgId, orgName(tag), { validUntil: "2020-01-31" });
    const pmo = await s.login(users.pmo!); // entrar continua
    const admin = await s.login(users.admin!);

    expect((await s.call(pmo, "GET", "/api/auth/me")).statusCode).toBe(200);
    expect((await s.call(pmo, "GET", "/api/projects")).statusCode).toBe(200);

    const write = await s.call(pmo, "POST", "/api/projects", { code: "X-1", name: "Projeto", type: "simple" });
    expect(write.statusCode).toBe(403);
    expect(write.json().code).toBe("INS-02");
    expect(write.json().message).toContain("31/01/2020");
    expect(write.json().missing[0]).toContain("Licença");

    const pw = await s.call(pmo, "POST", "/api/auth/change-password", { currentPassword: PASSWORD, newPassword: "outra-senha-456" });
    expect(pw.statusCode).toBe(204);

    const banner = await s.call(pmo, "GET", "/api/license/banner");
    expect(banner.json()).toMatchObject({ state: "expired", readOnly: true });

    const install = await s.call(admin, "POST", "/api/license", { license: devLicenseText({ orgId, orgName: orgName(tag) }) });
    expect(install.statusCode).toBe(200);
    const after = await s.call(pmo, "POST", "/api/projects", { code: "X-1", name: "Projeto", type: "simple" });
    expect(after.json().code).not.toBe("INS-02");

    expect((await s.call(pmo, "POST", "/api/auth/logout")).statusCode).toBe(204);
  });

  test("INS-02 sem licença instalada o sistema também fica somente leitura", async () => {
    const { orgId, users } = await s.newOrg(["admin"]);
    await s.owner.query("delete from license where org_id = $1", [orgId]);
    const admin = await s.login(users.admin!);
    const res = await createUserCall(admin, await newPerson(orgId));
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("INS-02");
    const lic = await s.call(admin, "GET", "/api/license");
    expect(lic.json()).toMatchObject({ state: "missing", readOnly: true, installationCode: orgId });
  });

  test("INS-03 licença adulterada no banco não vale (a assinatura é conferida a cada uso)", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin"]);
    await installDevLicense(s.owner, orgId, orgName(tag), { validUntil: "2020-01-31" });
    // mudar a coluna não muda o que foi assinado
    await s.owner.query("update license set valid_until = '2099-12-31' where org_id = $1", [orgId]);
    const admin = await s.login(users.admin!);
    expect((await createUserCall(admin, await newPerson(orgId))).json().code).toBe("INS-02");
    // payload trocado sem nova assinatura: licença inválida
    const forged = Buffer.from(JSON.stringify({ orgId, orgName: "x", maxActiveUsers: 999, validUntil: "2099-12-31", issuedAt: "2026-01-01" })).toString("base64");
    await s.owner.query("update license set payload = $2 where org_id = $1", [orgId, forged]);
    const lic = await s.call(admin, "GET", "/api/license");
    expect(lic.json()).toMatchObject({ tampered: true, readOnly: true });
  });

  test("INS-03 instalar licença de outra organização ou com assinatura falsa é recusado", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin"]);
    const admin = await s.login(users.admin!);
    const other = await s.call(admin, "POST", "/api/license", {
      license: devLicenseText({ orgId: randomUUID(), orgName: orgName(tag) }),
    });
    expect(other.statusCode).toBe(422);
    expect(other.json().code).toBe("INS-03");
    expect(other.json().missing[0]).toContain("código da instalação");

    const file = JSON.parse(devLicenseText({ orgId, orgName: orgName(tag), maxActiveUsers: 5 })) as Record<string, string>;
    file.signature = Buffer.alloc(64, 7).toString("base64");
    const fake = await s.call(admin, "POST", "/api/license", { license: JSON.stringify(file) });
    expect(fake.statusCode).toBe(422);
    expect(fake.json().code).toBe("INS-03");

    const garbage = await s.call(admin, "POST", "/api/license", { license: "não é licença" });
    expect(garbage.json().code).toBe("INS-03");
  });

  test("INS-04 só o Administrador vê e instala a licença", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin", "pmo", "manager"]);
    for (const u of [users.pmo!, users.manager!]) {
      const c = await s.login(u);
      const get = await s.call(c, "GET", "/api/license");
      expect(get.statusCode).toBe(403);
      expect(get.json().code).toBe("INS-04");
      const post = await s.call(c, "POST", "/api/license", { license: devLicenseText({ orgId, orgName: orgName(tag) }) });
      expect(post.statusCode).toBe(403);
      expect(post.json().code).toBe("INS-04");
      expect((await s.call(c, "GET", "/api/backups")).json().code).toBe("INS-04");
    }
  });

  test("NUC-04 instalar licença grava auditoria", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin"]);
    const admin = await s.login(users.admin!);
    await s.call(admin, "POST", "/api/license", { license: devLicenseText({ orgId, orgName: orgName(tag), maxActiveUsers: 42 }) });
    const { rows } = await s.ownerQuery<{ actor_user_id: string; after: { max_active_users: number } }>(
      orgId,
      "select actor_user_id, after from audit_log where entity_type = 'license' and org_id = $1 order by id desc limit 1",
      [orgId],
    );
    expect(rows[0]!.actor_user_id).toBe(users.admin!.userId);
    expect(rows[0]!.after.max_active_users).toBe(42);
  });

  test("INS-02 aviso de vencimento só para Admin e PMO", async () => {
    const { orgId, users, tag } = await s.newOrg(["admin", "pmo", "contributor"]);
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    await installDevLicense(s.owner, orgId, orgName(tag), { validUntil: soon });
    const pmo = await s.call(await s.login(users.pmo!), "GET", "/api/license/banner");
    expect(pmo.json()).toMatchObject({ state: "expiring", readOnly: false });
    const colab = await s.call(await s.login(users.contributor!), "GET", "/api/license/banner");
    expect(colab.json().state).toBe("valid");
  });
});

// ---- Backup: banco próprio no container (a restauração troca o banco inteiro) ----

const PG_BIN =
  process.env.PG_BIN_DIR ?? resolve("A:/Ferramentas/sprezza-installer-deps/pg16/pgsql/bin");
const hasPg = existsSync(join(PG_BIN, process.platform === "win32" ? "pg_dump.exe" : "pg_dump"));
if (!hasPg) console.warn(`INS backup: pg_dump 16 não encontrado em ${PG_BIN}; defina PG_BIN_DIR. Testes de backup pulados.`);

async function newDatabase(migrate: boolean) {
  const name = `sprezza_bkp_${randomUUID().slice(0, 8)}`;
  await s.owner.query(`create database ${name}`);
  const ownerUrl = new URL(inject("dbOwnerUrl"));
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(inject("dbAppUrl"));
  appUrl.pathname = `/${name}`;
  if (migrate) await runMigrations(ownerUrl.toString(), appUrl.toString());
  return { name, ownerUrl: ownerUrl.toString(), appUrl: appUrl.toString() };
}

describe.skipIf(!hasPg)("INS — backup e restauração", () => {
  let dir: string;
  let cfg: BackupConfig;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let owner: pg.Pool;
  let orgId: string;
  let admin: { username: string; password: string };
  let pmo: { username: string; password: string };
  const dbs: string[] = [];

  beforeAll(async () => {
    const db = await newDatabase(true);
    dbs.push(db.name);
    dir = join("test-files", `bkp-${randomUUID()}`);
    await mkdir(dir, { recursive: true });
    cfg = {
      dir,
      pgBinDir: PG_BIN,
      ownerUrl: db.ownerUrl,
      appUrl: db.appUrl,
      configPath: join(dir, "sprezza.config.json"),
      filesDir: join(dir, "anexos"),
      appVersion: "0.0.0-test",
      timeZone: "America/Sao_Paulo",
    };
    app = await buildApp({ databaseUrl: db.appUrl, cookieSecure: false, logger: false, filesDir: join(dir, "anexos"), backup: cfg });
    owner = new pg.Pool({ connectionString: db.ownerUrl });
    owner.on("error", () => undefined); // a restauração derruba as conexões
    orgId = await createOrg(owner, "Org Backup");
    await installDevLicense(owner, orgId, "Org Backup");
    admin = await createUser(owner, orgId, { username: "adm.bkp", name: "Admin Bkp", email: "adm.bkp@exemplo.test", password: PASSWORD, role: "admin" });
    pmo = await createUser(owner, orgId, { username: "pmo.bkp", name: "PMO Bkp", email: "pmo.bkp@exemplo.test", password: PASSWORD, role: "pmo" });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await owner?.end();
    for (const d of dbs) await s.owner.query(`drop database if exists ${d} with (force)`);
    await rm(dir, { recursive: true, force: true });
  });

  async function loginB(u: { username: string; password: string }) {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: u });
    if (res.statusCode !== 200) throw new Error(`login falhou: ${res.body}`);
    return `sprezza_session=${res.cookies.find((c) => c.name === "sprezza_session")!.value}`;
  }
  const callB = (cookie: string, method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
    app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

  test("INS-04 só o Administrador faz, lista e restaura backup", async () => {
    const c = await loginB(pmo);
    for (const [m, u] of [["GET", "/api/backups"], ["POST", "/api/backups"], ["PATCH", "/api/backups/settings"]] as const) {
      const r = await callB(c, m, u, m === "PATCH" ? { retentionDays: 10 } : undefined);
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe("INS-04");
    }
    const r = await callB(c, "POST", "/api/backups/sprezza-20261210T153000123Z-manual.dump/restore", { confirm: "x" });
    expect(r.json().code).toBe("INS-04");
  });

  test("INS-05 restaurar volta os dados, faz backup antes, derruba sessões e audita", async () => {
    const c = await loginB(admin);
    const made = await callB(c, "POST", "/api/backups");
    expect(made.statusCode).toBe(200);
    const name = made.json().name as string;
    expect(made.json()).toMatchObject({ kind: "manual", createdBy: "adm.bkp", appVersion: "0.0.0-test" });
    expect(made.json().migration).toBeTruthy();

    // depois do backup, um dado novo
    await createPerson(owner, orgId, { name: "Depois do Backup", email: "depois@exemplo.test" });

    const noConfirm = await callB(c, "POST", `/api/backups/${name}/restore`, { confirm: "errado" });
    expect(noConfirm.statusCode).toBe(422);
    expect(noConfirm.json().code).toBe("INS-05");

    const res = await callB(c, "POST", `/api/backups/${name}/restore`, { confirm: name });
    expect(res.statusCode, res.body).toBe(200);
    const pre = res.json().preRestore as string;
    expect(pre).toMatch(/-pre-restore\.dump$/);

    const person = await owner.query("select 1 from person where name = 'Depois do Backup'");
    expect(person.rowCount).toBe(0);
    // a sessão usada antes da restauração caiu
    expect((await callB(c, "GET", "/api/auth/me")).statusCode).toBe(401);

    const c2 = await loginB(admin);
    const list = await callB(c2, "GET", "/api/backups");
    expect(list.json().backups.map((b: { name: string }) => b.name)).toEqual(expect.arrayContaining([name, pre]));

    const audit = await owner.query<{ after: { restoredFrom: string } }>(
      "select after from audit_log where entity_type = 'installation' and org_id = $1",
      [orgId],
    );
    expect(audit.rows.at(-1)!.after.restoredFrom).toBe(name);
  });

  test("INS-05 backup de versão mais nova que a instalada é recusado", async () => {
    const c = await loginB(admin);
    const made = (await callB(c, "POST", "/api/backups")).json() as { name: string };
    const newer = backupFileName(new Date(Date.now() + 1000), "manual");
    await copyFile(join(dir, made.name), join(dir, newer));
    await writeFile(join(dir, `${newer}.json`), JSON.stringify({ appVersion: "9.9.9", migration: "9999999999999", createdBy: "x" }));
    const res = await callB(c, "POST", `/api/backups/${newer}/restore`, { confirm: newer });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("INS-05");
    expect(res.json().missing[0]).toContain("9.9.9");
  });

  test("INS-06 retenção configurável apaga só os antigos e mantém o mais recente", async () => {
    const c = await loginB(admin);
    const old = [backupFileName(new Date("2020-01-01T05:00:00Z"), "auto"), backupFileName(new Date("2020-02-01T05:00:00Z"), "auto")];
    for (const n of old) await writeFile(join(dir, n), "");
    const bad = await callB(c, "PATCH", "/api/backups/settings", { retentionDays: 0 });
    expect(bad.statusCode).toBe(422);
    const ok = await callB(c, "PATCH", "/api/backups/settings", { retentionDays: 7 });
    expect(ok.json()).toEqual({ retentionDays: 7 });
    const files = await readdir(dir);
    for (const n of old) expect(files).not.toContain(n);
    expect((await callB(c, "GET", "/api/backups")).json().settings).toEqual({ retentionDays: 7 });
  });

  test("INS-06 automático do dia sai uma vez e respeita a hora", async () => {
    const svc = new BackupService(cfg);
    const before = (await svc.list()).filter((b) => b.kind === "auto").length;
    // 01:00 locais: ainda não
    expect(await svc.autoTick(new Date("2030-03-10T04:00:00Z"))).toBeNull();
    const made = await svc.autoTick(new Date()); // agora: sai, se não houver de hoje
    const again = await svc.autoTick(new Date());
    expect(again).toBeNull();
    const after = (await svc.list()).filter((b) => b.kind === "auto").length;
    expect(after).toBe(before + (made ? 1 : 0));
  });

  test("INS-05 atualização faz backup antes de migrar; sem backup, nada migra", async () => {
    const svc = new BackupService(cfg);
    const r = await updateInstallation(svc);
    expect(r.backup).toMatch(/-pre-update\.dump$/);
    expect(r.applied).toBe(0);

    // banco novo, sem migração, e pg_dump inexistente: a atualização para antes
    const fresh = await newDatabase(false);
    dbs.push(fresh.name);
    const broken = new BackupService({ ...cfg, ownerUrl: fresh.ownerUrl, appUrl: fresh.appUrl, pgBinDir: join(dir, "sem-pg") });
    await expect(updateInstallation(broken)).rejects.toMatchObject({ code: "INS-05" });
    const p = new pg.Pool({ connectionString: fresh.ownerUrl });
    const t = await p.query("select to_regclass('public.organization') as t");
    await p.end();
    expect(t.rows[0].t).toBeNull();
  });
  test("INS-05 o backup leva os anexos e a restauração repõe os que faltam", async () => {
    const c = await loginB(admin);
    const sha = "a".repeat(64);
    const rel = join(orgId, sha);
    await mkdir(join(cfg.filesDir!, orgId), { recursive: true });
    await writeFile(join(cfg.filesDir!, rel), "conteúdo do anexo");
    const made = await callB(c, "POST", "/api/backups");
    expect(made.json().attachments).toBeGreaterThanOrEqual(1);
    expect(existsSync(join(dir, "files", rel))).toBe(true);

    // o anexo some do servidor; restaurar o backup o devolve
    await rm(join(cfg.filesDir!, rel));
    const name = made.json().name as string;
    const res = await callB(c, "POST", `/api/backups/${name}/restore`, { confirm: name });
    expect(res.statusCode, res.body).toBe(200);
    expect(await readFile(join(cfg.filesDir!, rel), "utf8")).toBe("conteúdo do anexo");
  });

  test("INS-06 a retenção apaga do acervo os anexos que nenhum backup restante usa", async () => {
    const c = await loginB(admin);
    const shaOld = "b".repeat(64);
    const oldName = backupFileName(new Date("2020-03-01T05:00:00Z"), "auto");
    await writeFile(join(dir, oldName), "");
    await writeFile(join(dir, `${oldName}.files.json`), JSON.stringify([`${orgId}/${shaOld}`]));
    await mkdir(join(dir, "files", orgId), { recursive: true });
    await writeFile(join(dir, "files", orgId, shaOld), "só do backup antigo");

    const ok = await callB(c, "PATCH", "/api/backups/settings", { retentionDays: 7 });
    expect(ok.statusCode).toBe(200);
    expect(existsSync(join(dir, oldName))).toBe(false);
    expect(existsSync(join(dir, "files", orgId, shaOld))).toBe(false);
    // o anexo citado por um backup recente fica
    expect(existsSync(join(dir, "files", orgId, "a".repeat(64)))).toBe(true);
  });
});
