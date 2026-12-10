// Fatia 9a — saúde calculada e declarada (§8.1), alertas (§8.2), Índice de
// Aderência (§8.4) e COR-05. Decisões do Igor de 09/12/2026 em docs/progresso.md.
import { afterAll, describe, expect, inject, test } from "vitest";
import { createDb } from "../src/db/client.js";
import { runDailySweep } from "../src/services/sweep-service.js";
import { setupSuite } from "./helpers.js";
import { scrFixtures } from "./scr-fixtures.js";
import { trdFixtures } from "./trd-fixtures.js";

const s = await setupSuite();
const { db: sweepDb, pool: sweepPool } = createDb(inject("dbAppUrl"));
afterAll(() => sweepPool.end());

const trd = trdFixtures(s);
const scr = scrFixtures(s);
type Ck = string;
const REASON = "Cliente confirmou a nova data de entrega";

interface HealthDto {
  computed: { overall: string; schedule: string; cost: string; sprint: string; risks: string; issues: string; computedAt: string };
  declared: { level: string; reason: string; byName: string | null; at: string } | null;
}

async function health(ck: Ck, projectId: string): Promise<HealthDto> {
  const r = await s.call(ck, "GET", `/api/projects/${projectId}/health`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

async function sweep(orgId: string, today?: string) {
  await runDailySweep(sweepDb, { orgIds: [orgId], ...(today ? { today } : {}) });
}

/** Simples: Gestor Responsável, Colaborador membro, Colaborador de fora, Leitor membro e PMO. */
async function simpleScenario() {
  const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "viewer"]);
  const [pmoU, mgrU, colabU, outsiderU, viewerU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr = await s.login(mgrU);
  const created = await s.call(mgr, "POST", "/api/projects", { code: `S-${org.tag}`, name: "Mudança do escritório", type: "simple" });
  expect(created.statusCode, created.body).toBe(201);
  const projectId: string = created.json().id;
  for (const [u, role] of [[colabU, "member"], [viewerU, "member"]] as const) {
    const r = await s.call(mgr, "POST", `/api/projects/${projectId}/members`, { personId: u.personId, role });
    expect(r.statusCode, r.body).toBe(201);
  }
  return {
    ...org, projectId, mgr, mgrU, colabU, outsiderU, viewerU, pmoU,
    pmo: await s.login(pmoU),
    colab: await s.login(colabU),
    outsider: await s.login(outsiderU),
    viewer: await s.login(viewerU),
  };
}

// ------------------------------------------------------------ §8.1 por tipo

describe("§8.1 saúde calculada no servidor", () => {
  test("§8.1 Tradicional: prazo e custo vêm do EVM da baseline vigente; geral é a pior", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    // Sem status medido (antes do início) prazo e custo não se aplicam; riscos e issues verdes.
    let h = await health(sc.member, sc.projectId);
    expect(h.computed).toMatchObject({ cost: "n_a", sprint: "n_a", risks: "green", issues: "green" });

    // Sexta 16/04/2027: PV = 5.000 (A e B inteiras), nada feito → SPI 0 → prazo vermelho.
    await sweep(sc.orgId, "2027-04-16");
    h = await health(sc.member, sc.projectId);
    expect(h.computed).toMatchObject({ schedule: "red", cost: "n_a", overall: "red" });

    // Tudo feito hoje (antes do previsto) com 30 h (R$ 3.000) apontadas: SPI 1 e CPI 5.000/3.000.
    const today = await trd.orgToday(sc.orgId);
    expect((await trd.progress(sc.member, sc, sc.a, { percent: 50, actualStart: today })).statusCode).toBe(200);
    const te = await s.call(sc.member, "POST", "/api/time-entries", { projectId: sc.projectId, taskId: sc.a, workDate: today, hours: 30 });
    expect(te.statusCode, te.body).toBe(201);
    for (const t of [sc.a, sc.b]) {
      const r = await trd.progress(sc.mgr, sc, t, { percent: 100, actualStart: today, actualFinish: today });
      expect(r.statusCode, r.body).toBe(200);
    }
    await sweep(sc.orgId, "2027-04-16");
    h = await health(sc.member, sc.projectId);
    expect(h.computed).toMatchObject({ schedule: "green", cost: "green", overall: "green" });

    // Despesa de R$ 3.000: AC 6.000, CPI 0,83 → custo vermelho.
    const ex = await s.call(sc.mgr, "POST", `${base}/expenses`, { spentOn: today, amount: 3000, category: "opex", description: "Consultoria" });
    expect(ex.statusCode, ex.body).toBe(201);
    await sweep(sc.orgId, "2027-04-16");
    h = await health(sc.member, sc.projectId);
    expect(h.computed).toMatchObject({ schedule: "green", cost: "red", overall: "red" });
  });

  test("§8.1 riscos: crítico com plano em dia âmbar, com ação vencida vermelho; fechar volta a verde", async () => {
    const sc = await simpleScenario();
    const base = `/api/projects/${sc.projectId}`;
    const tomorrow = await trd.orgToday(sc.orgId, 1);
    const yesterday = await trd.orgToday(sc.orgId, -1);
    const critical = { probability: 4, impact: 4, ownerPersonId: sc.mgrU.personId, responsePlan: "Contratar fornecedor reserva" };
    // Risco não crítico não conta.
    await s.call(sc.mgr, "POST", `${base}/risks`, { title: "Chuva", probability: 2, impact: 2 });
    expect((await health(sc.mgr, sc.projectId)).computed.risks).toBe("green");

    const r1 = await s.call(sc.mgr, "POST", `${base}/risks`, { title: "Atraso do fornecedor", ...critical, dueDate: tomorrow });
    expect(r1.statusCode, r1.body).toBe(201);
    expect((await health(sc.mgr, sc.projectId)).computed.risks).toBe("amber");
    // Dois críticos com plano em dia continuam âmbar (plano aprovado da 9a).
    const r2 = await s.call(sc.mgr, "POST", `${base}/risks`, { title: "Greve", ...critical, dueDate: tomorrow });
    expect((await health(sc.mgr, sc.projectId)).computed.risks).toBe("amber");

    await s.call(sc.mgr, "PATCH", `${base}/risks/${r2.json().id}`, { dueDate: yesterday });
    expect((await health(sc.mgr, sc.projectId)).computed).toMatchObject({ risks: "red", overall: "red" });

    for (const r of [r1, r2]) await s.call(sc.mgr, "PATCH", `${base}/risks/${r.json().id}`, { status: "closed" });
    expect((await health(sc.mgr, sc.projectId)).computed.risks).toBe("green");
  });

  test("§8.1 issues: crítica no prazo âmbar, vencida vermelho; só a prioridade crítica conta", async () => {
    const sc = await simpleScenario();
    const base = `/api/projects/${sc.projectId}`;
    const tomorrow = await trd.orgToday(sc.orgId, 1);
    await s.call(sc.colab, "POST", `${base}/issues`, { title: "Sala sem ar", priority: "high" });
    expect((await health(sc.mgr, sc.projectId)).computed.issues).toBe("green");

    const i = await s.call(sc.colab, "POST", `${base}/issues`, {
      title: "Servidor sem energia", priority: "critical", ownerPersonId: sc.mgrU.personId, dueDate: tomorrow,
    });
    expect(i.statusCode, i.body).toBe(201);
    expect((await health(sc.mgr, sc.projectId)).computed.issues).toBe("amber");

    // A varredura de depois de amanhã vê a issue vencida.
    await sweep(sc.orgId, await trd.orgToday(sc.orgId, 2));
    expect((await health(sc.mgr, sc.projectId)).computed.issues).toBe("red");

    await s.call(sc.mgr, "PATCH", `${base}/issues/${i.json().id}`, { status: "resolved", resolution: "Gerador ligado" });
    expect((await health(sc.mgr, sc.projectId)).computed.issues).toBe("green");
  });

  test("§8.1 Simples: prazo simples (SIM-04) entra junto com riscos e issues; custo e sprint não se aplicam", async () => {
    const sc = await simpleScenario();
    let h = await health(sc.viewer, sc.projectId);
    expect(h.computed).toMatchObject({ schedule: "n_a", cost: "n_a", sprint: "n_a", risks: "green", issues: "green", overall: "green" });
    const y = await trd.orgToday(sc.orgId, -1);
    await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/tasks`, { name: "Vencida", plannedStart: y, plannedFinish: y });
    h = await health(sc.viewer, sc.projectId);
    expect(h.computed).toMatchObject({ schedule: "red", overall: "red" });
    // A lista de projetos traz as mesmas dimensões.
    const list = await s.call(sc.pmo, "GET", "/api/projects");
    const p = (list.json() as { id: string; health: Record<string, string> }[]).find((x) => x.id === sc.projectId)!;
    expect(p.health).toMatchObject({ overall: "red", schedule: "red", risks: "green", issues: "green" });
  });

  test("§8.1 Scrum: sprint pelo burndown × ideal; sem sprint em andamento não se aplica", async () => {
    const sc = await scr.scrumScenario({ sprintLengthDays: 14 });
    await scr.publishDod(sc);
    const items = [await scr.refinedItem(sc, "Abrir chamado", 5), await scr.refinedItem(sc, "Consultar chamado", 5)];
    expect((await health(sc.dev, sc.projectId)).computed).toMatchObject({ sprint: "n_a", schedule: "n_a", cost: "n_a" });

    // Sprint que começou ontem e vai 14 dias: ideal hoje = 10 × 12/13 = 9,23; restante 10 → 7,7% acima → âmbar.
    const sp = await scr.plannedSprint(sc, items, { endOffset: 12 });
    await scr.startSprint(sc, sp.id);
    expect((await health(sc.dev, sc.projectId)).computed.sprint).toBe("amber");

    // Um item Feito: restante 5 ≤ ideal → verde.
    await scr.finishItem(sc, items[0]!);
    expect((await health(sc.dev, sc.projectId)).computed).toMatchObject({ sprint: "green", overall: "green" });
  });

  test("§8.1 Scrum: sprint perto do fim com tudo aberto fica vermelha", async () => {
    const sc = await scr.scrumScenario({ sprintLengthDays: 14 });
    await scr.publishDod(sc);
    const items = [await scr.refinedItem(sc, "Abrir chamado", 5)];
    const sp = await scr.plannedSprint(sc, items, { endOffset: 0 });
    await scr.startSprint(sc, sp.id);
    expect((await health(sc.dev, sc.projectId)).computed.sprint).toBe("red");
  });

  test("§8.1 Scrum: impedimento crítico aberto há mais de 2 dias deixa a sprint vermelha", async () => {
    const sc = await scr.scrumScenario({ sprintLengthDays: 30 });
    await scr.publishDod(sc);
    const items = [await scr.refinedItem(sc, "Abrir chamado", 5), await scr.refinedItem(sc, "Consultar chamado", 5)];
    // Sprint de 30 dias começando hoje.
    const sp = await scr.req(sc.dev, "POST", `${sc.base}/sprints`, undefined, 201);
    await scr.req(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, {
      goal: "Cliente abre chamado", plan: "Formulário e API",
      startDate: await scr.orgToday(sc.orgId), endDate: await scr.orgToday(sc.orgId, 29),
    });
    for (const id of items) await scr.req(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: id }, 201);
    await scr.startSprint(sc, sp.id);
    expect((await health(sc.dev, sc.projectId)).computed.sprint).toBe("green");

    const imp = await scr.req(sc.dev, "POST", `${sc.base}/impediments`, {
      title: "Sem acesso ao ambiente", priority: "critical", sprintId: sp.id,
      ownerPersonId: sc.smU.personId, dueDate: await scr.orgToday(sc.orgId, 20),
    }, 201);
    expect((await health(sc.dev, sc.projectId)).computed.sprint).toBe("green"); // aberto hoje

    // Daqui a 3 dias: ideal = 10 × 26/29 = 8,97, restante 10 → 10,3% → âmbar sem impedimento; com ele, vermelho.
    const in3 = await scr.orgToday(sc.orgId, 3);
    await sweep(sc.orgId, in3);
    expect((await health(sc.dev, sc.projectId)).computed.sprint).toBe("red");
    await scr.req(sc.sm, "PATCH", `${sc.base}/impediments/${imp.id}`, { status: "resolved", resolution: "Acesso liberado" });
    await sweep(sc.orgId, in3);
    expect((await health(sc.dev, sc.projectId)).computed.sprint).toBe("amber");
  });

  test("§8.1 projeto encerrado: a saúde fica congelada no último cálculo", async () => {
    const sc = await simpleScenario();
    const tomorrow = await trd.orgToday(sc.orgId, 1);
    await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/tasks`, { name: "Vence amanhã", plannedStart: tomorrow, plannedFinish: tomorrow });
    expect((await health(sc.mgr, sc.projectId)).computed.schedule).toBe("green");
    await s.ownerQuery(sc.orgId, "update project set status = 'closed' where id = $1", [sc.projectId]);
    await sweep(sc.orgId, await trd.orgToday(sc.orgId, 5));
    expect((await health(sc.mgr, sc.projectId)).computed).toMatchObject({ schedule: "green", overall: "green" });
  });

  test("§8.1 saúde não aceita valor digitado: campo enviado é ignorado", async () => {
    const sc = await simpleScenario();
    await s.call(sc.pmo, "PATCH", `/api/projects/${sc.projectId}`, { health: "red", overall: "red" });
    expect((await health(sc.mgr, sc.projectId)).computed.overall).toBe("green");
  });
});

// ------------------------------------------------------------ §8 declarada

describe("§8 saúde declarada com justificativa", () => {
  test("§8 Gerente declara com justificativa; a calculada continua ao lado; auditado", async () => {
    const sc = await trd.executionScenario();
    await sweep(sc.orgId, "2027-04-16"); // prazo vermelho calculado
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/health/declared`, { level: "amber", reason: REASON });
    expect(r.statusCode, r.body).toBe(200);
    const h = await health(sc.viewer, sc.projectId);
    expect(h.computed.overall).toBe("red");
    expect(h.declared).toMatchObject({ level: "amber", reason: REASON });
    expect(h.declared!.byName).toBeTruthy();
    // Um recálculo não apaga a declaração.
    await sweep(sc.orgId, "2027-04-16");
    expect((await health(sc.viewer, sc.projectId)).declared).toMatchObject({ level: "amber" });

    const a = await s.ownerQuery(sc.orgId, "select after from audit_log where entity_type = 'project_health' and entity_id = $1", [sc.projectId]);
    expect(a.rows.some((x) => (x.after as { declared?: string }).declared === "amber")).toBe(true);

    // Retirar exige justificativa (decisão do Igor, 09/12/2026): sem ela, recusa e nada muda.
    const url = `/api/projects/${sc.projectId}/health/declared`;
    for (const body of [undefined, { reason: "curto" }]) {
      const r = await s.call(sc.mgr, "DELETE", url, body);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().missing.join(" ")).toMatch(/15 caracteres/);
    }
    expect((await health(sc.viewer, sc.projectId)).declared).toMatchObject({ level: "amber" });

    // Com justificativa, volta a mostrar só a calculada e o motivo vai para a auditoria.
    const WITHDRAW = "Atraso recuperado na semana passada";
    expect((await s.call(sc.mgr, "DELETE", url, { reason: WITHDRAW })).statusCode).toBe(200);
    expect((await health(sc.viewer, sc.projectId)).declared).toBeNull();
    const w = await s.ownerQuery(
      sc.orgId, "select reason from audit_log where entity_type = 'project_health' and entity_id = $1 and after->>'declared' is null", [sc.projectId],
    );
    expect(w.rows.map((x) => x.reason)).toContain(WITHDRAW);
  });

  test("§8 retirar a declaração: só quem declara, com justificativa", async () => {
    const sc = await simpleScenario();
    const url = `/api/projects/${sc.projectId}/health/declared`;
    expect((await s.call(sc.mgr, "POST", url, { level: "red", reason: REASON })).statusCode).toBe(200);
    const body = { reason: "Situação normalizada com o fornecedor" };
    expect((await s.call(sc.colab, "DELETE", url, body)).statusCode).toBe(403);
    expect((await health(sc.mgr, sc.projectId)).declared).toMatchObject({ level: "red" });
    expect((await s.call(sc.pmo, "DELETE", url, body)).statusCode).toBe(200);
  });

  test("§8 justificativa com menos de 15 caracteres é recusada e nada é gravado", async () => {
    const sc = await simpleScenario();
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/health/declared`, { level: "green", reason: "tá ok" });
    expect(r.statusCode).toBe(422);
    expect(r.json().missing.join(" ")).toMatch(/15 caracteres/);
    expect((await health(sc.mgr, sc.projectId)).declared).toBeNull();
  });

  test("§8 quem declara: Gerente, Responsável, PO e PMO; membros, SM e Leitor recebem 403", async () => {
    const t = await trd.executionScenario();
    const body = { level: "green", reason: REASON };
    const url = (id: string) => `/api/projects/${id}/health/declared`;
    for (const ck of [t.member, t.viewer, t.sponsor]) expect((await s.call(ck, "POST", url(t.projectId), body)).statusCode).toBe(403);
    expect((await s.call(t.pmo, "POST", url(t.projectId), body)).statusCode).toBe(200);

    const sm = await simpleScenario();
    expect((await s.call(sm.colab, "POST", url(sm.projectId), body)).statusCode).toBe(403);
    expect((await s.call(sm.outsider, "POST", url(sm.projectId), body)).statusCode).toBe(403);
    expect((await s.call(sm.mgr, "POST", url(sm.projectId), body)).statusCode).toBe(200);

    const sc = await scr.scrumScenario();
    for (const ck of [sc.sm, sc.dev, sc.mgr]) expect((await s.call(ck, "POST", url(sc.projectId), body)).statusCode).toBe(403);
    expect((await s.call(sc.po, "POST", url(sc.projectId), body)).statusCode).toBe(200);
  });
});

// ------------------------------------------------------------ §8.2 alertas

describe("§8.2 alertas", () => {
  async function overdueAlert() {
    const sc = await simpleScenario();
    const y = await trd.orgToday(sc.orgId, -1);
    const t = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/tasks`, {
      name: "Contratar mudança", plannedStart: y, plannedFinish: y, responsiblePersonId: sc.colabU.personId,
    });
    expect(t.statusCode, t.body).toBe(201);
    const list = await s.call(sc.colab, "GET", "/api/alerts");
    const alert = (list.json() as { id: string; entityId: string }[]).find((a) => a.entityId === t.json().task.id)!;
    expect(alert).toBeTruthy();
    return { ...sc, taskId: t.json().task.id as string, alertId: alert.id };
  }

  test("§8.2 alerta traz título, severidade, origem, dono, data e atalho", async () => {
    const sc = await overdueAlert();
    const a = (await s.call(sc.mgr, "GET", "/api/alerts")).json().find((x: { id: string }) => x.id === sc.alertId);
    expect(a).toMatchObject({
      ruleCode: "SIM-03", severity: "warning", ownerPersonId: sc.colabU.personId, projectId: sc.projectId,
      acknowledgedAt: null, resolvedAt: null,
    });
    expect(a.title).toBeTruthy();
    expect(a.ownerName).toBeTruthy();
    expect(a.projectCode).toBe(`S-${sc.tag}`);
    expect(a.openedAt).toBeTruthy();
  });

  test("§8.2 reconhecer não fecha: o alerta continua até a condição sumir", async () => {
    const sc = await overdueAlert();
    const ack = await s.call(sc.colab, "POST", `/api/alerts/${sc.alertId}/acknowledge`);
    expect(ack.statusCode, ack.body).toBe(200);
    let a = (await s.call(sc.colab, "GET", "/api/alerts?open=true")).json().find((x: { id: string }) => x.id === sc.alertId);
    expect(a.acknowledgedAt).toBeTruthy();
    expect(a.acknowledgedByName).toBeTruthy();
    expect(a.resolvedAt).toBeNull();
    // Reconhecer de novo não muda quem reconheceu: o primeiro vale.
    const again = await s.call(sc.mgr, "POST", `/api/alerts/${sc.alertId}/acknowledge`);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ acknowledgedAt: a.acknowledgedAt, acknowledgedByName: a.acknowledgedByName });

    // Concluir a tarefa resolve.
    const st = await s.call(sc.mgr, "GET", "/api/simple-statuses");
    const done = (st.json() as { id: string; category: string }[]).find((x) => x.category === "completed")!.id;
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/tasks/${sc.taskId}`, { simpleStatusId: done });
    a = (await s.call(sc.colab, "GET", "/api/alerts")).json().find((x: { id: string }) => x.id === sc.alertId);
    expect(a.resolvedAt).toBeTruthy();
    expect((await s.call(sc.colab, "GET", "/api/alerts?open=true")).json().some((x: { id: string }) => x.id === sc.alertId)).toBe(false);
  });

  test("§8.2 reconhecem o dono, o Responsável/Gerente do projeto e o PMO; os demais recebem 403", async () => {
    const sc = await overdueAlert();
    for (const ck of [sc.viewer, sc.outsider]) {
      const r = await s.call(ck, "POST", `/api/alerts/${sc.alertId}/acknowledge`);
      expect(r.statusCode, r.body).toBe(403);
    }
    const { rows } = await s.ownerQuery(sc.orgId, "select acknowledged_at from alert where id = $1", [sc.alertId]);
    expect(rows[0]!.acknowledged_at).toBeNull();
    expect((await s.call(sc.pmo, "POST", `/api/alerts/${sc.alertId}/acknowledge`)).statusCode).toBe(200);
  });

  test("§8.2 alerta resolvido não é mais reconhecido", async () => {
    const sc = await overdueAlert();
    await s.ownerQuery(sc.orgId, "update alert set resolved_at = now() where id = $1", [sc.alertId]);
    const r = await s.call(sc.colab, "POST", `/api/alerts/${sc.alertId}/acknowledge`);
    expect(r.statusCode).toBe(422);
  });
});

// ------------------------------------------------------------ §8.4 e COR-05

describe("§8.4 Índice de Aderência", () => {
  async function adherence(ck: Ck, projectId: string) {
    const r = await s.call(ck, "GET", `/api/projects/${projectId}/adherence`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as { score: number; scoreDate: string; breakdown: Record<string, { count: number; points: number }> } | null;
  }

  test("COR-05 Índice de Aderência do projeto cai após uma correção", async () => {
    const sc = await simpleScenario();
    await sweep(sc.orgId);
    expect((await adherence(sc.mgr, sc.projectId))!.score).toBe(100);
    const c = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "project", entityId: sc.projectId, changes: { name: "Mudança da sede" }, reason: "Nome digitado errado na criação",
    });
    expect(c.statusCode, c.body).toBe(200);
    await sweep(sc.orgId);
    const a = (await adherence(sc.viewer, sc.projectId))!;
    expect(a.score).toBe(95);
    expect(a.breakdown.correction).toMatchObject({ count: 1, points: 5 });
  });

  test("§8.4 alerta sem reconhecer há mais de 5 dias desconta; reconhecido a tempo não", async () => {
    const sc = await simpleScenario();
    const y = await trd.orgToday(sc.orgId, -1);
    for (const name of ["A", "B"]) {
      await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/tasks`, { name, plannedStart: y, plannedFinish: y });
    }
    const alerts = (await s.call(sc.mgr, "GET", "/api/alerts?open=true")).json().filter((a: { projectId: string }) => a.projectId === sc.projectId);
    expect(alerts).toHaveLength(2);
    await s.call(sc.mgr, "POST", `/api/alerts/${alerts[0].id}/acknowledge`);
    await sweep(sc.orgId, await trd.orgToday(sc.orgId, 5));
    expect((await adherence(sc.mgr, sc.projectId))!.breakdown.ignoredAlert!.count).toBe(0);
    await sweep(sc.orgId, await trd.orgToday(sc.orgId, 6));
    const a = (await adherence(sc.mgr, sc.projectId))!;
    expect(a.breakdown.ignoredAlert).toMatchObject({ count: 1, points: 3 });
  });

  test("§8.4 tarefa parada (TRD-17) desconta 2", async () => {
    const sc = await trd.executionScenario();
    const today = await trd.orgToday(sc.orgId);
    await trd.progress(sc.member, sc, sc.a, { percent: 10, actualStart: today });
    await s.ownerQuery(sc.orgId, "update task set last_progress_on = $2::date - 30 where id = $1", [sc.a, today]);
    await sweep(sc.orgId);
    const a = (await adherence(sc.mgr, sc.projectId))!;
    expect(a.breakdown.staleTask).toMatchObject({ count: 1, points: 2 });
    expect(a.score).toBe(98);
  });

  test("§8.4 timebox estourado (SCR-20) desconta 3", async () => {
    const sc = await scr.scrumScenario();
    await scr.publishDod(sc);
    const sp = await scr.plannedSprint(sc, [await scr.refinedItem(sc, "Abrir chamado")]);
    await scr.startSprint(sc, sp.id, 9 * 60); // Planning de 9 h numa sprint de 14 dias
    await sweep(sc.orgId);
    const a = (await adherence(sc.po, sc.projectId))!;
    expect(a.breakdown.timeboxOverrun).toMatchObject({ count: 1, points: 3 });
  });

  test("§8.4 tentativa bloqueada repetida na mesma regra: a 3ª em diante desconta 2 cada", async () => {
    const sc = await trd.planningScenario();
    const codes: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
      expect(r.statusCode).toBe(422);
      codes.push(r.json().code);
    }
    expect(new Set(codes).size).toBe(1);
    const { rows } = await s.ownerQuery(sc.orgId, "select rule_code from blocked_attempt where project_id = $1", [sc.projectId]);
    expect(rows).toHaveLength(4);
    expect(rows[0]!.rule_code).toBe(codes[0]);
    await sweep(sc.orgId);
    const a = (await adherence(sc.mgr, sc.projectId))!;
    expect(a.breakdown.repeatedBlock).toMatchObject({ count: 2, points: 4 });
    expect(a.score).toBe(96);
  });

  test("§8.4 tentativas de usuários diferentes não somam: conta por usuário e regra", async () => {
    const sc = await trd.planningScenario();
    for (const ck of [sc.mgr, sc.mgr, sc.pmo, sc.pmo]) {
      expect((await s.call(ck, "POST", `/api/projects/${sc.projectId}/phase/advance`)).statusCode).toBe(422);
    }
    await sweep(sc.orgId);
    const a = (await adherence(sc.mgr, sc.projectId))!;
    expect(a.breakdown.repeatedBlock).toMatchObject({ count: 0, points: 0 });
    expect(a.score).toBe(100);
  });

  test("§8.4 erro de validação, 403 e 404 não contam como tentativa bloqueada", async () => {
    const sc = await trd.planningScenario();
    await s.call(sc.viewer, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/risks`, { title: "" });
    const { rows } = await s.ownerQuery(sc.orgId, "select rule_code from blocked_attempt where project_id = $1", [sc.projectId]);
    expect(rows).toHaveLength(0);
  });

  test("§8.4 pesos: só o PMO ajusta; o índice usa os pesos novos", async () => {
    const sc = await simpleScenario();
    const body = { correction: 10 };
    expect((await s.call(sc.mgr, "POST", "/api/policy/adherence-weights", body)).statusCode).toBe(403);
    const r = await s.call(sc.pmo, "POST", "/api/policy/adherence-weights", body);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ correction: 10, ignoredAlert: 3, staleTask: 2, timeboxOverrun: 3, repeatedBlock: 2 });
    expect((await s.call(sc.pmo, "POST", "/api/policy/adherence-weights", { correction: -1 })).statusCode).toBe(422);
    await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "project", entityId: sc.projectId, changes: { name: "Mudança da sede" }, reason: "Nome digitado errado na criação",
    });
    await sweep(sc.orgId);
    expect((await adherence(sc.mgr, sc.projectId))!.score).toBe(90);
  });

  test("§8.4 uma linha por dia; dia passado é imutável; janela de 30 dias", async () => {
    const sc = await simpleScenario();
    await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "project", entityId: sc.projectId, changes: { name: "Mudança da sede" }, reason: "Nome digitado errado na criação",
    });
    await sweep(sc.orgId);
    await sweep(sc.orgId);
    const day31 = await trd.orgToday(sc.orgId, 30);
    await sweep(sc.orgId, day31);
    const { rows } = await s.ownerQuery<{ d: string; score: string }>(
      sc.orgId, "select score_date::text as d, score::text from adherence_score where project_id = $1 order by score_date", [sc.projectId],
    );
    expect(rows).toHaveLength(2);
    expect(Number(rows[0]!.score)).toBe(95);
    expect(Number(rows[1]!.score)).toBe(100); // a correção saiu da janela
    expect((await adherence(sc.mgr, sc.projectId))!.scoreDate).toBe(day31);
    await expect(
      s.ownerQuery(sc.orgId, "update adherence_score set score = 100 where project_id = $1 and score_date = $2", [sc.projectId, rows[0]!.d]),
    ).rejects.toThrow();
  });
});
