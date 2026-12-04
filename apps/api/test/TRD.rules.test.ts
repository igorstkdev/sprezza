// Regras do Tradicional I (docs/spec/04-projeto-tradicional.md §4.1–4.3):
// TRD-01 (gate G1), TRD-07 (CPM recalculado a cada mudança), TRD-08 (ciclo).
// Decisões do Igor de 04/12/2026 em docs/progresso.md. Gabaritos G1/G2.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { setupSuite } from "./helpers.js";

const s = await setupSuite();
type Ck = string;

const G1 = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../docs/spec/fixtures/g1-cpm.json", import.meta.url)), "utf8"),
) as {
  tasks: { id: string; name: string; duration: number; milestone?: boolean }[];
  dependencies: [string, string, string, number][];
  expected: { projectDuration: number; criticalPath: string[]; tasks: Record<string, number[]> };
};
const G2 = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../docs/spec/fixtures/g2-calendario.json", import.meta.url)), "utf8"),
) as { projectStart: string; holidays: { date: string; name: string }[]; expected: Record<string, [string, string]> };

interface ScheduleTask {
  id: string;
  name: string;
  wbsNodeId: string;
  durationDays: number;
  plannedStart: string;
  plannedFinish: string;
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloat: number;
  isCritical: boolean;
}
interface Schedule {
  projectStart: string;
  projectFinish: string | null;
  projectDuration: number;
  criticalPath: string[];
  tasks: ScheduleTask[];
  dependencies: { id: string; predecessorId: string; successorId: string; type: string; lagDays: number }[];
}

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

/**
 * Org com PMO, Gestor (Gerente), Colaborador patrocinador, Colaborador membro
 * da equipe e Colaborador de fora. Projeto Tradicional criado pelo Gestor.
 */
async function scenario() {
  const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "contributor", "admin"]);
  const [pmoU, mgrU, sponsorU, memberU, outsiderU, adminU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr = await s.login(mgrU);
  const created = await s.call(mgr, "POST", "/api/projects", {
    code: `T-${org.tag}`, name: "Implantação do ERP", type: "traditional",
    startDate: G2.projectStart, sponsorPersonId: sponsorU.personId,
  });
  expect(created.statusCode, created.body).toBe(201);
  const projectId: string = created.json().id;
  const m = await s.call(mgr, "POST", `/api/projects/${projectId}/members`, { personId: memberU.personId, role: "team_member" });
  expect(m.statusCode, m.body).toBe(201);
  return {
    ...org, projectId, mgrU, sponsorU, memberU, outsiderU, pmoU, adminU, mgr,
    pmo: await s.login(pmoU),
    sponsor: await s.login(sponsorU),
    member: await s.login(memberU),
    outsider: await s.login(outsiderU),
    admin: await s.login(adminU),
  };
}

/** Projeto já no Planejamento: TAP completo, aprovado e gate G1 passado. */
async function planningScenario() {
  const sc = await scenario();
  expect((await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, FULL_CHARTER)).statusCode).toBe(200);
  const ap = await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/charter/approve`);
  expect(ap.statusCode, ap.body).toBe(200);
  const adv = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
  expect(adv.statusCode, adv.body).toBe(200);
  return sc;
}

async function addNode(ck: Ck, projectId: string, body: Record<string, unknown>): Promise<string> {
  const r = await s.call(ck, "POST", `/api/projects/${projectId}/wbs`, body);
  if (r.statusCode !== 201) throw new Error(`criar nó: ${r.statusCode} ${r.body}`);
  return r.json().id;
}

/** Fase → Entrega → Pacote; devolve o id do pacote. */
async function wbsPath(ck: Ck, projectId: string): Promise<string> {
  const phase = await addNode(ck, projectId, { kind: "phase", name: "Implantação" });
  const del = await addNode(ck, projectId, { kind: "deliverable", parentId: phase, name: "Sistema em produção" });
  return addNode(ck, projectId, { kind: "work_package", parentId: del, name: "Configuração e go-live" });
}

async function addTask(ck: Ck, projectId: string, body: Record<string, unknown>) {
  const r = await s.call(ck, "POST", `/api/projects/${projectId}/schedule/tasks`, body);
  if (r.statusCode !== 201) throw new Error(`criar tarefa: ${r.statusCode} ${r.body}`);
  return r.json() as { taskId: string; schedule: Schedule };
}

async function schedule(ck: Ck, projectId: string): Promise<Schedule> {
  const r = await s.call(ck, "GET", `/api/projects/${projectId}/schedule`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

/** Monta o projeto do gabarito G1 com o calendário do G2. Devolve id por letra. */
async function buildG1(ck: Ck, projectId: string, orgId: string) {
  for (const h of G2.holidays) {
    await s.ownerQuery(orgId, "insert into holiday (org_id, date, name, source) values ($1, $2, $3, 'national')", [
      orgId, h.date, h.name,
    ]);
  }
  const pkg = await wbsPath(ck, projectId);
  const ids: Record<string, string> = {};
  for (const t of G1.tasks) {
    const r = await addTask(ck, projectId, {
      wbsNodeId: pkg, name: t.name, durationDays: t.duration, kind: t.milestone ? "milestone" : "task",
    });
    ids[t.id] = r.taskId;
  }
  for (const [p, sx, type, lag] of G1.dependencies) {
    const r = await s.call(ck, "POST", `/api/projects/${projectId}/schedule/dependencies`, {
      predecessorId: ids[p], successorId: ids[sx], type: type.toLowerCase(), lagDays: lag,
    });
    expect(r.statusCode, r.body).toBe(201);
  }
  return { ids, pkg, letter: (id: string) => Object.entries(ids).find(([, v]) => v === id)![0] };
}

// ------------------------------------------------------------------ TRD-01

describe("TRD-01 Planejamento só abre com TAP completo e aprovado pelo patrocinador", () => {
  test("TRD-01 avançar sem TAP aprovado é recusado e lista o que falta", async () => {
    const sc = await scenario();
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(r.statusCode).toBe(422);
    const body = r.json();
    expect(body.code).toBe("TRD-01");
    expect(body.missing).toEqual(
      expect.arrayContaining(["Objetivo", "Justificativa", "Partes interessadas principais", "Aprovação do patrocinador"]),
    );
    const p = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}`);
    expect(p.json().phase).toBe("initiation");
  });

  test("TRD-01 TAP completo mas não aprovado continua bloqueando o avanço", async () => {
    const sc = await scenario();
    expect((await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, FULL_CHARTER)).statusCode).toBe(200);
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "TRD-01", missing: ["Aprovação do patrocinador"] });
  });

  test("TRD-01 só o patrocinador aprova: Gerente, PMO e Admin recebem 403, mesmo com TAP completo", async () => {
    const sc = await scenario();
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, FULL_CHARTER);
    for (const ck of [sc.mgr, sc.pmo, sc.member]) {
      const r = await s.call(ck, "POST", `/api/projects/${sc.projectId}/charter/approve`);
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe("TRD-01");
    }
    // Admin sem papel no projeto nem o vê (USR-05).
    expect((await s.call(sc.admin, "POST", `/api/projects/${sc.projectId}/charter/approve`)).statusCode).toBe(403);
    const ok = await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/charter/approve`);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().approvedAt).toBeTruthy();
  });

  test("TRD-01 aprovar TAP incompleto é recusado listando os campos que faltam", async () => {
    const sc = await scenario();
    const { keyStakeholders: _k, successCriteria: _s, ...partial } = FULL_CHARTER;
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, { ...partial, keyMilestones: [] });
    const r = await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/charter/approve`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-01");
    expect(r.json().missing.sort()).toEqual(
      ["Critérios de sucesso", "Marcos principais", "Partes interessadas principais"].sort(),
    );
  });

  test("TRD-01 TAP aprovado fica somente leitura", async () => {
    const sc = await scenario();
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, FULL_CHARTER);
    await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/charter/approve`);
    for (const ck of [sc.mgr, sc.pmo]) {
      const r = await s.call(ck, "PATCH", `/api/projects/${sc.projectId}/charter`, { objective: "Outro objetivo" });
      expect(r.statusCode).toBe(422);
      expect(r.json().code).toBe("TRD-01");
    }
    const c = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/charter`);
    expect(c.json().objective).toBe(FULL_CHARTER.objective);
  });

  test("TRD-01 só Gerente e PMO editam o rascunho do TAP", async () => {
    const sc = await scenario();
    for (const ck of [sc.member, sc.sponsor, sc.outsider]) {
      const r = await s.call(ck, "PATCH", `/api/projects/${sc.projectId}/charter`, { objective: "x" });
      expect(r.statusCode).toBe(403);
    }
    expect((await s.call(sc.pmo, "PATCH", `/api/projects/${sc.projectId}/charter`, { objective: "PMO escreve" })).statusCode).toBe(200);
  });

  test("TRD-01 com TAP aprovado o Gerente avança; a mudança de fase é auditada e só avança", async () => {
    const sc = await scenario();
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, FULL_CHARTER);
    await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/charter/approve`);
    const denied = await s.call(sc.member, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(denied.statusCode).toBe(403);
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().phase).toBe("planning");
    const audit = await s.ownerQuery<{ action: string; before: { phase: string }; after: { phase: string } }>(
      sc.orgId,
      "select action::text, before, after from audit_log where entity_type = 'project' and entity_id = $1 and action = 'state_change'",
      [sc.projectId],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ before: { phase: "initiation" }, after: { phase: "planning" } });
    // Do Planejamento para a Execução vale o gate G2 (fatia 5): sem baseline, recusa.
    const next = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(next.statusCode).toBe(422);
    expect(next.json().code).toBe("TRD-04");
  });

  test("TRD-01 na Iniciação EAP e tarefas são recusadas, até para o PMO", async () => {
    const sc = await scenario();
    for (const ck of [sc.mgr, sc.pmo]) {
      const r = await s.call(ck, "POST", `/api/projects/${sc.projectId}/wbs`, { kind: "phase", name: "Fase 1" });
      expect(r.statusCode).toBe(422);
      expect(r.json().code).toBe("TRD-01");
    }
    const wbs = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/wbs`);
    expect(wbs.json()).toEqual([]);
  });

  test("TRD-01 criar Tradicional exige patrocinador e início; quem cria como Gestor vira Gerente", async () => {
    const org = await s.newOrg(["pmo", "manager", "contributor"]);
    const [pmoU, mgrU, colabU] = org.list as [(typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0]];
    const pmo = await s.login(pmoU);
    const noSponsor = await s.call(pmo, "POST", "/api/projects", {
      code: `X-${org.tag}`, name: "Sem patrocinador", type: "traditional", startDate: "2027-04-12",
      managerPersonId: mgrU.personId,
    });
    expect(noSponsor.statusCode).toBe(422);
    expect(noSponsor.json().missing).toContain("Patrocinador");
    const noStart = await s.call(pmo, "POST", "/api/projects", {
      code: `Y-${org.tag}`, name: "Sem início", type: "traditional",
      sponsorPersonId: colabU.personId, managerPersonId: mgrU.personId,
    });
    expect(noStart.statusCode).toBe(422);
    expect(noStart.json().missing).toContain("Data de início do projeto");
    const ok = await s.call(pmo, "POST", "/api/projects", {
      code: `Z-${org.tag}`, name: "Completo", type: "traditional", startDate: "2027-04-12",
      sponsorPersonId: colabU.personId, managerPersonId: mgrU.personId,
    });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ type: "traditional", phase: "initiation" });
    const members = await s.call(pmo, "GET", `/api/projects/${ok.json().id}/members`);
    const roles = (members.json() as { personId: string; role: string }[]).map((m) => `${m.role}:${m.personId}`);
    expect(roles).toEqual(expect.arrayContaining([`sponsor:${colabU.personId}`, `project_manager:${mgrU.personId}`]));
  });
});

// ------------------------------------------------------------------ TRD-07

describe("TRD-07 datas respeitam dependências; caminho crítico recalculado a cada mudança", () => {
  test("TRD-07 gabaritos G1 e G2: CPM e datas do projeto montado pela API", async () => {
    const sc = await planningScenario();
    const { letter } = await buildG1(sc.mgr, sc.projectId, sc.orgId);
    const sch = await schedule(sc.mgr, sc.projectId);
    expect(sch.tasks).toHaveLength(G1.tasks.length);
    expect(sch.projectDuration).toBe(G1.expected.projectDuration);
    for (const t of sch.tasks) {
      const l = letter(t.id);
      const [es, ef, ls, lf, tf] = G1.expected.tasks[l]!;
      expect([t.earlyStart, t.earlyFinish, t.lateStart, t.lateFinish, t.totalFloat], l).toEqual([es, ef, ls, lf, tf]);
      expect(t.isCritical, l).toBe(tf === 0);
      const exp = G2.expected[l];
      if (l !== "M") expect(exp, l).toBeDefined();
      if (exp) expect([t.plannedStart, t.plannedFinish], l).toEqual(exp);
    }
    expect(sch.criticalPath.map(letter)).toEqual(G1.expected.criticalPath);
    // Decisão do Igor: marco no dia do término da antecessora.
    const m = sch.tasks.find((t) => letter(t.id) === "M")!;
    expect([m.plannedStart, m.plannedFinish]).toEqual(["2027-05-04", "2027-05-04"]);
    expect(sch.projectFinish).toBe("2027-05-04");
  });

  test("TRD-07 G1.1 atrasar tarefa crítica (B de 4 para 6 dias) empurra sucessoras e o término previsto", async () => {
    const sc = await planningScenario();
    const { ids, letter } = await buildG1(sc.mgr, sc.projectId, sc.orgId);
    const r = await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/schedule/tasks/${ids.B}`, { durationDays: 6 });
    expect(r.statusCode, r.body).toBe(200);
    const sch: Schedule = r.json().schedule;
    expect(sch.projectDuration).toBe(18);
    const by = Object.fromEntries(sch.tasks.map((t) => [letter(t.id), t]));
    expect(by.C!.totalFloat).toBe(6);
    expect(by.E!.totalFloat).toBe(6);
    expect(by.G!.totalFloat).toBe(2);
    expect(sch.criticalPath.map(letter)).toEqual(["A", "B", "D", "F", "H", "M"]);
    // B termina 2 dias úteis depois; D, F, H e M vão junto. 21/04 continua feriado.
    expect(by.B!.plannedFinish).toBe("2027-04-23");
    expect(by.D!.plannedStart).toBe("2027-04-26");
    expect(by.H!.plannedFinish).toBe("2027-05-06");
    expect(sch.projectFinish).toBe("2027-05-06");
    // O resultado fica gravado em cpm_result (só o serviço escreve).
    const cpm = await s.ownerQuery<{ total_float: number }>(sc.orgId, "select total_float from cpm_result where task_id = $1", [ids.C]);
    expect(cpm.rows[0]!.total_float).toBe(6);
  });

  test("TRD-07 remover e mudar dependência recalcula; datas não são digitadas", async () => {
    const sc = await planningScenario();
    const { ids, letter } = await buildG1(sc.mgr, sc.projectId, sc.orgId);
    const sch0 = await schedule(sc.mgr, sc.projectId);
    const gh = sch0.dependencies.find((d) => letter(d.predecessorId) === "G" && letter(d.successorId) === "H")!;
    // G→H TT+1 vira TT+4: G passa a comandar H.
    const up = await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/schedule/dependencies/${gh.id}`, { lagDays: 4 });
    expect(up.statusCode, up.body).toBe(200);
    // H.EF ≥ G.EF + 4 = 17 → H começa no 15; projeto com 17 dias.
    expect(up.json().schedule.projectDuration).toBe(17);
    const df = sch0.dependencies.find((d) => letter(d.predecessorId) === "D" && letter(d.successorId) === "F")!;
    const del = await s.call(sc.mgr, "DELETE", `/api/projects/${sc.projectId}/schedule/dependencies/${df.id}`);
    expect(del.statusCode, del.body).toBe(200);
    const after: Schedule = del.json().schedule;
    expect(after.dependencies.find((d) => d.id === df.id)).toBeUndefined();
    // Tentar digitar data planejada não muda nada.
    const before = (await schedule(sc.mgr, sc.projectId)).tasks.find((t) => t.id === ids.A)!;
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/schedule/tasks/${ids.A}`, {
      plannedStart: "2027-06-01", plannedFinish: "2027-06-30",
    });
    const a = (await schedule(sc.mgr, sc.projectId)).tasks.find((t) => t.id === ids.A)!;
    expect([a.plannedStart, a.plannedFinish]).toEqual([before.plannedStart, before.plannedFinish]);
  });

  test("TRD-07 o pacote mostra a soma de horas e custo planejados das tarefas", async () => {
    const sc = await planningScenario();
    const pkg = await wbsPath(sc.mgr, sc.projectId);
    await addTask(sc.mgr, sc.projectId, { wbsNodeId: pkg, name: "T1", durationDays: 2, plannedHours: 16, plannedCost: 1600.5 });
    await addTask(sc.mgr, sc.projectId, { wbsNodeId: pkg, name: "T2", durationDays: 1, plannedHours: 8, plannedCost: 800 });
    const wbs = await s.call(sc.mgr, "GET", `/api/projects/${sc.projectId}/wbs`);
    const node = (wbs.json() as { id: string; plannedHours: string; plannedCost: string; code: string }[]).find((n) => n.id === pkg)!;
    expect(Number(node.plannedHours)).toBe(24);
    expect(Number(node.plannedCost)).toBe(2400.5);
    expect(node.code).toBe("1.1.1");
  });

  test("TRD-07 EAP estrita: pacote fora de entrega e tarefa fora de pacote são recusados", async () => {
    const sc = await planningScenario();
    const phase = await addNode(sc.mgr, sc.projectId, { kind: "phase", name: "F" });
    const bad = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/wbs`, { kind: "work_package", parentId: phase, name: "P" });
    expect(bad.statusCode).toBe(422);
    const del = await addNode(sc.mgr, sc.projectId, { kind: "deliverable", parentId: phase, name: "E" });
    const t = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/schedule/tasks`, { wbsNodeId: del, name: "T", durationDays: 1 });
    expect(t.statusCode).toBe(422);
    expect(t.json().missing).toContain("Pacote de trabalho da EAP");
  });

  test("NUC-01 EAP e cronograma: PMO e Gerente editam; membro da equipe e patrocinador só consultam", async () => {
    const sc = await planningScenario();
    for (const ck of [sc.member, sc.sponsor]) {
      const r = await s.call(ck, "POST", `/api/projects/${sc.projectId}/wbs`, { kind: "phase", name: "Fase" });
      expect(r.statusCode).toBe(403);
      expect((await s.call(ck, "GET", `/api/projects/${sc.projectId}/schedule`)).statusCode).toBe(200);
    }
    expect((await s.call(sc.outsider, "GET", `/api/projects/${sc.projectId}/schedule`)).statusCode).toBe(403);
    await wbsPath(sc.pmo, sc.projectId);
  });

  test("NUC-03 org B não lê nem escreve o cronograma da org A", async () => {
    const sc = await planningScenario();
    const other = await s.newOrg(["pmo"]);
    const pmoB = await s.login(other.users.pmo!);
    expect((await s.call(pmoB, "GET", `/api/projects/${sc.projectId}/schedule`)).statusCode).toBe(404);
    expect((await s.call(pmoB, "GET", `/api/projects/${sc.projectId}/charter`)).statusCode).toBe(404);
    expect((await s.call(pmoB, "POST", `/api/projects/${sc.projectId}/wbs`, { kind: "phase", name: "x" })).statusCode).toBe(404);
  });

  test("NUC-04 TAP e EAP gravam auditoria", async () => {
    const sc = await planningScenario();
    await wbsPath(sc.mgr, sc.projectId);
    const r = await s.ownerQuery<{ entity_type: string; n: number }>(
      sc.orgId,
      `select entity_type, count(*)::int as n from audit_log
        where entity_type in ('charter', 'wbs_node') and org_id = $1 group by entity_type`,
      [sc.orgId],
    );
    const by = Object.fromEntries(r.rows.map((x) => [x.entity_type, x.n]));
    expect(by.charter).toBeGreaterThanOrEqual(2); // criado + preenchido + aprovado
    expect(by.wbs_node).toBeGreaterThanOrEqual(3);
  });
});

// ------------------------------------------------------------------ TRD-08

describe("TRD-08 dependência circular é recusada", () => {
  test("TRD-08 G1.2 acrescentar H → A é recusado e nada é gravado", async () => {
    const sc = await planningScenario();
    const { ids } = await buildG1(sc.mgr, sc.projectId, sc.orgId);
    const before = await schedule(sc.mgr, sc.projectId);
    const r = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/schedule/dependencies`, {
      predecessorId: ids.H, successorId: ids.A, type: "fs", lagDays: 0,
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-08");
    expect(r.json().missing[0]).toMatch(/Levantamento de requisitos/);
    const after = await schedule(sc.mgr, sc.projectId);
    expect(after.dependencies).toHaveLength(before.dependencies.length);
    expect(after.tasks.map((t) => [t.id, t.plannedStart, t.plannedFinish])).toEqual(
      before.tasks.map((t) => [t.id, t.plannedStart, t.plannedFinish]),
    );
    const db = await s.ownerQuery(sc.orgId, "select 1 from task_dependency where predecessor_id = $1 and successor_id = $2", [ids.H, ids.A]);
    expect(db.rows).toHaveLength(0);
  });

  test("TRD-08 tarefa dependendo de si mesma e dependência repetida são recusadas", async () => {
    const sc = await planningScenario();
    const pkg = await wbsPath(sc.mgr, sc.projectId);
    const a = (await addTask(sc.mgr, sc.projectId, { wbsNodeId: pkg, name: "A", durationDays: 1 })).taskId;
    const b = (await addTask(sc.mgr, sc.projectId, { wbsNodeId: pkg, name: "B", durationDays: 1 })).taskId;
    const self = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/schedule/dependencies`, {
      predecessorId: a, successorId: a, type: "fs",
    });
    expect(self.statusCode).toBe(422);
    expect(self.json().code).toBe("TRD-08");
    expect((await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/schedule/dependencies`, { predecessorId: a, successorId: b, type: "fs" })).statusCode).toBe(201);
    const dup = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/schedule/dependencies`, { predecessorId: a, successorId: b, type: "ss" });
    expect(dup.statusCode).toBe(409);
    const back = await s.call(sc.mgr, "POST", `/api/projects/${sc.projectId}/schedule/dependencies`, { predecessorId: b, successorId: a, type: "ss", lagDays: 2 });
    expect(back.statusCode).toBe(422);
    expect(back.json().code).toBe("TRD-08");
  });
});

// ------------------------------------------------- papéis obrigatórios (decisões de 04/12/2026)

describe("Patrocinador e gerente do Tradicional", () => {
  test("TRD-01 o PMO também avança o G1 com o TAP aprovado", async () => {
    const sc = await scenario();
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, FULL_CHARTER);
    expect((await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/phase/advance`)).json().code).toBe("TRD-01");
    await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/charter/approve`);
    const r = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/phase/advance`);
    expect(r.statusCode, r.body).toBe(200);
  });

  test("USR-06 só o PMO troca patrocinador ou gerente, com motivo; o TAP aprovado continua aprovado", async () => {
    const sc = await scenario();
    await s.call(sc.mgr, "PATCH", `/api/projects/${sc.projectId}/charter`, FULL_CHARTER);
    await s.call(sc.sponsor, "POST", `/api/projects/${sc.projectId}/charter/approve`);
    const body = { sponsorPersonId: sc.outsiderU.personId, reason: "Patrocinador saiu da diretoria" };
    for (const ck of [sc.mgr, sc.sponsor, sc.admin]) {
      expect((await s.call(ck, "POST", `/api/projects/${sc.projectId}/required-roles`, body)).statusCode).toBe(403);
    }
    const short = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/required-roles`, { ...body, reason: "curto" });
    expect(short.statusCode).toBe(422);
    const ok = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/required-roles`, body);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().sponsorPersonId).toBe(sc.outsiderU.personId);
    const members = (await s.call(sc.pmo, "GET", `/api/projects/${sc.projectId}/members`)).json() as { role: string; personId: string }[];
    expect(members.filter((m) => m.role === "sponsor").map((m) => m.personId)).toEqual([sc.outsiderU.personId]);
    const c = (await s.call(sc.pmo, "GET", `/api/projects/${sc.projectId}/charter`)).json();
    expect(c.approvedAt).toBeTruthy();
    const audit = await s.ownerQuery<{ action: string; reason: string }>(
      sc.orgId,
      "select action::text, reason from audit_log where entity_type = 'project' and entity_id = $1 and action = 'method_action'",
      [sc.projectId],
    );
    expect(audit.rows).toEqual([{ action: "method_action", reason: "Patrocinador saiu da diretoria" }]);
    // O antigo patrocinador agora pode ser desativado.
    const admin = sc.admin;
    expect((await s.call(admin, "POST", `/api/users/${sc.sponsorU.userId}/deactivate`)).statusCode).toBe(200);
  });

  test("Patrocinador e gerente precisam ser pessoas diferentes (criar e trocar)", async () => {
    const sc = await scenario();
    const same = await s.call(sc.pmo, "POST", "/api/projects", {
      code: `D-${sc.tag}`, name: "Mesma pessoa", type: "traditional", startDate: "2027-04-12",
      sponsorPersonId: sc.mgrU.personId, managerPersonId: sc.mgrU.personId,
    });
    expect(same.statusCode).toBe(422);
    expect(same.json().missing).toContain("Patrocinador diferente do gerente do projeto");
    const swap = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/required-roles`, {
      sponsorPersonId: sc.mgrU.personId, reason: "Reorganização da diretoria",
    });
    expect(swap.statusCode).toBe(422);
  });

  test("COR-02 correção não troca patrocinador nem gerente; corrigir o início recalcula o CPM (TRD-07)", async () => {
    const sc = await planningScenario();
    const pkg = await wbsPath(sc.mgr, sc.projectId);
    const t = await addTask(sc.mgr, sc.projectId, { wbsNodeId: pkg, name: "T", durationDays: 2 });
    const role = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "project", entityId: sc.projectId, changes: { manager_person_id: sc.outsiderU.personId },
      reason: "Gerente cadastrado errado",
    });
    expect(role.statusCode).toBe(422);
    expect(role.json().code).toBe("COR-02");
    const start = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "project", entityId: sc.projectId, changes: { start_date: "2027-04-19" },
      reason: "Data de início digitada errada",
    });
    expect(start.statusCode, start.body).toBe(200);
    const task = (await schedule(sc.mgr, sc.projectId)).tasks.find((x) => x.id === t.taskId)!;
    expect([task.plannedStart, task.plannedFinish]).toEqual(["2027-04-19", "2027-04-20"]);
  });

  test("NUC-01 a tela de Membros não inclui nem arquiva patrocinador ou gerente do Tradicional", async () => {
    const sc = await scenario();
    const add = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/members`, {
      personId: sc.outsiderU.personId, role: "project_manager",
    });
    expect(add.statusCode).toBe(422);
    const members = (await s.call(sc.pmo, "GET", `/api/projects/${sc.projectId}/members`)).json() as { id: string; role: string }[];
    const sponsorRow = members.find((m) => m.role === "sponsor")!;
    const del = await s.call(sc.mgr, "DELETE", `/api/projects/${sc.projectId}/members/${sponsorRow.id}`);
    expect(del.statusCode).toBe(422);
  });
});
