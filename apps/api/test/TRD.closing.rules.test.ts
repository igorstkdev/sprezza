// Regras do Tradicional II — fatia 5b (docs/spec/04-projeto-tradicional.md §4.1 e §4.6):
// TRD-10, 13, 14 e 15. Decisões do Igor de 05/12 e 07/12/2026 em docs/progresso.md.
import { describe, expect, test } from "vitest";
import { setupSuite } from "./helpers.js";
import { trdFixtures, type TrdScenario } from "./trd-fixtures.js";

const s = await setupSuite();
const { orgToday, planningScenario, post, buildPlan, governance, progress } = trdFixtures(s);

type Sc = TrdScenario & { deliverable2: string; pkg2: string; c: string };

/**
 * Execução com duas entregas: "Sistema em produção" (pacote Configuração, tarefas
 * A → B; "A" do RACI = patrocinador) e "Treinamento" (pacote Turmas, tarefa C;
 * "A" do RACI = membro da equipe).
 */
async function closingScenario(): Promise<Sc> {
  const sc = await planningScenario();
  const plan = await buildPlan(sc);
  const base = `/api/projects/${sc.projectId}`;
  const deliverable2 = (await post(sc.mgr, `${base}/wbs`, { kind: "deliverable", parentId: plan.phase, name: "Treinamento" })).id as string;
  const pkg2 = (await post(sc.mgr, `${base}/wbs`, {
    kind: "work_package", parentId: deliverable2, name: "Turmas",
    responsiblePersonId: sc.memberU.personId, acceptanceCriteria: "Lista de presença assinada",
  })).id as string;
  const c = (await post(sc.mgr, `${base}/schedule/tasks`, {
    wbsNodeId: pkg2, name: "Dar as turmas", durationDays: 2, plannedHours: 16, plannedCost: 1600,
    responsiblePersonId: sc.memberU.personId,
  })).taskId as string;
  await post(sc.mgr, `${base}/raci`, { wbsNodeId: deliverable2, personId: sc.memberU.personId, letter: "a" }, 200);
  await governance(sc, plan.deliverable);
  await post(sc.sponsor, `${base}/baseline/approve`, undefined, 200);
  expect((await post(sc.mgr, `${base}/phase/advance`, undefined, 200)).phase).toBe("execution");
  return { ...sc, ...plan, deliverable2, pkg2, c };
}

async function finish(sc: Sc, taskId: string) {
  const today = await orgToday(sc.orgId);
  const r = await progress(sc.mgr, sc, taskId, { actualStart: today, percent: 100, actualFinish: today });
  expect(r.statusCode, r.body).toBe(200);
}

function accept(ck: string, sc: Sc, nodeId: string) {
  return s.call(ck, "POST", `/api/projects/${sc.projectId}/wbs/${nodeId}/accept`);
}

async function wbsNode(sc: Sc, id: string) {
  const r = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/wbs`);
  expect(r.statusCode).toBe(200);
  return r.json().find((n: { id: string }) => n.id === id);
}

/** CR submetida e aprovada pelo patrocinador (sem limite na política). */
async function approvedCr(sc: Sc, operations: unknown[]) {
  const base = `/api/projects/${sc.projectId}`;
  const cr = await post(sc.mgr, `${base}/change-requests`, {
    title: "Mudança", description: "Mudança de escopo", justification: "Decisão do comitê", operations,
  });
  await post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
  await post(sc.sponsor, `${base}/change-requests/${cr.id}/approve`, { note: "Aprovada no comitê" }, 200);
  return cr.id as string;
}

/** Cancela a entrega 2 por CR, conclui A e B, o patrocinador aceita a entrega 1 e o Gerente avança (G3). */
async function toClosing(sc: Sc) {
  await approvedCr(sc, [{ op: "cancel_deliverable", wbsNodeId: sc.deliverable2 }]);
  await finish(sc, sc.a);
  await finish(sc, sc.b);
  expect((await accept(sc.sponsor, sc, sc.deliverable)).statusCode).toBe(200);
  const r = await post(sc.mgr, `/api/projects/${sc.projectId}/phase/advance`, undefined, 200);
  expect(r.phase).toBe("closing");
}

// ------------------------------------------------------------------ TRD-10

describe("TRD-10 Pacote só é concluído com tarefas concluídas e aceite da entrega", () => {
  test("TRD-10 aceitar entrega com tarefa aberta é recusado e lista as tarefas", async () => {
    const sc = await closingScenario();
    let r = await accept(sc.sponsor, sc, sc.deliverable);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-10");
    let missing: string[] = r.json().missing;
    expect(missing).toHaveLength(2);
    expect(missing[0]).toMatch(/Configurar.*Não iniciada/);
    expect(missing[1]).toMatch(/Homologar.*Não iniciada/);
    await finish(sc, sc.a);
    r = await accept(sc.sponsor, sc, sc.deliverable);
    missing = r.json().missing;
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/Homologar/);
    const n = await wbsNode(sc, sc.pkg);
    expect(n.packageCompleted).toBe(false);
  });

  test("TRD-10 só quem tem o A no RACI registra o aceite, e o pacote fica concluído", async () => {
    const sc = await closingScenario();
    await finish(sc, sc.a);
    await finish(sc, sc.b);
    // Todas as tarefas concluídas, mas sem aceite: o pacote ainda não está concluído.
    expect((await wbsNode(sc, sc.pkg)).packageCompleted).toBe(false);
    for (const ck of [sc.mgr, sc.pmo, sc.member, sc.viewer]) {
      const r = await accept(ck, sc, sc.deliverable);
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe("TRD-10");
    }
    const ok = await accept(sc.sponsor, sc, sc.deliverable);
    expect(ok.statusCode, ok.body).toBe(200);
    const d = await wbsNode(sc, sc.deliverable);
    expect(d).toMatchObject({ deliverableStatus: "accepted", acceptedByName: expect.any(String) });
    expect(d.acceptedAt).toBeTruthy();
    expect((await wbsNode(sc, sc.pkg)).packageCompleted).toBe(true);
    // O outro pacote, sem aceite da entrega dele, continua aberto.
    expect((await wbsNode(sc, sc.pkg2)).packageCompleted).toBe(false);
    // Aceite é final: registrar de novo é recusado.
    expect((await accept(sc.sponsor, sc, sc.deliverable)).statusCode).toBe(422);
    const audit = await s.ownerQuery(
      sc.orgId,
      "select count(*)::int as n from audit_log where entity_id = $1 and action = 'method_action'",
      [sc.deliverable],
    );
    expect(audit.rows[0]!.n).toBe(1);
    // Nem o dono do banco desfaz o aceite.
    await expect(
      s.ownerQuery(sc.orgId, "update wbs_node set accepted_at = null, accepted_by = null where id = $1", [sc.deliverable]),
    ).rejects.toThrow(/final/);
  });

  test("TRD-10 aceite só vale para entrega e na Execução", async () => {
    const sc = await closingScenario();
    await finish(sc, sc.a);
    await finish(sc, sc.b);
    expect((await accept(sc.sponsor, sc, sc.pkg)).statusCode).toBe(422);
    // No Planejamento não há aceite.
    const p = await planningScenario();
    const plan = await buildPlan(p);
    await governance(p, plan.deliverable);
    const r = await s.call(p.sponsor, "POST", `/api/projects/${p.projectId}/wbs/${plan.deliverable}/accept`);
    expect(r.statusCode).toBe(422);
  });

  test("TRD-10 entrega aceita não muda por CR", async () => {
    const sc = await closingScenario();
    await finish(sc, sc.a);
    await finish(sc, sc.b);
    expect((await accept(sc.sponsor, sc, sc.deliverable)).statusCode).toBe(200);
    const base = `/api/projects/${sc.projectId}`;
    for (const operations of [
      [{ op: "create_task", wbsNodeId: sc.pkg, name: "Ajuste", durationDays: 1, plannedCost: 100, plannedHours: 1 }],
      [{ op: "create_wbs_node", kind: "work_package", parentId: sc.deliverable, name: "Extra" }],
      [{ op: "update_wbs_node", wbsNodeId: sc.pkg, name: "Configuração geral" }],
      [{ op: "cancel_deliverable", wbsNodeId: sc.deliverable }],
    ]) {
      const r = await s.call(sc.mgr, "POST", `${base}/change-requests`, {
        title: "Mudança", description: "x", justification: "x", operations,
      });
      expect(r.statusCode, JSON.stringify(operations)).toBe(422);
      expect(r.json().missing.join(" ")).toMatch(/Sistema em produção/);
    }
  });
});

// ------------------------------------------------------------------ TRD-14

describe("TRD-14 Encerramento só abre com entregas aceitas ou canceladas por CR", () => {
  test("TRD-14 avançar com entrega pendente é recusado e lista as entregas", async () => {
    const sc = await closingScenario();
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-14");
    expect(r.json().missing).toEqual([
      "Entrega 1.1 Sistema em produção: aceite ou cancelamento por change request",
      "Entrega 1.2 Treinamento: aceite ou cancelamento por change request",
    ]);
    // Com uma aceita, a outra continua listada.
    await finish(sc, sc.a);
    await finish(sc, sc.b);
    expect((await accept(sc.sponsor, sc, sc.deliverable)).statusCode).toBe(200);
    const r2 = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(r2.json().missing).toEqual(["Entrega 1.2 Treinamento: aceite ou cancelamento por change request"]);
  });

  test("TRD-14 entrega cancelada por CR cancela as tarefas, sai da baseline nova e libera o G3", async () => {
    const sc = await closingScenario();
    const crId = await approvedCr(sc, [{ op: "cancel_deliverable", wbsNodeId: sc.deliverable2 }]);
    const d2 = await wbsNode(sc, sc.deliverable2);
    expect(d2).toMatchObject({ deliverableStatus: "cancelled", cancelledByCrCode: "CR-001" });
    const t = await s.ownerQuery(sc.orgId, "select status::text from task where id = $1", [sc.c]);
    expect(t.rows[0]!.status).toBe("cancelled");
    const w = await s.ownerQuery(sc.orgId, "select cancelled_by_cr_id::text as cr from wbs_node where id = $1", [sc.deliverable2]);
    expect(w.rows[0]!.cr).toBe(crId);
    const v2 = await s.ownerQuery(
      sc.orgId,
      `select bi.task_id::text as t, bi.wbs_node_id::text as n from baseline_item bi join baseline b on b.id = bi.baseline_id
        where b.project_id = $1 and b.version = 2`,
      [sc.projectId],
    );
    const ids = v2.rows.flatMap((x) => [x.t, x.n]);
    expect(ids).not.toContain(sc.c);
    expect(ids).not.toContain(sc.pkg2);
    expect(ids).not.toContain(sc.deliverable2);
    expect(ids).toContain(sc.a);
    // Entrega cancelada não recebe aceite nem muda por outra CR.
    expect((await accept(sc.member, sc, sc.deliverable2)).statusCode).toBe(422);
    const again = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/change-requests`, {
      title: "x", description: "x", justification: "x",
      operations: [{ op: "create_task", wbsNodeId: sc.pkg2, name: "Nova turma", durationDays: 1, plannedCost: 100, plannedHours: 1 }],
    });
    expect(again.statusCode).toBe(422);
    expect(again.json().missing).toEqual(["Entrega 1.2 Treinamento não cancelada"]);
    await finish(sc, sc.a);
    await finish(sc, sc.b);
    expect((await accept(sc.sponsor, sc, sc.deliverable)).statusCode).toBe(200);
    // Só Gerente e PMO avançam a fase.
    expect((await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/phase/advance`)).statusCode).toBe(403);
    const ok = await post(sc.mgr, `/api/projects/${sc.projectId}/phase/advance`, undefined, 200);
    expect(ok.phase).toBe("closing");
  });

  test("TRD-14 change request submetida e não decidida bloqueia o G3", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}`;
    await approvedCr(sc, [{ op: "cancel_deliverable", wbsNodeId: sc.deliverable2 }]);
    const pending = await post(sc.mgr, `${base}/change-requests`, {
      title: "Ajustar custo", description: "x", justification: "x",
      operations: [{ op: "update_task", taskId: sc.b, plannedCost: 2500 }],
    });
    await post(sc.mgr, `${base}/change-requests/${pending.id}/submit`, undefined, 200);
    await finish(sc, sc.a);
    await finish(sc, sc.b);
    expect((await accept(sc.sponsor, sc, sc.deliverable)).statusCode).toBe(200);
    const r = await s.call(sc.mgr, "POST", `${base}/phase/advance`);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-14", missing: ["Change request CR-002 Ajustar custo: aprovar ou rejeitar"] });
    await post(sc.mgr, `${base}/change-requests/${pending.id}/reject`, { note: "Tarefa já concluída" }, 200);
    expect((await post(sc.mgr, `${base}/phase/advance`, undefined, 200)).phase).toBe("closing");
  });

  test("TRD-14 cancelar entrega por CR só vale para entrega", async () => {
    const sc = await closingScenario();
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/change-requests`, {
      title: "x", description: "x", justification: "x", operations: [{ op: "cancel_deliverable", wbsNodeId: sc.pkg }],
    });
    expect(r.statusCode).toBe(422);
  });

  test("TRD-14 no Encerramento avanço, horas, despesas e CR são recusados", async () => {
    const sc = await closingScenario();
    await toClosing(sc);
    const base = `/api/projects/${sc.projectId}`;
    const today = await orgToday(sc.orgId);
    expect((await progress(sc.mgr, sc, sc.a, { percent: 100 })).statusCode).toBe(422);
    const h = await s.call(sc.member, "POST", "/api/time-entries", { projectId: sc.projectId, taskId: sc.a, workDate: today, hours: 1 });
    expect(h.statusCode).toBe(422);
    const e = await s.call(sc.mgr, "POST", `${base}/expenses`, { spentOn: today, amount: 10, category: "opex", description: "x" });
    expect(e.statusCode).toBe(422);
    const cr = await s.call(sc.mgr, "POST", `${base}/change-requests`, { title: "x", description: "x", justification: "x", operations: [] });
    expect(cr.statusCode).toBe(422);
    // Governança continua.
    await post(sc.member, `${base}/issues`, { title: "Pendência de documentação" });
    await post(sc.member, `${base}/lessons`, { situation: "s", impact: "i", recommendation: "r" });
  });
});

// ------------------------------------------------------------------ TRD-13

describe("TRD-13 Issue crítica precisa de responsável e prazo", () => {
  test("TRD-13 salvar issue crítica sem prazo é recusado", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}/issues`;
    let r = await s.call(sc.member, "POST", base, { title: "Fornecedor atrasou", priority: "critical", ownerPersonId: sc.memberU.personId });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-13", missing: ["Prazo"] });
    r = await s.call(sc.member, "POST", base, { title: "Fornecedor atrasou", priority: "critical" });
    expect(r.json()).toMatchObject({ code: "TRD-13", missing: ["Responsável", "Prazo"] });
    const n = await s.ownerQuery(sc.orgId, "select count(*)::int as n from issue where project_id = $1", [sc.projectId]);
    expect(n.rows[0]!.n).toBe(0);
  });

  test("TRD-13 a regra vale também na edição; issue não crítica dispensa prazo", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}/issues`;
    const i = await post(sc.member, base, { title: "Ambiente instável", priority: "high" });
    expect(i.code).toBe("ISS-001");
    let r = await s.call(sc.member, "PATCH", `${base}/${i.id}`, { priority: "critical" });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-13", missing: ["Responsável", "Prazo"] });
    const due = await orgToday(sc.orgId, 5);
    r = await s.call(sc.member, "PATCH", `${base}/${i.id}`, { priority: "critical", ownerPersonId: sc.memberU.personId, dueDate: due });
    expect(r.statusCode, r.body).toBe(200);
    r = await s.call(sc.member, "PATCH", `${base}/${i.id}`, { dueDate: null });
    expect(r.json()).toMatchObject({ code: "TRD-13", missing: ["Prazo"] });
    const list = await s.call(sc.viewer, "GET", base);
    expect(list.statusCode).toBe(200);
    expect(list.json()[0]).toMatchObject({ code: "ISS-001", priority: "critical", dueDate: due });
  });

  test("TRD-13 Leitor não registra issue e quem não vê o projeto não lê", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}`;
    expect((await s.call(sc.viewer, "POST", `${base}/issues`, { title: "x" })).statusCode).toBe(403);
    expect((await s.call(sc.outsider, "POST", `${base}/issues`, { title: "x" })).statusCode).toBe(403);
    expect((await s.call(sc.viewer, "POST", `${base}/lessons`, { situation: "s", impact: "i", recommendation: "r" })).statusCode).toBe(403);
    for (const path of ["issues", "lessons", "closure-term"]) {
      expect((await s.call(sc.outsider, "GET", `${base}/${path}`)).statusCode, path).toBe(403);
    }
  });

  test("TRD-13 issue transferida exige o destino", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}/issues`;
    const i = await post(sc.member, base, { title: "Suporte pós-implantação" });
    const r = await s.call(sc.member, "PATCH", `${base}/${i.id}`, { status: "transferred" });
    expect(r.statusCode).toBe(422);
    expect(r.json().missing).toEqual(["Para onde foi transferida"]);
    const ok = await s.call(sc.member, "PATCH", `${base}/${i.id}`, { status: "transferred", transferredTo: "Equipe de sustentação" });
    expect(ok.statusCode, ok.body).toBe(200);
  });
});

// ------------------------------------------------------------------ TRD-15

describe("TRD-15 Projeto só encerra com lições, riscos/issues encerrados e termo aprovado", () => {
  test("TRD-15 encerrar sem lição registrada é recusado e lista o que falta", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}`;
    await post(sc.mgr, `${base}/risks`, { title: "Atraso do fornecedor", probability: 2, impact: 2 });
    await post(sc.member, `${base}/issues`, { title: "Ambiente instável" });
    await toClosing(sc);
    const r = await s.call(sc.mgr, "POST", `${base}/phase/advance`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-15");
    expect(r.json().missing).toEqual([
      "Ao menos uma lição aprendida",
      "Risco R-001 Atraso do fornecedor: fechado ou transferido",
      "Issue ISS-001 Ambiente instável: fechada ou transferida",
      "Termo de encerramento aprovado pelo patrocinador",
    ]);
  });

  test("TRD-15 termo: Gerente e PMO redigem, só o patrocinador aprova, aprovado fica somente leitura", async () => {
    const sc = await closingScenario();
    const url = `/api/projects/${sc.projectId}/closure-term`;
    // Na Execução o termo ainda não abre.
    expect((await s.call(sc.mgr, "PATCH", url, { summary: "x" })).statusCode).toBe(422);
    await toClosing(sc);
    expect((await s.call(sc.member, "PATCH", url, { summary: "x" })).statusCode).toBe(403);
    expect((await s.call(sc.mgr, "PATCH", url, { summary: "ERP implantado na matriz" })).statusCode).toBe(200);
    let r = await s.call(sc.sponsor, "POST", `${url}/approve`);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-15", missing: ["Resultados × objetivos"] });
    expect((await s.call(sc.pmo, "PATCH", url, { resultsVsObjectives: "Objetivo atingido no prazo" })).statusCode).toBe(200);
    for (const ck of [sc.mgr, sc.pmo, sc.member]) {
      r = await s.call(ck, "POST", `${url}/approve`);
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe("TRD-15");
    }
    r = await s.call(sc.sponsor, "POST", `${url}/approve`);
    expect(r.statusCode, r.body).toBe(200);
    const got = await s.call(sc.viewer, "GET", url);
    expect(got.json().term).toMatchObject({ summary: "ERP implantado na matriz", approvedByName: expect.any(String) });
    expect((await s.call(sc.mgr, "PATCH", url, { summary: "outro" })).statusCode).toBe(422);
    expect((await s.call(sc.sponsor, "POST", `${url}/approve`)).statusCode).toBe(422);
  });

  test("TRD-15 com lição, riscos e issues fechados ou transferidos e termo aprovado o projeto encerra", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}`;
    const risk = await post(sc.mgr, `${base}/risks`, { title: "Atraso do fornecedor", probability: 2, impact: 2 });
    const risk2 = await post(sc.mgr, `${base}/risks`, { title: "Sustentação", probability: 1, impact: 2 });
    const iss = await post(sc.member, `${base}/issues`, { title: "Ambiente instável" });
    await toClosing(sc);
    // Lição arquivada não conta.
    const l = await post(sc.member, `${base}/lessons`, { situation: "Fornecedor atrasou", impact: "1 semana", recommendation: "Multa contratual" });
    expect(l.code).toBe("LIC-001");
    expect((await s.call(sc.member, "DELETE", `${base}/lessons/${l.id}`)).statusCode).toBe(200);
    await post(sc.member, `${base}/lessons`, { situation: "Treinamento cancelado", impact: "Usuários sem curso", recommendation: "Prever no contrato", tags: ["erp"] });
    // Risco transferido exige destino.
    expect((await s.call(sc.mgr, "PATCH", `${base}/risks/${risk2.id}`, { status: "transferred" })).statusCode).toBe(422);
    expect((await s.call(sc.mgr, "PATCH", `${base}/risks/${risk2.id}`, { status: "transferred", transferredTo: "Operação de TI" })).statusCode).toBe(200);
    expect((await s.call(sc.mgr, "PATCH", `${base}/risks/${risk.id}`, { status: "closed" })).statusCode).toBe(200);
    expect((await s.call(sc.member, "PATCH", `${base}/issues/${iss.id}`, { status: "closed", resolution: "Servidor trocado" })).statusCode).toBe(200);
    let r = await s.call(sc.mgr, "POST", `${base}/phase/advance`);
    expect(r.json().missing).toEqual(["Termo de encerramento aprovado pelo patrocinador"]);
    // O checklist do G4 vem do servidor.
    const term = await s.call(sc.mgr, "GET", `${base}/closure-term`);
    expect(term.json().missing).toEqual(["Termo de encerramento aprovado pelo patrocinador"]);
    await s.call(sc.mgr, "PATCH", `${base}/closure-term`, { summary: "ERP implantado", resultsVsObjectives: "Atingidos" });
    await post(sc.sponsor, `${base}/closure-term/approve`, undefined, 200);
    expect((await s.call(sc.sponsor, "POST", `${base}/phase/advance`)).statusCode).toBe(403);
    r = await s.call(sc.mgr, "POST", `${base}/phase/advance`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().phase).toBe("closed");
    const p = await s.ownerQuery(sc.orgId, "select status::text, phase::text from project where id = $1", [sc.projectId]);
    expect(p.rows[0]).toEqual({ status: "closed", phase: "closed" });
    // Encerrado não avança mais e a governança fica somente leitura (decisão do Igor, 07/12/2026).
    expect((await s.call(sc.mgr, "POST", `${base}/phase/advance`)).statusCode).toBe(422);
    const lessons = (await s.call(sc.mgr, "GET", `${base}/lessons`)).json() as { id: string }[];
    for (const [method, url, body] of [
      ["POST", `${base}/issues`, { title: "x" }],
      ["PATCH", `${base}/issues/${iss.id}`, { title: "y" }],
      ["POST", `${base}/lessons`, { situation: "s", impact: "i", recommendation: "r" }],
      ["PATCH", `${base}/lessons/${lessons[0]!.id}`, { situation: "outra" }],
      ["DELETE", `${base}/lessons/${lessons[0]!.id}`, undefined],
      ["POST", `${base}/risks`, { title: "x", probability: 1, impact: 1 }],
      ["PATCH", `${base}/risks/${risk.id}`, { title: "y" }],
      ["POST", `${base}/risks/review`, undefined],
      ["POST", `${base}/raci`, { wbsNodeId: sc.deliverable, personId: sc.memberU.personId, letter: "i" }],
    ] as const) {
      const w = await s.call(sc.mgr, method, url, body);
      expect(w.statusCode, `${method} ${url}`).toBe(422);
      expect(w.json().message).toMatch(/somente leitura/);
    }
    // Leitura continua.
    expect((await s.call(sc.viewer, "GET", `${base}/issues`)).statusCode).toBe(200);
  });

  test("TRD-15 issue resolvida ainda bloqueia; o G4 resolve os alertas do projeto e o termo aprovado é imutável no banco", async () => {
    const sc = await closingScenario();
    const base = `/api/projects/${sc.projectId}`;
    const iss = await post(sc.member, `${base}/issues`, { title: "Ambiente instável" });
    await toClosing(sc);
    await post(sc.member, `${base}/lessons`, { situation: "s", impact: "i", recommendation: "r" });
    expect((await s.call(sc.member, "PATCH", `${base}/issues/${iss.id}`, { status: "resolved" })).statusCode).toBe(200);
    await s.call(sc.mgr, "PATCH", `${base}/closure-term`, { summary: "ERP implantado", resultsVsObjectives: "Atingidos" });
    await post(sc.sponsor, `${base}/closure-term/approve`, undefined, 200);
    await expect(
      s.ownerQuery(sc.orgId, "update closure_term set summary = 'outro' where project_id = $1", [sc.projectId]),
    ).rejects.toThrow(/aprovado/);
    let r = await s.call(sc.mgr, "POST", `${base}/phase/advance`);
    expect(r.json()).toMatchObject({ code: "TRD-15", missing: ["Issue ISS-001 Ambiente instável: fechada ou transferida"] });
    await s.ownerQuery(
      sc.orgId,
      `insert into alert (org_id, project_id, rule_code, severity, title, entity_type, entity_id, owner_person_id)
       values ($1, $2, 'TRD-17', 'warning', 'Tarefa parada', 'task', $3, $4)`,
      [sc.orgId, sc.projectId, sc.a, sc.memberU.personId],
    );
    expect((await s.call(sc.member, "PATCH", `${base}/issues/${iss.id}`, { status: "closed" })).statusCode).toBe(200);
    r = await s.call(sc.mgr, "POST", `${base}/phase/advance`);
    expect(r.statusCode, r.body).toBe(200);
    const open = await s.ownerQuery(sc.orgId, "select count(*)::int as n from alert where project_id = $1 and resolved_at is null", [sc.projectId]);
    expect(open.rows[0]!.n).toBe(0);
  });
});
