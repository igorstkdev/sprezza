// Fatia 10 — notificações da §9.2 (camada 2) e motor de automações sem editor
// (camada 3): AUT-01 a 05. Decisões do Igor de 10/12/2026 em docs/progresso.md.
import { createServer, type AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { SMTPServer } from "smtp-server";
import { createDb } from "../src/db/client.js";
import { runDailySweep } from "../src/services/sweep-service.js";
import { drainMailQueue } from "../src/services/mail-service.js";
import { setupSuite } from "./helpers.js";
import { scrFixtures } from "./scr-fixtures.js";
import { trdFixtures } from "./trd-fixtures.js";

process.env.SPREZZA_SECRET_KEY ??= "0".repeat(64);

const s = await setupSuite();
const { db: sysDb, pool: sysPool } = createDb(inject("dbAppUrl"));
afterAll(() => sysPool.end());

const trd = trdFixtures(s);
const scr = scrFixtures(s);
type Ck = string;

interface NotificationRow {
  kind: string;
  channel: string;
  title: string;
  entity_id: string | null;
  project_id: string | null;
  payload: Record<string, unknown>;
  sent_at: string | null;
  attempts: number;
  last_error: string | null;
}

/** Avisos de um usuário, vistos pelo dono do banco. */
async function notifs(orgId: string, userId: string, kind?: string, channel = "in_app"): Promise<NotificationRow[]> {
  const r = await s.ownerQuery<NotificationRow>(
    orgId,
    `select kind, channel::text, title, entity_id, project_id, payload, sent_at, attempts, last_error
       from notification where user_id = $1 and channel = $2 ${kind ? "and kind = $3" : ""} order by created_at`,
    kind ? [userId, channel, kind] : [userId, channel],
  );
  return r.rows;
}

async function sweep(orgId: string, opts: { today?: string; now?: string } = {}) {
  await runDailySweep(sysDb, { orgIds: [orgId], ...opts });
}

async function req(ck: Ck, method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT", url: string, body?: unknown, expected = 200) {
  const r = await s.app.inject({ method, url, headers: { cookie: ck }, ...(body === undefined ? {} : { payload: body as object }) });
  expect(r.statusCode, `${method} ${url}: ${r.body}`).toBe(expected);
  return r.body ? r.json() : null;
}

/** Simples: PMO, Gestor (Responsável), dois Colaboradores membros, um de fora. */
async function simpleScenario() {
  const org = await s.newOrg(["admin", "pmo", "pmo", "manager", "contributor", "contributor", "contributor"]);
  const [adminU, pmoU, pmo2U, mgrU, colabU, colab2U, outsiderU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr = await s.login(mgrU);
  const created = await req(mgr, "POST", "/api/projects", { code: `S-${org.tag}`, name: "Mudança do escritório", type: "simple" }, 201);
  const projectId: string = created.id;
  for (const u of [colabU, colab2U]) {
    await req(mgr, "POST", `/api/projects/${projectId}/members`, { personId: u.personId, role: "member" }, 201);
  }
  return {
    ...org, projectId, base: `/api/projects/${projectId}`, adminU, pmoU, pmo2U, mgrU, colabU, colab2U, outsiderU, mgr,
    admin: await s.login(adminU),
    pmo: await s.login(pmoU),
    pmo2: await s.login(pmo2U),
    colab: await s.login(colabU),
    colab2: await s.login(colab2U),
  };
}

async function tasksNamed(orgId: string, projectId: string): Promise<string[]> {
  const r = await s.ownerQuery<{ name: string }>(orgId, "select name from task where project_id = $1 and archived_at is null order by created_at", [projectId]);
  return r.rows.map((x) => x.name);
}

async function runs(orgId: string, automationId: string) {
  const r = await s.ownerQuery<{ status: string; depth: number; detail: Record<string, unknown> }>(
    orgId,
    "select status::text, depth, detail from automation_run where automation_id = $1 order by started_at, id",
    [automationId],
  );
  return r.rows;
}

// ------------------------------------------------------------------- AUT-05

describe("AUT-05 silenciar notificações", () => {
  test("AUT-05 opção de silenciar aprovações não aparece e é recusada", async () => {
    const sc = await simpleScenario();
    const prefs = (await req(sc.colab, "GET", "/api/me/notification-prefs")) as {
      kind: string; channel: string; enabled: boolean; locked: boolean;
    }[];
    for (const kind of ["cr_approval", "gate_approval"]) {
      const rows = prefs.filter((p) => p.kind === kind);
      expect(rows).toHaveLength(2);
      expect(rows.every((p) => p.locked && p.enabled)).toBe(true);
    }
    expect(prefs.filter((p) => !["cr_approval", "gate_approval"].includes(p.kind)).every((p) => !p.locked)).toBe(true);
    const r = await s.app.inject({
      method: "PUT", url: "/api/me/notification-prefs", headers: { cookie: sc.colab },
      payload: { kind: "cr_approval", channel: "in_app", enabled: false },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("AUT-05");
    // Nem pelo banco.
    await expect(
      s.ownerQuery(sc.orgId, "insert into notification_pref (org_id, user_id, kind, channel, enabled) values ($1, $2, 'gate_approval', 'email', false)", [
        sc.orgId, sc.colabU.userId,
      ]),
    ).rejects.toThrow(/AUT-05/);
  });

  test("AUT-05 aviso não crítico silenciado não chega; os outros continuam", async () => {
    const sc = await simpleScenario();
    await req(sc.colab, "PUT", "/api/me/notification-prefs", { kind: "assigned", channel: "in_app", enabled: false });
    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Contratar a mudança", responsiblePersonId: sc.colabU.personId }, 201);
    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Embalar arquivos", responsiblePersonId: sc.colab2U.personId }, 201);
    expect(await notifs(sc.orgId, sc.colabU.userId, "assigned")).toHaveLength(0);
    expect(await notifs(sc.orgId, sc.colab2U.userId, "assigned")).toHaveLength(1);
    const prefs = (await req(sc.colab, "GET", "/api/me/notification-prefs")) as { kind: string; channel: string; enabled: boolean }[];
    expect(prefs.find((p) => p.kind === "assigned" && p.channel === "in_app")!.enabled).toBe(false);
  });
});

// --------------------------------------------------------------------- §9.2

describe("§9.2 notificações da v1", () => {
  test("§9.2 tarefa atribuída a mim: avisa o responsável, não quem atribuiu nem quem está fora do projeto", async () => {
    const sc = await simpleScenario();
    const t = await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Contratar a mudança", responsiblePersonId: sc.colabU.personId }, 201);
    const mine = await notifs(sc.orgId, sc.colabU.userId, "assigned");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.entity_id).toBe(t.task.id);
    expect(mine[0]!.title).toContain("Contratar a mudança");
    expect(await notifs(sc.orgId, sc.mgrU.userId)).toHaveLength(0);
    // Trocar o responsável avisa o novo.
    await req(sc.mgr, "PATCH", `${sc.base}/tasks/${t.task.id}`, { responsiblePersonId: sc.colab2U.personId });
    expect(await notifs(sc.orgId, sc.colab2U.userId, "assigned")).toHaveLength(1);
    // A lista do próprio usuário e o contador.
    const list = await req(sc.colab2, "GET", "/api/notifications");
    expect(list.items).toHaveLength(1);
    expect((await req(sc.colab2, "GET", "/api/notifications/unread-count")).count).toBe(1);
    await req(sc.colab2, "POST", `/api/notifications/${list.items[0].id}/read`);
    expect((await req(sc.colab2, "GET", "/api/notifications/unread-count")).count).toBe(0);
    // Ninguém lê o aviso de outro.
    expect((await req(sc.colab, "GET", "/api/notifications")).items.some((n: { id: string }) => n.id === list.items[0].id)).toBe(false);
    const other = await s.app.inject({ method: "POST", url: `/api/notifications/${list.items[0].id}/read`, headers: { cookie: sc.colab } });
    expect(other.statusCode).toBe(404);
  });

  test("§9.2 prazo em X dias: padrão 2 dias, configurável no projeto, sem repetir", async () => {
    const sc = await simpleScenario();
    const today = await trd.orgToday(sc.orgId);
    const in2 = await trd.orgToday(sc.orgId, 2);
    const in3 = await trd.orgToday(sc.orgId, 3);
    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Em dois dias", responsiblePersonId: sc.colabU.personId, plannedStart: today, plannedFinish: in2 }, 201);
    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Em três dias", responsiblePersonId: sc.colabU.personId, plannedStart: today, plannedFinish: in3 }, 201);
    expect((await req(sc.mgr, "GET", `${sc.base}/reminders`)).dueSoonDays).toBe(2);
    await sweep(sc.orgId, { today });
    await sweep(sc.orgId, { today });
    let due = await notifs(sc.orgId, sc.colabU.userId, "due_soon");
    expect(due.map((n) => n.title)).toEqual([expect.stringContaining("Em dois dias")]);
    // Colaborador não muda o lembrete do projeto.
    const no = await s.app.inject({ method: "PUT", url: `${sc.base}/reminders`, headers: { cookie: sc.colab }, payload: { dueSoonDays: 3 } });
    expect(no.statusCode).toBe(403);
    await req(sc.mgr, "PUT", `${sc.base}/reminders`, { dueSoonDays: 3 });
    await sweep(sc.orgId, { today });
    due = await notifs(sc.orgId, sc.colabU.userId, "due_soon");
    expect(due).toHaveLength(2);
  });

  test("§9.2 SIM-03 tarefa vencida avisa o responsável e o gestor", async () => {
    const sc = await simpleScenario();
    const ago = await trd.orgToday(sc.orgId, -5);
    const yesterday = await trd.orgToday(sc.orgId, -1);
    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Pagar o sinal", responsiblePersonId: sc.colabU.personId, plannedStart: ago, plannedFinish: yesterday }, 201);
    await sweep(sc.orgId);
    await sweep(sc.orgId);
    expect(await notifs(sc.orgId, sc.colabU.userId, "overdue")).toHaveLength(1);
    expect(await notifs(sc.orgId, sc.mgrU.userId, "overdue")).toHaveLength(1);
    expect(await notifs(sc.orgId, sc.colab2U.userId)).toHaveLength(0);
  });

  test("§9.2 risco que virou crítico e issue crítica vencida", async () => {
    const sc = await trd.planningScenario();
    const base = `/api/projects/${sc.projectId}`;
    const risk = await req(sc.member, "POST", `${base}/risks`, { title: "Fornecedor atrasa", category: "Prazo", probability: 2, impact: 3 }, 201);
    expect(await notifs(sc.orgId, sc.mgrU.userId, "risk_critical")).toHaveLength(0);
    await req(sc.member, "PATCH", `${base}/risks/${risk.id}`, {
      probability: 5, impact: 4, ownerPersonId: sc.memberU.personId, responsePlan: "Contratar segundo fornecedor",
    });
    expect(await notifs(sc.orgId, sc.mgrU.userId, "risk_critical")).toHaveLength(1);
    // Quem fez a mudança não é avisado; o dono é ele mesmo.
    expect(await notifs(sc.orgId, sc.memberU.userId, "risk_critical")).toHaveLength(0);

    const yesterday = await trd.orgToday(sc.orgId, -1);
    await req(sc.mgr, "POST", `${base}/issues`, {
      title: "Licença vencida", priority: "critical", ownerPersonId: sc.memberU.personId, dueDate: yesterday,
    }, 201);
    await req(sc.mgr, "POST", `${base}/issues`, { title: "Sala pequena", priority: "high", ownerPersonId: sc.memberU.personId, dueDate: yesterday }, 201);
    await sweep(sc.orgId);
    await sweep(sc.orgId);
    const owner = await notifs(sc.orgId, sc.memberU.userId, "issue_critical_overdue");
    expect(owner.map((n) => n.title)).toEqual([expect.stringContaining("Licença vencida")]);
    expect(await notifs(sc.orgId, sc.mgrU.userId, "issue_critical_overdue")).toHaveLength(1);
    expect(await notifs(sc.orgId, sc.outsiderU.userId)).toHaveLength(0);
  });

  test("§9.2 gate aguardando o patrocinador: TAP pronto (G1) e baseline pronta (G2)", async () => {
    const sc = await trd.executionScenario();
    const gates = await notifs(sc.orgId, sc.sponsorU.userId, "gate_approval");
    expect(gates.map((n) => n.payload.gate).sort()).toEqual(["G1", "G2"]);
    expect(await notifs(sc.orgId, sc.mgrU.userId, "gate_approval")).toHaveLength(0);
  });

  test("§9.2 CR aguardando minha aprovação: patrocinador; Gerente só quando abaixo do limite", async () => {
    const cr = (title: string) => ({
      title, description: "Incluir o módulo fiscal", justification: "Exigência legal nova", alternatives: "Adiar",
      operations: [{ op: "update_task", taskId: "", durationDays: 4 }],
    });
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const body = cr("Ampliar a configuração");
    body.operations[0]!.taskId = sc.a;
    const c = await req(sc.member, "POST", `${base}/change-requests`, body, 201);
    expect(await notifs(sc.orgId, sc.sponsorU.userId, "cr_approval")).toHaveLength(0);
    await req(sc.member, "POST", `${base}/change-requests/${c.id}/submit`);
    expect(await notifs(sc.orgId, sc.sponsorU.userId, "cr_approval")).toHaveLength(1);
    expect(await notifs(sc.orgId, sc.mgrU.userId, "cr_approval")).toHaveLength(0);

    const sc2 = await trd.executionScenario({ crThreshold: 100000 });
    const base2 = `/api/projects/${sc2.projectId}`;
    const body2 = cr("Ajustar a configuração");
    body2.operations[0]!.taskId = sc2.a;
    const c2 = await req(sc2.member, "POST", `${base2}/change-requests`, body2, 201);
    await req(sc2.member, "POST", `${base2}/change-requests/${c2.id}/submit`);
    expect(await notifs(sc2.orgId, sc2.sponsorU.userId, "cr_approval")).toHaveLength(1);
    expect(await notifs(sc2.orgId, sc2.mgrU.userId, "cr_approval")).toHaveLength(1);
  });

  test("§9.2 fim da sprint em 2 dias com o Sprint Goal em risco e Review aguardando registro", async () => {
    const sc = await scr.scrumScenario();
    await scr.publishDod(sc);
    const a = await scr.refinedItem(sc, "Abrir chamado");
    const b = await scr.refinedItem(sc, "Acompanhar chamado");
    const sp = await scr.plannedSprint(sc, [a, b], { endOffset: 2 });
    await scr.startSprint(sc, sp.id);
    await sweep(sc.orgId);
    await sweep(sc.orgId);
    for (const u of [sc.poU, sc.smU, sc.devU, sc.dev2U]) {
      expect(await notifs(sc.orgId, u.userId, "sprint_goal_risk")).toHaveLength(1);
    }
    expect(await notifs(sc.orgId, sc.outsiderU.userId)).toHaveLength(0);
    expect(await notifs(sc.orgId, sc.smU.userId, "review_pending")).toHaveLength(0);
    // No dia do término, sem Review registrada: SM e PO.
    await sweep(sc.orgId, { today: sp.end });
    await sweep(sc.orgId, { today: sp.end });
    expect(await notifs(sc.orgId, sc.smU.userId, "review_pending")).toHaveLength(1);
    expect(await notifs(sc.orgId, sc.poU.userId, "review_pending")).toHaveLength(1);
    expect(await notifs(sc.orgId, sc.devU.userId, "review_pending")).toHaveLength(0);
  });

  test("§9.2 status report semanal ao patrocinador: segunda a partir das 8h, uma vez por semana, só indicadores", async () => {
    const sc = await trd.executionScenario();
    // Próxima segunda-feira no fuso da organização (America/Sao_Paulo, UTC-3).
    const { rows } = await s.ownerQuery<{ d: string }>(
      sc.orgId,
      "select (d + ((8 - extract(isodow from d)::int) % 7))::text as d from (select (now() at time zone 'America/Sao_Paulo')::date + 1 as d) x",
    );
    const monday = rows[0]!.d;
    await sweep(sc.orgId, { today: monday, now: `${monday}T10:30:00Z` }); // 7h30
    expect(await notifs(sc.orgId, sc.sponsorU.userId, "status_report")).toHaveLength(0);
    await sweep(sc.orgId, { today: monday, now: `${monday}T11:30:00Z` }); // 8h30
    await sweep(sc.orgId, { today: monday, now: `${monday}T15:00:00Z` });
    const rep = await notifs(sc.orgId, sc.sponsorU.userId, "status_report");
    expect(rep).toHaveLength(1);
    const p = rep[0]!.payload as { health: Record<string, string>; progress: unknown; risks: unknown; issues: unknown; milestones: unknown };
    expect(Object.keys(p.health).sort()).toEqual(["cost", "issues", "overall", "risks", "schedule", "sprint"]);
    expect(p).toHaveProperty("progress");
    expect(p).toHaveProperty("risks");
    expect(p).toHaveProperty("issues");
    expect(p).toHaveProperty("milestones");
    expect(await notifs(sc.orgId, sc.mgrU.userId, "status_report")).toHaveLength(0);
  });

  test("§9.2 alerta aberto avisa o dono (SIM-03 vira 'vencida'; os demais 'alerta aberto')", async () => {
    const sc = await trd.executionScenario();
    // TRD-17: tarefa em andamento parada além do limite → alerta ao responsável.
    const start = await trd.orgToday(sc.orgId, -30);
    const r = await trd.progress(sc.mgr, sc, sc.a, { percentComplete: 10, actualStart: start });
    expect(r.statusCode, r.body).toBe(200);
    await s.ownerQuery(sc.orgId, "update task set last_progress_on = $2 where id = $1", [sc.a, start]);
    await sweep(sc.orgId);
    const alerts = await s.ownerQuery<{ rule_code: string; owner_person_id: string }>(sc.orgId, "select rule_code, owner_person_id from alert where resolved_at is null");
    const mine = alerts.rows.filter((a) => a.owner_person_id === sc.memberU.personId);
    expect(mine.length).toBeGreaterThan(0);
    expect((await notifs(sc.orgId, sc.memberU.userId, "alert_opened")).length).toBe(mine.length);
  });
});

// ------------------------------------------------------------------ e-mail

describe("§9.2 e-mail pelo SMTP da organização", () => {
  const received: { to: string[]; raw: string }[] = [];
  let smtp: SMTPServer;
  let port = 0;
  beforeAll(async () => {
    smtp = new SMTPServer({
      authOptional: true,
      allowInsecureAuth: true,
      disabledCommands: ["STARTTLS"],
      onAuth(auth, _session, cb) {
        cb(null, { user: auth.username });
      },
      onData(stream, session, cb) {
        let raw = "";
        stream.on("data", (c: Buffer) => (raw += c.toString()));
        stream.on("end", () => {
          received.push({ to: session.envelope.rcptTo.map((r) => r.address), raw });
          cb();
        });
      },
    });
    await new Promise<void>((ok) => smtp.listen(0, "127.0.0.1", ok));
    port = (smtp.server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((ok) => smtp.close(ok)));

  test("§9.2 sem SMTP só o aviso no sistema; com SMTP o e-mail sai; só o Admin configura e a senha nunca volta", async () => {
    const sc = await simpleScenario();
    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Antes do SMTP", responsiblePersonId: sc.colabU.personId }, 201);
    expect(await notifs(sc.orgId, sc.colabU.userId, "assigned", "email")).toHaveLength(0);

    const cfg = { host: "127.0.0.1", port, secure: false, username: "sprezza", password: "senha-smtp-secreta", fromAddress: "sprezza@exemplo.test" };
    const no = await s.app.inject({ method: "PUT", url: "/api/admin/smtp", headers: { cookie: sc.pmo }, payload: cfg });
    expect(no.statusCode).toBe(403);
    const saved = await req(sc.admin, "PUT", "/api/admin/smtp", cfg);
    expect(JSON.stringify(saved)).not.toContain("senha-smtp-secreta");
    expect(saved.hasPassword).toBe(true);
    const audit = await s.ownerQuery<{ after: Record<string, unknown> }>(sc.orgId, "select after from audit_log where entity_type = 'org_smtp'");
    expect(JSON.stringify(audit.rows)).not.toContain("password_enc");

    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Depois do SMTP", responsiblePersonId: sc.colabU.personId }, 201);
    expect(await notifs(sc.orgId, sc.colabU.userId, "assigned", "email")).toHaveLength(1);
    await drainMailQueue(sysDb, { orgIds: [sc.orgId] });
    const sent = await notifs(sc.orgId, sc.colabU.userId, "assigned", "email");
    expect(sent[0]!.sent_at).not.toBeNull();
    expect(received.some((m) => m.to.includes(`${sc.colabU.username}@exemplo.test`) && m.raw.includes("Depois do SMTP"))).toBe(true);
  });

  test("§9.2 e-mail que falha fica na fila e é enviado de novo depois", async () => {
    const sc = await simpleScenario();
    // Porta sem servidor.
    const closed = createServer();
    await new Promise<void>((ok) => closed.listen(0, "127.0.0.1", ok));
    const deadPort = (closed.address() as AddressInfo).port;
    await new Promise<void>((ok) => closed.close(() => ok()));
    await req(sc.admin, "PUT", "/api/admin/smtp", { host: "127.0.0.1", port: deadPort, secure: false, fromAddress: "sprezza@exemplo.test" });
    await req(sc.mgr, "POST", `${sc.base}/tasks`, { name: "Falha no envio", responsiblePersonId: sc.colabU.personId }, 201);
    await drainMailQueue(sysDb, { orgIds: [sc.orgId] });
    let row = (await notifs(sc.orgId, sc.colabU.userId, "assigned", "email"))[0]!;
    expect(row.sent_at).toBeNull();
    expect(row.attempts).toBe(1);
    expect(row.last_error).toBeTruthy();
    await req(sc.admin, "PUT", "/api/admin/smtp", { host: "127.0.0.1", port, secure: false, fromAddress: "sprezza@exemplo.test" });
    await drainMailQueue(sysDb, { orgIds: [sc.orgId], now: new Date(Date.now() + 60 * 60_000).toISOString() });
    row = (await notifs(sc.orgId, sc.colabU.userId, "assigned", "email"))[0]!;
    expect(row.sent_at).not.toBeNull();
    expect(row.attempts).toBe(2);
  });
});

// -------------------------------------------------------------- AUT-01..04

describe("AUT-02 ações permitidas por tipo", () => {
  test("AUT-02 configurar \"mover para Feito\" num projeto Scrum é recusado", async () => {
    const sc = await scr.scrumScenario();
    const r = await s.app.inject({
      method: "POST", url: `/api/projects/${sc.projectId}/automations`, headers: { cookie: sc.pmo },
      payload: { name: "Fechar item", trigger: { kind: "task_created" }, actions: [{ kind: "set_status", statusId: sc.projectId }] },
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("AUT-02");
    expect(r.json().missing.length).toBe(1);
  });

  test("AUT-02 Tradicional também recusa mudar status; Simples aceita; Colaborador não configura", async () => {
    const t = await trd.planningScenario();
    const r = await s.app.inject({
      method: "POST", url: `/api/projects/${t.projectId}/automations`, headers: { cookie: t.mgr },
      payload: { name: "Concluir", trigger: { kind: "task_created" }, actions: [{ kind: "set_status", statusId: t.projectId }] },
    });
    expect(r.json().code).toBe("AUT-02");
    const sc = await simpleScenario();
    const st = await req(sc.mgr, "GET", "/api/simple-statuses");
    const done = (st as { id: string; category: string }[]).find((x) => x.category === "completed")!;
    await req(sc.mgr, "POST", `${sc.base}/automations`, {
      name: "Concluir lembretes", trigger: { kind: "task_created", nameContains: "Lembrete" }, actions: [{ kind: "set_status", statusId: done.id }],
    }, 201);
    const no = await s.app.inject({
      method: "POST", url: `${sc.base}/automations`, headers: { cookie: sc.colab },
      payload: { name: "x", trigger: { kind: "task_created" }, actions: [{ kind: "tag", tag: "x" }] },
    });
    expect(no.statusCode).toBe(403);
    // Roda: a tarefa nasce concluída.
    const task = await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "Lembrete de pagar o aluguel" }, 201);
    const row = await s.ownerQuery<{ status: string }>(sc.orgId, "select status::text from task where id = $1", [task.task.id]);
    expect(row.rows[0]!.status).toBe("completed");
  });
});

describe("AUT-01 a automação age com as regras e permissões de quem configurou", () => {
  test("AUT-01 criar tarefa num Tradicional com baseline é recusado pela regra do método (TRD-05)", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const a = await req(sc.mgr, "POST", `${base}/automations`, {
      name: "Tarefa para cada issue", trigger: { kind: "issue_created" }, actions: [{ kind: "create_task", name: "Tratar a issue", wbsNodeId: sc.pkg }],
    }, 201);
    await req(sc.member, "POST", `${base}/issues`, { title: "Servidor lento", priority: "medium" }, 201);
    const r = await runs(sc.orgId, a.id);
    expect(r).toHaveLength(1);
    expect(r[0]!.status).toBe("refused");
    expect(r[0]!.detail.code).toBe("TRD-05");
    const t = await s.ownerQuery(sc.orgId, "select 1 from task where project_id = $1 and name = 'Tratar a issue'", [sc.projectId]);
    expect(t.rowCount).toBe(0);
  });

  test("AUT-01 quem configurou foi desativado: a automação é recusada", async () => {
    const sc = await simpleScenario();
    const a = await req(sc.pmo2, "POST", `${sc.base}/automations`, {
      name: "Avisar o gestor", trigger: { kind: "task_created" }, actions: [{ kind: "notify", role: "manager", message: "Tarefa nova" }],
    }, 201);
    await req(sc.admin, "POST", `/api/users/${sc.pmo2U.userId}/deactivate`);
    await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "Qualquer" }, 201);
    const r = await runs(sc.orgId, a.id);
    expect(r.map((x) => x.status)).toEqual(["refused"]);
    expect(r[0]!.detail.code).toBe("AUT-01");
    expect(await notifs(sc.orgId, sc.mgrU.userId, "automation")).toHaveLength(0);
  });

  test("AUT-01 quem configurou perdeu o perfil de Gestor: a automação é recusada pela permissão", async () => {
    const sc = await simpleScenario();
    const a = await req(sc.mgr, "POST", `${sc.base}/automations`, {
      name: "Etiquetar", trigger: { kind: "task_created" }, actions: [{ kind: "tag", tag: "x" }],
    }, 201);
    await req(sc.admin, "PATCH", `/api/users/${sc.mgrU.userId}/role`, { globalRole: "contributor" });
    await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "Qualquer" }, 201);
    const r = await runs(sc.orgId, a.id);
    expect(r.map((x) => x.status)).toEqual(["refused"]);
    expect(r[0]!.detail.code).toBe("NUC-01");
    expect((r[0]!.detail.missing as string[]).length).toBeGreaterThan(0);
  });

  test("AUT-01 automação que tenta abrir Retro (gravada fora do catálogo) é recusada na execução", async () => {
    const sc = await scr.scrumScenario();
    const ins = await s.ownerQuery<{ id: string }>(
      sc.orgId,
      `insert into automation (org_id, project_id, name, layer, trigger, actions, created_by)
       values ($1, $2, 'Abrir Retro', 3, '{"kind":"issue_created"}', '[{"kind":"open_retro"}]', $3) returning id`,
      [sc.orgId, sc.projectId, sc.pmoU.userId],
    );
    await req(sc.dev, "POST", `${sc.base.replace("/scrum", "")}/issues`, { title: "Ambiente fora do ar", priority: "medium" }, 201);
    const r = await runs(sc.orgId, ins.rows[0]!.id);
    expect(r.map((x) => x.status)).toEqual(["refused"]);
    expect(r[0]!.detail.code).toBe("AUT-02");
  });

  test("AUT-01 notificar: avisa o papel do projeto com a mensagem configurada", async () => {
    const sc = await simpleScenario();
    await req(sc.mgr, "POST", `${sc.base}/automations`, {
      name: "Avisar o gestor", trigger: { kind: "task_created" }, actions: [{ kind: "notify", role: "manager", message: "Tarefa nova no projeto" }],
    }, 201);
    await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "Comprar caixas" }, 201);
    const n = await notifs(sc.orgId, sc.mgrU.userId, "automation");
    expect(n).toHaveLength(1);
    expect(n[0]!.title).toContain("Tarefa nova no projeto");
  });
});

describe("AUT-03 auditoria identifica a automação", () => {
  test("AUT-03 registro de auditoria identifica a automação e quem a configurou", async () => {
    const sc = await simpleScenario();
    const a = await req(sc.mgr, "POST", `${sc.base}/automations`, {
      name: "Atribuir compras", trigger: { kind: "task_created", nameContains: "Comprar" }, actions: [{ kind: "assign", personId: sc.colab2U.personId }],
    }, 201);
    const t = await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "Comprar caixas" }, 201);
    const row = await s.ownerQuery<{ responsible_person_id: string }>(sc.orgId, "select responsible_person_id from task where id = $1", [t.task.id]);
    expect(row.rows[0]!.responsible_person_id).toBe(sc.colab2U.personId);
    const audit = (await req(sc.mgr, "GET", `/api/audit?entityType=task&entityId=${t.task.id}&projectId=${sc.projectId}`)) as {
      action: string; actorUserId: string | null; automationId: string | null; automationName: string | null; actorName: string | null;
    }[];
    const byAutomation = audit.filter((x) => x.automationId);
    expect(byAutomation).toHaveLength(1);
    expect(byAutomation[0]!.automationId).toBe(a.id);
    expect(byAutomation[0]!.automationName).toBe("Atribuir compras");
    expect(byAutomation[0]!.actorUserId).toBe(sc.mgrU.userId);
    // A criação feita pela pessoa não tem automação.
    expect(audit.find((x) => x.action === "insert")!.automationId).toBeNull();
    // A execução também fica na auditoria, com a automação e quem a configurou.
    const runAudit = await s.ownerQuery<{ actor_user_id: string; actor_automation_id: string }>(
      sc.orgId, "select actor_user_id, actor_automation_id from audit_log where entity_type = 'automation_run' and actor_automation_id = $1", [a.id],
    );
    expect(runAudit.rows).toEqual([{ actor_user_id: sc.mgrU.userId, actor_automation_id: a.id }]);
    // A pessoa atribuída pela automação é avisada.
    expect(await notifs(sc.orgId, sc.colab2U.userId, "assigned")).toHaveLength(1);
  });
});

describe("AUT-04 cadeia limitada a 3 níveis", () => {
  test("AUT-04 A dispara B que dispara A: a segunda execução de A não acontece e o PMO é alertado", async () => {
    const sc = await simpleScenario();
    const a = await req(sc.mgr, "POST", `${sc.base}/automations`, {
      name: "A", trigger: { kind: "task_created", nameContains: "alfa" }, actions: [{ kind: "create_task", name: "beta" }],
    }, 201);
    const b = await req(sc.mgr, "POST", `${sc.base}/automations`, {
      name: "B", trigger: { kind: "task_created", nameContains: "beta" }, actions: [{ kind: "create_task", name: "alfa" }],
    }, 201);
    await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "alfa" }, 201);
    expect(await tasksNamed(sc.orgId, sc.projectId)).toEqual(["alfa", "beta", "alfa"]);
    expect((await runs(sc.orgId, a.id)).map((r) => [r.status, r.depth])).toEqual([["ok", 1], ["loop_stopped", 3]]);
    expect((await runs(sc.orgId, b.id)).map((r) => [r.status, r.depth])).toEqual([["ok", 2]]);
    const alert = await s.ownerQuery(sc.orgId, "select 1 from alert where rule_code = 'AUT-04' and entity_id = $1 and resolved_at is null", [a.id]);
    expect(alert.rowCount).toBe(1);
    expect(await notifs(sc.orgId, sc.pmoU.userId, "alert_opened")).toHaveLength(1);
    expect(await notifs(sc.orgId, sc.pmo2U.userId, "alert_opened")).toHaveLength(1);
  });

  test("AUT-04 cadeia de 4 automações para no 4º nível", async () => {
    const sc = await simpleScenario();
    const names = ["um", "dois", "tres", "quatro", "cinco"];
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const a = await req(sc.mgr, "POST", `${sc.base}/automations`, {
        name: `A${i + 1}`, trigger: { kind: "task_created", nameContains: names[i] }, actions: [{ kind: "create_task", name: names[i + 1] }],
      }, 201);
      ids.push(a.id);
    }
    await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "um" }, 201);
    expect(await tasksNamed(sc.orgId, sc.projectId)).toEqual(["um", "dois", "tres", "quatro"]);
    expect((await runs(sc.orgId, ids[3]!)).map((r) => [r.status, r.depth])).toEqual([["loop_stopped", 4]]);
  });

  test("AUT-04 lista e histórico de execuções no projeto; desativada não roda", async () => {
    const sc = await simpleScenario();
    const a = await req(sc.mgr, "POST", `${sc.base}/automations`, {
      name: "Etiquetar", trigger: { kind: "task_created" }, actions: [{ kind: "tag", tag: "mudanca" }],
    }, 201);
    await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "x" }, 201);
    const tags = await s.ownerQuery<{ tags: string[] }>(sc.orgId, "select tags from project where id = $1", [sc.projectId]);
    expect(tags.rows[0]!.tags).toContain("mudanca");
    await req(sc.mgr, "PATCH", `${sc.base}/automations/${a.id}`, { active: false });
    await req(sc.colab, "POST", `${sc.base}/tasks`, { name: "y" }, 201);
    const list = await req(sc.colab, "GET", `${sc.base}/automations`);
    expect(list.items).toHaveLength(1);
    expect(list.items[0].active).toBe(false);
    expect(list.runs.map((r: { status: string }) => r.status)).toEqual(["ok"]);
  });
});
