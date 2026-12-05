// Regras do Tradicional II — fatia 5a (docs/spec/04-projeto-tradicional.md §4.4–4.6):
// TRD-02, 03, 04, 05, 06, 09, 11, 12, 16, 17, 18 e COR-04.
// Decisões do Igor de 05/12/2026 em docs/progresso.md.
import { afterAll, describe, expect, inject, test } from "vitest";
import { createDb } from "../src/db/client.js";
import { createRateCard } from "../src/db/seed.js";
import { runDailySweep } from "../src/services/sweep-service.js";
import { setupSuite } from "./helpers.js";

const s = await setupSuite();
const { db: sweepDb, pool: sweepPool } = createDb(inject("dbAppUrl"));
afterAll(() => sweepPool.end());

type Ck = string;
const START = "2027-04-12"; // segunda-feira
const REASON = "Valor digitado errado no lançamento";

const FULL_CHARTER = {
  objective: "Implantar o novo ERP na matriz",
  justification: "O sistema atual perde suporte em 2028",
  macroScope: "Módulos financeiro e compras",
  outOfScope: "Módulo de RH",
  assumptions: "Fornecedor já contratado",
  constraints: "Orçamento fechado no ano fiscal",
  keyMilestones: [{ name: "Go-live", date: "2027-05-04" }],
  estimatedBudget: 250000,
  keyStakeholders: "Diretoria financeira, TI, compras",
  successCriteria: "Fechamento contábil do mês no novo sistema",
};

/** "Hoje" no fuso da organização, como o servidor calcula. */
async function orgToday(orgId: string, offsetDays = 0): Promise<string> {
  const { rows } = await s.ownerQuery<{ d: string }>(
    orgId,
    "select ((now() at time zone o.timezone)::date + $1::int)::text as d from organization o where o.id = $2",
    [offsetDays, orgId],
  );
  return rows[0]!.d;
}

/**
 * Projeto Tradicional no Planejamento: PMO, Gestor (Gerente), patrocinador,
 * membro da equipe, alguém de fora e um Leitor membro.
 */
async function planningScenario(opts: { crThreshold?: number | null } = {}) {
  const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "contributor", "viewer"]);
  const [pmoU, mgrU, sponsorU, memberU, outsiderU, viewerU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  if (opts.crThreshold !== undefined) {
    await s.ownerQuery(org.orgId, "insert into org_policy (org_id, cr_sponsor_threshold) values ($1, $2) on conflict (org_id) do update set cr_sponsor_threshold = excluded.cr_sponsor_threshold", [
      org.orgId, opts.crThreshold,
    ]);
  }
  for (const u of org.list) {
    await createRateCard(s.owner, org.orgId, { personId: u.personId, hourlyRate: 100, validFrom: "2020-01-01" });
  }
  const mgr = await s.login(mgrU);
  const created = await s.call(mgr, "POST", "/api/projects", {
    code: `T-${org.tag}`, name: "Implantação do ERP", type: "traditional", startDate: START, sponsorPersonId: sponsorU.personId,
  });
  expect(created.statusCode, created.body).toBe(201);
  const projectId: string = created.json().id;
  for (const [u, role] of [[memberU, "team_member"], [viewerU, "team_member"]] as const) {
    const m = await s.call(mgr, "POST", `/api/projects/${projectId}/members`, { personId: u.personId, role });
    expect(m.statusCode, m.body).toBe(201);
  }
  const sponsor = await s.login(sponsorU);
  expect((await s.call(mgr, "PATCH", `/api/projects/${projectId}/charter`, FULL_CHARTER)).statusCode).toBe(200);
  expect((await s.call(sponsor, "POST", `/api/projects/${projectId}/charter/approve`)).statusCode).toBe(200);
  expect((await s.call(mgr, "POST", `/api/projects/${projectId}/phase/advance`)).statusCode).toBe(200);
  return {
    ...org, projectId, pmoU, mgrU, sponsorU, memberU, outsiderU, viewerU, mgr, sponsor,
    pmo: await s.login(pmoU),
    member: await s.login(memberU),
    outsider: await s.login(outsiderU),
    viewer: await s.login(viewerU),
  };
}
type Sc = Awaited<ReturnType<typeof planningScenario>>;

async function post(ck: Ck, url: string, body?: unknown, expected = 201) {
  const r = await s.call(ck, "POST", url, body);
  expect(r.statusCode, `${url}: ${r.body}`).toBe(expected);
  return r.json();
}

/**
 * EAP completa: Fase → Entrega → Pacote (com responsável e critério de aceite)
 * e duas tarefas A (3 dias, R$ 3.000, 30 h) → B (2 dias, R$ 2.000, 20 h).
 */
async function buildPlan(sc: Sc, opts: { complete?: boolean } = {}) {
  const complete = opts.complete ?? true;
  const base = `/api/projects/${sc.projectId}`;
  const phase = (await post(sc.mgr, `${base}/wbs`, { kind: "phase", name: "Implantação" })).id as string;
  const deliverable = (await post(sc.mgr, `${base}/wbs`, { kind: "deliverable", parentId: phase, name: "Sistema em produção" })).id as string;
  const pkg = (await post(sc.mgr, `${base}/wbs`, {
    kind: "work_package", parentId: deliverable, name: "Configuração",
    ...(complete ? { responsiblePersonId: sc.memberU.personId, acceptanceCriteria: "Homologado pelo usuário" } : {}),
  })).id as string;
  const a = (await post(sc.mgr, `${base}/schedule/tasks`, {
    wbsNodeId: pkg, name: "Configurar", durationDays: 3, plannedHours: 30, plannedCost: 3000,
    responsiblePersonId: sc.memberU.personId,
  })).taskId as string;
  const b = (await post(sc.mgr, `${base}/schedule/tasks`, {
    wbsNodeId: pkg, name: "Homologar", durationDays: 2, plannedHours: 20, plannedCost: 2000,
  })).taskId as string;
  await post(sc.mgr, `${base}/schedule/dependencies`, { predecessorId: a, successorId: b, type: "fs", lagDays: 0 });
  return { phase, deliverable, pkg, a, b };
}

/** RACI com um "A" na entrega e riscos revisados. */
async function governance(sc: Sc, deliverable: string) {
  const base = `/api/projects/${sc.projectId}`;
  await post(sc.mgr, `${base}/raci`, { wbsNodeId: deliverable, personId: sc.sponsorU.personId, letter: "a" }, 200);
  await post(sc.mgr, `${base}/raci`, { wbsNodeId: deliverable, personId: sc.memberU.personId, letter: "r" }, 200);
  await post(sc.mgr, `${base}/risks/review`, undefined, 200);
}

/** Planejamento completo → patrocinador aprova a baseline → Gerente avança para a Execução. */
async function executionScenario(opts: { crThreshold?: number | null } = {}) {
  const sc = await planningScenario(opts);
  const plan = await buildPlan(sc);
  await governance(sc, plan.deliverable);
  await post(sc.sponsor, `/api/projects/${sc.projectId}/baseline/approve`, undefined, 200);
  const adv = await post(sc.mgr, `/api/projects/${sc.projectId}/phase/advance`, undefined, 200);
  expect(adv.phase).toBe("execution");
  return { ...sc, ...plan };
}

function progress(ck: Ck, sc: { projectId: string }, taskId: string, body: Record<string, unknown>) {
  return s.call(ck, "POST", `/api/projects/${sc.projectId}/schedule/tasks/${taskId}/progress`, body);
}

// ------------------------------------------------------------------ TRD-02

describe("TRD-02 Baseline só aprova com todo pacote completo", () => {
  test("TRD-02 aprovar com pacote incompleto é recusado e lista os pacotes", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc, { complete: false });
    // Segundo pacote sem nenhuma tarefa (sem datas, custo e horas).
    await post(sc.mgr, `/api/projects/${sc.projectId}/wbs`, { kind: "work_package", parentId: plan.deliverable, name: "Treinamento" });
    await governance(sc, plan.deliverable);
    const r = await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/baseline/approve`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-02");
    const missing: string[] = r.json().missing;
    expect(missing).toHaveLength(2);
    expect(missing[0]).toMatch(/^Pacote 1\.1\.1 Configuração: .*responsável.*critério de aceite/);
    expect(missing[1]).toMatch(/^Pacote 1\.1\.2 Treinamento: .*datas.*custo.*horas/);
    const b = await s.ownerQuery(sc.orgId, "select count(*)::int as n from baseline where project_id = $1", [sc.projectId]);
    expect(b.rows[0]!.n).toBe(0);
  });

  test("TRD-02 com pacotes completos o patrocinador aprova a v1 com itens e curva S", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await governance(sc, plan.deliverable);
    // Só o patrocinador aprova a baseline.
    for (const ck of [sc.mgr, sc.pmo, sc.member]) {
      const r = await s.call(ck, "POST", `/api/projects/${sc.projectId}/baseline/approve`);
      expect(r.statusCode).toBe(403);
    }
    const ok = await post(sc.sponsor, `/api/projects/${sc.projectId}/baseline/approve`, undefined, 200);
    expect(ok.version).toBe(1);
    const items = await s.ownerQuery(
      sc.orgId,
      `select bi.task_id, bi.wbs_node_id, bi.planned_cost::float8 as cost, bi.planned_start::text as ps, bi.planned_finish::text as pf
         from baseline_item bi join baseline b on b.id = bi.baseline_id where b.project_id = $1`,
      [sc.projectId],
    );
    const a = items.rows.find((x) => x.task_id === plan.a)!;
    expect(a).toMatchObject({ cost: 3000, ps: "2027-04-12", pf: "2027-04-14" });
    expect(items.rows.find((x) => x.wbs_node_id === plan.pkg)).toMatchObject({ cost: 5000 });
    const pv = await s.ownerQuery(
      sc.orgId,
      `select period_start::text as w, pv_cumulative::float8 as pv from baseline_pv bp join baseline b on b.id = bp.baseline_id
        where b.project_id = $1 order by period_start`,
      [sc.projectId],
    );
    // A (12–14/04) e B (15–16/04) cabem na semana de 12/04: 5.000.
    expect(pv.rows).toEqual([{ w: "2027-04-12", pv: 5000 }]);
    // Aprovar de novo é recusado.
    expect((await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/baseline/approve`)).statusCode).toBe(422);
  });
});

// ------------------------------------------------------------------ TRD-03

describe("TRD-03 Baseline exige riscos revisados e exatamente um A por entrega", () => {
  test("TRD-03 entrega sem A bloqueia a aprovação e é listada", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await post(sc.mgr, `/api/projects/${sc.projectId}/raci`, { wbsNodeId: plan.deliverable, personId: sc.memberU.personId, letter: "r" }, 200);
    await post(sc.mgr, `/api/projects/${sc.projectId}/risks/review`, undefined, 200);
    const r = await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/baseline/approve`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-03");
    expect(r.json().missing).toEqual(["Entrega 1.1 Sistema em produção: exatamente um \"A\" no RACI"]);
  });

  test("TRD-03 segundo A na mesma entrega é recusado", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    const url = `/api/projects/${sc.projectId}/raci`;
    await post(sc.mgr, url, { wbsNodeId: plan.deliverable, personId: sc.sponsorU.personId, letter: "a" }, 200);
    const r = await s.call(sc.mgr, "POST", url, { wbsNodeId: plan.deliverable, personId: sc.memberU.personId, letter: "a" });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-03");
    // RACI só em entrega e só com pessoa cadastrada.
    expect((await s.call(sc.mgr, "POST", url, { wbsNodeId: plan.pkg, personId: sc.memberU.personId, letter: "r" })).statusCode).toBe(422);
    expect((await s.call(sc.mgr, "POST", url, { wbsNodeId: plan.deliverable, personId: "Fulano", letter: "r" })).statusCode).toBe(422);
  });

  test("TRD-03 sem revisão de riscos, ou com risco alterado depois dela, bloqueia", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await post(sc.mgr, `/api/projects/${sc.projectId}/raci`, { wbsNodeId: plan.deliverable, personId: sc.sponsorU.personId, letter: "a" }, 200);
    let r = await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/baseline/approve`);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-03", missing: ["Riscos revisados pelo Gerente"] });
    // Só o Gerente (ou o PMO) revisa.
    expect((await s.call(sc.member, "POST", `/api/projects/${sc.projectId}/risks/review`)).statusCode).toBe(403);
    await post(sc.mgr, `/api/projects/${sc.projectId}/risks/review`, undefined, 200);
    await post(sc.member, `/api/projects/${sc.projectId}/risks`, { title: "Atraso do fornecedor", probability: 2, impact: 3 });
    r = await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/baseline/approve`);
    expect(r.json()).toMatchObject({ code: "TRD-03", missing: ["Riscos revisados pelo Gerente"] });
    const rev = await post(sc.mgr, `/api/projects/${sc.projectId}/risks/review`, undefined, 200);
    expect(rev.reviewedAt).toBeTruthy();
    const audit = await s.ownerQuery(
      sc.orgId,
      "select count(*)::int as n from audit_log where org_id = $1 and entity_type = 'risk_review' and action = 'method_action'",
      [sc.orgId],
    );
    expect(audit.rows[0]!.n).toBe(2);
    expect((await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/baseline/approve`)).statusCode).toBe(200);
  });
});

// ------------------------------------------------------------------ TRD-04

describe("TRD-04 Execução só abre com baseline aprovada", () => {
  test("TRD-04 apontar avanço em tarefa antes do G2 é recusado", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    const today = await orgToday(sc.orgId);
    const r = await progress(sc.mgr, sc, plan.a, { actualStart: today, percent: 10 });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-04");
    // Avançar para a Execução sem baseline também é recusado.
    const adv = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(adv.json()).toMatchObject({ code: "TRD-04" });
  });

  test("TRD-04 com baseline aprovada o Gerente avança; a mudança é auditada", async () => {
    const sc = await executionScenario();
    const audit = await s.ownerQuery(
      sc.orgId,
      "select after->>'phase' as phase from audit_log where entity_type = 'project' and entity_id = $1 and action = 'state_change' order by id",
      [sc.projectId],
    );
    expect(audit.rows.map((x) => x.phase)).toEqual(["planning", "execution"]);
  });
});

// ------------------------------------------------------------------ TRD-05

describe("TRD-05 Após o G2, escopo, datas e custo planejados só mudam por CR aprovada", () => {
  test("TRD-05 editar duração, custo, EAP ou dependência direto é recusado", async () => {
    const sc = await executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const attempts = [
      s.call(sc.mgr, "PATCH", `${base}/schedule/tasks/${sc.a}`, { durationDays: 5 }),
      s.call(sc.pmo, "PATCH", `${base}/schedule/tasks/${sc.a}`, { plannedCost: 9000 }),
      s.call(sc.mgr, "POST", `${base}/schedule/tasks`, { wbsNodeId: sc.pkg, name: "Nova", durationDays: 1 }),
      s.call(sc.mgr, "POST", `${base}/wbs`, { kind: "phase", name: "Outra fase" }),
      s.call(sc.mgr, "DELETE", `${base}/schedule/tasks/${sc.b}`),
      s.call(sc.mgr, "PATCH", `${base}/wbs/${sc.pkg}`, { acceptanceCriteria: "Outro" }),
    ];
    for (const r of await Promise.all(attempts)) {
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().code).toBe("TRD-05");
    }
    const t = await s.ownerQuery(sc.orgId, "select duration_days::int as d, planned_cost::float8 as c from task where id = $1", [sc.a]);
    expect(t.rows[0]).toEqual({ d: 3, c: 3000 });
  });

  test("TRD-05 CR aprovada aplica as operações, gera a baseline v2 e preserva a v1", async () => {
    const sc = await executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const cr = await post(sc.member, `${base}/change-requests`, {
      title: "Ampliar a configuração",
      description: "Incluir o módulo fiscal",
      justification: "Exigência legal nova",
      alternatives: "Adiar o módulo fiscal para 2028",
      operations: [
        { op: "update_task", taskId: sc.a, durationDays: 5, plannedCost: 5000 },
        { op: "create_task", wbsNodeId: sc.pkg, name: "Configurar fiscal", durationDays: 2, plannedCost: 1000, plannedHours: 10 },
        { op: "add_dependency", predecessorId: "new:1", successorId: sc.b, type: "fs", lagDays: 0 },
      ],
    });
    expect(cr.code).toBe("CR-001");
    expect(cr.status).toBe("draft");
    // Impacto calculado: A cresce 2 dias e "fiscal" entra antes de B (A 5 dias, fiscal depende de nada → B depois de A e fiscal).
    expect(cr.impactCost).toBe("3000.00");
    expect(cr.impactDays).toBe(2);
    // Nada mudou ainda.
    let t = await s.ownerQuery(sc.orgId, "select duration_days::int as d from task where id = $1", [sc.a]);
    expect(t.rows[0]!.d).toBe(3);
    await post(sc.member, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    // Sem limite na política, quem aprova é o patrocinador (TRD-06).
    const ok = await post(sc.sponsor, `${base}/change-requests/${cr.id}/approve`, { note: "Aprovada na reunião de 10/05" }, 200);
    expect(ok.status).toBe("approved");
    expect(ok.baselineVersion).toBe(2);
    t = await s.ownerQuery(sc.orgId, "select duration_days::int as d, planned_finish::text as pf from task where id = $1", [sc.a]);
    expect(t.rows[0]).toEqual({ d: 5, pf: "2027-04-16" });
    const versions = await s.ownerQuery(
      sc.orgId,
      `select b.version, b.change_request_id, sum(bi.planned_cost) filter (where bi.task_id is not null)::float8 as bac
         from baseline b join baseline_item bi on bi.baseline_id = b.id where b.project_id = $1 group by b.id order by b.version`,
      [sc.projectId],
    );
    expect(versions.rows).toEqual([
      { version: 1, change_request_id: null, bac: 5000 },
      { version: 2, change_request_id: cr.id, bac: 8000 },
    ]);
    // A baseline aprovada não aceita UPDATE nem pelo papel da aplicação.
    const c = await s.appRole.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.org_id', $1, true)", [sc.orgId]);
      await expect(c.query("update baseline_item set planned_cost = 1")).rejects.toThrow();
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  test("TRD-05 CR rejeitada não muda nada e pede nota de decisão", async () => {
    const sc = await executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const cr = await post(sc.mgr, `${base}/change-requests`, {
      title: "Cortar homologação", description: "Remover B", justification: "Prazo",
      operations: [{ op: "cancel_task", taskId: sc.b }],
    });
    expect(cr.impactCost).toBe("-2000.00");
    await post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    const noNote = await s.call(sc.mgr, "POST", `${base}/change-requests/${cr.id}/reject`, {});
    expect(noNote.statusCode).toBe(422);
    const r = await post(sc.mgr, `${base}/change-requests/${cr.id}/reject`, { note: "Homologação é obrigatória" }, 200);
    expect(r.status).toBe("rejected");
    const t = await s.ownerQuery(sc.orgId, "select status::text from task where id = $1", [sc.b]);
    expect(t.rows[0]!.status).toBe("not_started");
    const v = await s.ownerQuery(sc.orgId, "select count(*)::int as n from baseline where project_id = $1", [sc.projectId]);
    expect(v.rows[0]!.n).toBe(1);
    // Decidida, a CR não muda mais.
    expect((await s.call(sc.mgr, "POST", `${base}/change-requests/${cr.id}/approve`, { note: "x" })).statusCode).toBe(422);
    // Leitor não cria CR.
    expect((await s.call(sc.viewer, "POST", `${base}/change-requests`, { title: "x", description: "x", justification: "x", operations: [] })).statusCode).toBe(403);
  });
});

// ------------------------------------------------------------------ TRD-06

describe("TRD-06 CR acima do limite exige o patrocinador", () => {
  async function submitted(sc: Awaited<ReturnType<typeof executionScenario>>, cost: number) {
    const base = `/api/projects/${sc.projectId}`;
    const cr = await post(sc.mgr, `${base}/change-requests`, {
      title: "Ajuste de custo", description: "Revisar custo de A", justification: "Cotação nova",
      operations: [{ op: "update_task", taskId: sc.a, plannedCost: 3000 + cost }],
    });
    await post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    return cr.id as string;
  }

  test("TRD-06 Gerente aprovando CR acima do limite recebe 403; o patrocinador aprova", async () => {
    const sc = await executionScenario({ crThreshold: 10000 });
    const id = await submitted(sc, 15000);
    const base = `/api/projects/${sc.projectId}/change-requests/${id}`;
    const r = await s.call(sc.mgr, "POST", `${base}/approve`, { note: "ok" });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("TRD-06");
    expect((await s.call(sc.pmo, "POST", `${base}/approve`, { note: "ok" })).statusCode).toBe(403);
    const ok = await post(sc.sponsor, `${base}/approve`, { note: "De acordo" }, 200);
    expect(ok.status).toBe("approved");
  });

  test("TRD-06 abaixo do limite o Gerente aprova; o valor absoluto conta", async () => {
    const sc = await executionScenario({ crThreshold: 1000 });
    const small = await submitted(sc, 500);
    expect((await post(sc.mgr, `/api/projects/${sc.projectId}/change-requests/${small}/approve`, { note: "ok" }, 200)).status).toBe("approved");
    // Redução de 3.500 (|−3.500| > 1.000) também vai ao patrocinador.
    const base = `/api/projects/${sc.projectId}`;
    const cr = await post(sc.mgr, `${base}/change-requests`, {
      title: "Reduzir", description: "Reduzir A", justification: "Desconto",
      operations: [{ op: "update_task", taskId: sc.a, plannedCost: 0 }],
    });
    expect(cr.impactCost).toBe("-3500.00");
    await post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    const r = await s.call(sc.mgr, "POST", `${base}/change-requests/${cr.id}/approve`, { note: "ok" });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("TRD-06");
  });

  test("TRD-06 o limite vale sobre o impacto recalculado na aprovação", async () => {
    const sc = await executionScenario({ crThreshold: 5000 });
    const x = await submitted(sc, 500); // A: 3.000 → 3.500 (+500)
    const y = await submitted(sc, 7000); // A: 3.000 → 10.000 (+7.000)
    await post(sc.sponsor, `/api/projects/${sc.projectId}/change-requests/${y}/approve`, { note: "ok" }, 200);
    // Agora X leva A de 10.000 para 3.500: −6.500, acima do limite.
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/change-requests/${x}/approve`, { note: "ok" });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("TRD-06");
  });

  test("TRD-06 sem limite na política toda CR vai ao patrocinador", async () => {
    const sc = await executionScenario();
    const id = await submitted(sc, 1);
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/change-requests/${id}/approve`, { note: "ok" });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("TRD-06");
  });
});

// ------------------------------------------------------------------ TRD-09 / TRD-11

describe("TRD-09 Avanço exige datas reais", () => {
  test("TRD-09 lançar 30% sem início real é recusado", async () => {
    const sc = await executionScenario();
    const r = await progress(sc.mgr, sc, sc.a, { percent: 30 });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-09", missing: ["Início real"] });
  });

  test("TRD-09 100% exige término real, e término real exige 100%", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    let r = await progress(sc.member, sc, sc.a, { actualStart: today, percent: 100 });
    expect(r.json()).toMatchObject({ code: "TRD-09", missing: ["Término real"] });
    r = await progress(sc.member, sc, sc.a, { actualStart: today, percent: 60, actualFinish: today });
    expect(r.json()).toMatchObject({ code: "TRD-09", missing: ["100% concluído"] });
    r = await progress(sc.member, sc, sc.a, { actualStart: await orgToday(sc.orgId, 1), percent: 10 });
    expect(r.statusCode).toBe(422); // data real no futuro
    r = await progress(sc.member, sc, sc.a, { actualStart: today, percent: 30 });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().task).toMatchObject({ status: "in_progress", percentComplete: "30.00", actualStart: today });
    r = await progress(sc.member, sc, sc.a, { percent: 100, actualFinish: today });
    expect(r.json().task).toMatchObject({ status: "completed" });
  });

  test("TRD-09 lançam avanço o Gerente, o PMO e o responsável da tarefa; o resto recebe 403", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    // B não tem responsável: o membro não lança.
    expect((await progress(sc.member, sc, sc.b, { actualStart: today, percent: 5 })).statusCode).toBe(403);
    expect((await progress(sc.outsider, sc, sc.a, { actualStart: today, percent: 5 })).statusCode).toBe(403);
    expect((await progress(sc.viewer, sc, sc.a, { actualStart: today, percent: 5 })).statusCode).toBe(403);
    expect((await progress(sc.pmo, sc, sc.b, { actualStart: today, percent: 5 })).statusCode).toBe(200);
    expect((await progress(sc.mgr, sc, sc.a, { actualStart: today, percent: 5 })).statusCode).toBe(200);
  });
});

describe("TRD-11 Tarefa concluída não reabre", () => {
  test("TRD-11 reabrir tarefa concluída é recusado; retrabalho entra por CR", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    expect((await progress(sc.mgr, sc, sc.a, { actualStart: today, percent: 100, actualFinish: today })).statusCode).toBe(200);
    for (const body of [{ percent: 80 }, { actualFinish: null }, { actualStart: today }]) {
      const r = await progress(sc.mgr, sc, sc.a, body);
      expect(r.statusCode).toBe(422);
      expect(r.json().code).toBe("TRD-11");
    }
    const base = `/api/projects/${sc.projectId}`;
    const cr = await post(sc.mgr, `${base}/change-requests`, {
      title: "Retrabalho da configuração", description: "Corrigir parâmetros", justification: "Falha na homologação",
      operations: [{ op: "create_task", wbsNodeId: sc.pkg, name: "Refazer configuração", durationDays: 1, plannedCost: 500, reworkOfTaskId: sc.a }],
    });
    await post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    await post(sc.sponsor, `${base}/change-requests/${cr.id}/approve`, { note: "ok" }, 200);
    const t = await s.ownerQuery(sc.orgId, "select status::text, rework_of_task_id from task where project_id = $1 and name = 'Refazer configuração'", [sc.projectId]);
    expect(t.rows[0]).toMatchObject({ status: "not_started", rework_of_task_id: sc.a });
    // Retrabalho só de tarefa concluída.
    const bad = await s.call(sc.mgr, "POST", `${base}/change-requests`, {
      title: "x", description: "x", justification: "x",
      operations: [{ op: "create_task", wbsNodeId: sc.pkg, name: "y", durationDays: 1, reworkOfTaskId: sc.b }],
    });
    expect(bad.statusCode).toBe(422);
    // CR não cancela tarefa concluída.
    const cancel = await s.call(sc.mgr, "POST", `${base}/change-requests`, {
      title: "x", description: "x", justification: "x", operations: [{ op: "cancel_task", taskId: sc.a }],
    });
    expect(cancel.statusCode).toBe(422);
    expect(cancel.json().code).toBe("TRD-11");
  });
});

// ------------------------------------------------------------------ TRD-12

describe("TRD-12 Risco crítico precisa de dono e plano", () => {
  test("TRD-12 salvar risco 4×4 sem plano é recusado", async () => {
    const sc = await planningScenario();
    const url = `/api/projects/${sc.projectId}/risks`;
    const r = await s.call(sc.member, "POST", url, { title: "Fornecedor quebra", probability: 4, impact: 4 });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-12");
    expect(r.json().missing.sort()).toEqual(["Dono do risco", "Plano de resposta"].sort());
    // 3×4 = 12 < 15 passa sem plano.
    const low = await post(sc.member, url, { title: "Chuva", probability: 3, impact: 4 });
    expect(low.score).toBe(12);
    // Subir para 4×4 sem plano também é recusado.
    const up = await s.call(sc.member, "PATCH", `${url}/${low.id}`, { probability: 4 });
    expect(up.json().code).toBe("TRD-12");
    const ok = await post(sc.member, url, {
      title: "Fornecedor quebra", probability: 4, impact: 4, ownerPersonId: sc.memberU.personId,
      strategy: "mitigate", responsePlan: "Segundo fornecedor homologado",
    });
    expect(ok.score).toBe(16);
    // Leitor só consulta.
    expect((await s.call(sc.viewer, "POST", url, { title: "x", probability: 1, impact: 1 })).statusCode).toBe(403);
  });

  test("TRD-12 o limite vem da política", async () => {
    const sc = await planningScenario();
    await s.ownerQuery(sc.orgId, "insert into org_policy (org_id, critical_risk_score) values ($1, 12) on conflict (org_id) do update set critical_risk_score = 12", [sc.orgId]);
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/risks`, { title: "Chuva", probability: 3, impact: 4 });
    expect(r.json().code).toBe("TRD-12");
  });
});

// ------------------------------------------------------------------ TRD-16

describe("TRD-16 Snapshot de EVM semanal e imutável", () => {
  test("TRD-16 um snapshot por semana fechada de Execução, sem repetir; semana perdida vem marcada", async () => {
    const sc = await executionScenario();
    // A Execução começou na segunda 12/04/2027 (simulado).
    await s.ownerQuery(sc.orgId, "update project set execution_started_on = '2027-04-12' where id = $1", [sc.projectId]);
    // Segunda 19/04: fecha a semana de 12/04, no dia certo.
    await runDailySweep(sweepDb, { today: "2027-04-19", orgIds: [sc.orgId] });
    await runDailySweep(sweepDb, { today: "2027-04-19", orgIds: [sc.orgId] });
    let snaps = await s.ownerQuery(
      sc.orgId,
      "select week_start::text as w, late, pv::float8 as pv, bac::float8 as bac, baseline_version as v from evm_snapshot where project_id = $1 order by week_start",
      [sc.projectId],
    );
    expect(snaps.rows).toEqual([{ w: "2027-04-12", late: false, pv: 5000, bac: 5000, v: 1 }]);
    // Servidor parado duas semanas: na volta (quarta 05/05) grava 19/04 e 26/04 atrasadas.
    await runDailySweep(sweepDb, { today: "2027-05-05", orgIds: [sc.orgId] });
    snaps = await s.ownerQuery(sc.orgId, "select week_start::text as w, late from evm_snapshot where project_id = $1 order by week_start", [sc.projectId]);
    expect(snaps.rows).toEqual([
      { w: "2027-04-12", late: false },
      { w: "2027-04-19", late: true },
      { w: "2027-04-26", late: true },
    ]);
    const api = await s.call(sc.member, "GET", `/api/projects/${sc.projectId}/evm/snapshots`);
    expect(api.statusCode).toBe(200);
    expect(api.json().snapshots).toHaveLength(3);
  });

  test("TRD-16 snapshot não aceita edição nem exclusão no banco", async () => {
    const sc = await executionScenario();
    await s.ownerQuery(sc.orgId, "update project set execution_started_on = '2027-04-12' where id = $1", [sc.projectId]);
    await runDailySweep(sweepDb, { today: "2027-04-19", orgIds: [sc.orgId] });
    for (const stmt of ["update evm_snapshot set pv = 0", "delete from evm_snapshot"]) {
      const c = await s.appRole.connect();
      try {
        await c.query("begin");
        await c.query("select set_config('app.org_id', $1, true)", [sc.orgId]);
        await expect(c.query(stmt)).rejects.toThrow();
      } finally {
        await c.query("rollback");
        c.release();
      }
    }
    // Nem o dono do banco edita (trigger).
    await expect(s.ownerQuery(sc.orgId, "update evm_snapshot set pv = 0 where project_id = $1", [sc.projectId])).rejects.toThrow();
  });

  test("TRD-16 EVM corrente: EV ponderado, AC = horas + despesas, visível a quem vê o projeto", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    expect((await progress(sc.mgr, sc, sc.a, { actualStart: today, percent: 50 })).statusCode).toBe(200);
    // 2 h × R$ 100 = R$ 200 de horas; R$ 300 de despesa.
    const h = await s.call(sc.member, "POST", "/api/time-entries", { projectId: sc.projectId, taskId: sc.a, workDate: today, hours: 2 });
    expect(h.statusCode, h.body).toBe(201);
    await post(sc.mgr, `/api/projects/${sc.projectId}/expenses`, { spentOn: today, amount: 300, category: "opex", description: "Licença" });
    // Despesa: só Gerente e PMO lançam.
    expect((await s.call(sc.member, "POST", `/api/projects/${sc.projectId}/expenses`, { spentOn: today, amount: 1, category: "opex", description: "x" })).statusCode).toBe(403);
    const r = await s.call(sc.viewer, "GET", `/api/projects/${sc.projectId}/evm`);
    expect(r.statusCode, r.body).toBe(200);
    const e = r.json();
    expect(e.bac).toBe(5000);
    expect(e.ev).toBe(1500); // 50% de 3.000; B 0%
    expect(e.ac).toBe(500);
    expect(e.baselineVersion).toBe(1);
    expect(e.forecastFinish).toBeTruthy();
  });
});

// ------------------------------------------------------------------ TRD-17

describe("TRD-17 Tarefa em andamento parada gera alerta", () => {
  test("TRD-17 tarefa parada há 6 dias úteis com limite 5 gera alerta; avanço resolve", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    expect((await progress(sc.mgr, sc, sc.a, { actualStart: today, percent: 10 })).statusCode).toBe(200);
    // Última atualização numa segunda; 6 dias úteis depois = terça da semana seguinte.
    await s.ownerQuery(sc.orgId, "update task set last_progress_on = '2027-04-12' where id = $1", [sc.a]);
    const open = () =>
      s.ownerQuery(sc.orgId, "select owner_person_id from alert where rule_code = 'TRD-17' and entity_id = $1 and resolved_at is null", [sc.a]);
    await runDailySweep(sweepDb, { today: "2027-04-19", orgIds: [sc.orgId] }); // 5 dias úteis: no limite, sem alerta
    expect((await open()).rows).toHaveLength(0);
    await runDailySweep(sweepDb, { today: "2027-04-20", orgIds: [sc.orgId] }); // 6 dias úteis
    expect((await open()).rows).toEqual([{ owner_person_id: sc.memberU.personId }]);
    await runDailySweep(sweepDb, { today: "2027-04-21", orgIds: [sc.orgId] });
    expect((await open()).rows).toHaveLength(1);
    expect((await progress(sc.member, sc, sc.a, { percent: 20 })).statusCode).toBe(200);
    expect((await open()).rows).toHaveLength(0);
  });

  test("TRD-17 apontar horas conta como atualização", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    await progress(sc.mgr, sc, sc.a, { actualStart: today, percent: 10 });
    await s.ownerQuery(sc.orgId, "update task set last_progress_on = $2 where id = $1", [sc.a, await orgToday(sc.orgId, -30)]);
    await runDailySweep(sweepDb, { orgIds: [sc.orgId] });
    const q = "select count(*)::int as n from alert where rule_code = 'TRD-17' and entity_id = $1 and resolved_at is null";
    expect((await s.ownerQuery(sc.orgId, q, [sc.a])).rows[0]!.n).toBe(1);
    const h = await s.call(sc.member, "POST", "/api/time-entries", { projectId: sc.projectId, taskId: sc.a, workDate: today, hours: 1 });
    expect(h.statusCode, h.body).toBe(201);
    expect((await s.ownerQuery(sc.orgId, q, [sc.a])).rows[0]!.n).toBe(0);
  });
});

// ------------------------------------------------------------------ TRD-18

describe("TRD-18 Horas só em tarefa em andamento e por membro", () => {
  test("TRD-18 apontar em tarefa não iniciada é recusado", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    const body = { projectId: sc.projectId, taskId: sc.a, workDate: today, hours: 1 };
    const r = await s.call(sc.member, "POST", "/api/time-entries", body);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-18" });
    expect((await s.call(sc.outsider, "POST", "/api/time-entries", body)).statusCode).toBe(403);
    await progress(sc.mgr, sc, sc.a, { actualStart: today, percent: 10 });
    const ok = await s.call(sc.member, "POST", "/api/time-entries", body);
    expect(ok.statusCode, ok.body).toBe(201);
    // Mudar o apontamento para uma tarefa não iniciada também é recusado.
    const mv = await s.call(sc.member, "PATCH", `/api/time-entries/${ok.json().id}`, { taskId: sc.b });
    expect(mv.json().code).toBe("TRD-18");
    // Concluída também não aceita horas.
    await progress(sc.mgr, sc, sc.a, { percent: 100, actualFinish: today });
    expect((await s.call(sc.member, "POST", "/api/time-entries", body)).json().code).toBe("TRD-18");
  });
});

describe("USR-05 leitura das telas da fatia 5a", () => {
  test("USR-05 quem não vê o projeto não lê baseline, CR, EVM, riscos, RACI nem despesas", async () => {
    const sc = await executionScenario();
    for (const path of ["baseline", "change-requests", "evm", "evm/snapshots", "risks", "raci", "expenses"]) {
      const r = await s.call(sc.outsider, "GET", `/api/projects/${sc.projectId}/${path}`);
      expect(r.statusCode, path).toBe(403);
    }
  });
});

// ------------------------------------------------------------------ COR-04

describe("COR-04 Item baselinado corrigido exibe a marca", () => {
  test("COR-04 tarefa baselinada corrigida mostra 'corrigido' com o id da auditoria", async () => {
    const sc = await executionScenario();
    const before = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/schedule`);
    expect(before.json().tasks.find((t: { id: string }) => t.id === sc.a)).toMatchObject({ corrected: false, correctionAuditId: null });
    // Planejado não se corrige (TRD-05): só pela CR.
    const planned = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "task", entityId: sc.a, changes: { planned_cost: 1 }, reason: REASON,
    });
    expect(planned.statusCode).toBe(422);
    const ok = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "task", entityId: sc.a, changes: { name: "Configurar o ERP" }, reason: REASON,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const after = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/schedule`);
    const t = after.json().tasks.find((x: { id: string }) => x.id === sc.a);
    expect(t.corrected).toBe(true);
    const audit = await s.ownerQuery(sc.orgId, "select id::text from audit_log where entity_id = $1 and action = 'correction'", [sc.a]);
    expect(t.correctionAuditId).toBe(audit.rows[0]!.id);
    // Tarefa não baselinada (antes do G2) não ganha a marca.
    const sc2 = await planningScenario();
    const p2 = await buildPlan(sc2);
    await s.call(sc2.pmo, "POST", "/api/corrections", { entityType: "task", entityId: p2.a, changes: { name: "Outro nome" }, reason: REASON });
    const s2 = await s.call(sc2.mgr, "GET", `/api/projects/${sc2.projectId}/schedule`);
    expect(s2.json().tasks.find((x: { id: string }) => x.id === p2.a).corrected).toBe(false);
  });
});
