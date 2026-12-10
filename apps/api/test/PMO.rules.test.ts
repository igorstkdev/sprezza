// Fatia 9b — painel do PMO (§8.3), mapa de capacidade com ausência, ranking de
// aderência por gerente (§8.4), previsão Scrum P50/P85 (§8.5), portfólio e
// programa, e encerrar/cancelar projeto Scrum. Decisões do Igor de 09/12/2026.
import { afterAll, describe, expect, inject, test } from "vitest";
import { createDb } from "../src/db/client.js";
import { deviationWorkdays } from "../src/lib/portfolio.js";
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
const { req } = scr;

interface Dashboard {
  projects: { id: string; code: string; type: string; managerId: string | null; managerName: string | null; adherence: number | null }[];
  schedule: { projectId: string; code: string; basis: string; forecastFinish: string | null; referenceFinish: string | null; deviationDays: number | null }[];
  cost: {
    totals: { bac: number; eac: number | null; eacMin: number | null; eacMax: number | null; projects: number };
    projects: { projectId: string; code: string; kind: "evm" | "actual"; bac: number | null; eac: number | null; actualCost: number; budget: number | null }[];
  };
  threats: { kind: "risk" | "issue"; projectId: string; title: string; ownerName: string | null; dueDate: string | null; overdue: boolean }[];
  capacity: {
    weeks: string[];
    people: { personId: string; name: string; weeks: { weekStart: string; pct: number | null; absent: boolean; overloaded: boolean }[] }[];
  };
  ranking: { managerId: string; managerName: string; projects: number; average: number }[];
}

async function dashboard(ck: Ck, query = ""): Promise<Dashboard> {
  return req(ck, "GET", `/api/portfolio/dashboard${query}`);
}

/** Segunda-feira da semana de `iso`. */
function monday(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - (dow - 1));
  return d.toISOString().slice(0, 10);
}
function plusDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Organização com PMO, dois Gestores, dois Colaboradores, um Leitor e um Admin.
 * Gestor 1 é Responsável de dois Simples (A e B); Gestor 2, de um (C).
 */
async function portfolioScenario() {
  const org = await s.newOrg(["pmo", "manager", "manager", "contributor", "contributor", "viewer", "admin"]);
  const [pmoU, mgr1U, mgr2U, colabU, colab2U, viewerU, adminU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr1 = await s.login(mgr1U);
  const mgr2 = await s.login(mgr2U);
  const today = await scr.orgToday(org.orgId);
  async function simple(ck: Ck, code: string, extra: Record<string, unknown> = {}) {
    const r = await req(ck, "POST", "/api/projects", { code: `${code}-${org.tag}`, name: `Projeto ${code}`, type: "simple", ...extra }, 201);
    return r.id as string;
  }
  const a = await simple(mgr1, "A", { department: "TI", startDate: plusDays(today, -30), endDate: plusDays(today, 30) });
  const b = await simple(mgr1, "B", { department: "Financeiro", startDate: plusDays(today, -30), endDate: plusDays(today, 60) });
  const c = await simple(mgr2, "C", { department: "TI", startDate: plusDays(today, -30), endDate: plusDays(today, 10) });
  return {
    ...org, today, a, b, c, pmoU, mgr1U, mgr2U, colabU, colab2U, viewerU, adminU, mgr1, mgr2,
    pmo: await s.login(pmoU),
    colab: await s.login(colabU),
    viewer: await s.login(viewerU),
    admin: await s.login(adminU),
  };
}

async function task(ck: Ck, projectId: string, name: string, plannedStart: string, plannedFinish: string) {
  return (await req(ck, "POST", `/api/projects/${projectId}/tasks`, { name, plannedStart, plannedFinish }, 201)).task as { id: string };
}

// ------------------------------------------------------------ acesso

describe("§8.3 painel do PMO: quem vê", () => {
  test("§8.3 PMO vê todos; Gestor só os seus; Leitor o concedido; Admin e Colaborador não acessam", async () => {
    const sc = await portfolioScenario();
    const codes = (d: Dashboard) => d.projects.map((p) => p.code.split("-")[0]).sort();
    expect(codes(await dashboard(sc.pmo))).toEqual(["A", "B", "C"]);
    expect(codes(await dashboard(sc.mgr1))).toEqual(["A", "B"]);
    expect(codes(await dashboard(sc.mgr2))).toEqual(["C"]);
    // Leitor sem escopo concedido: painel vazio. Com o projeto C concedido, vê só o C.
    expect((await dashboard(sc.viewer)).projects).toEqual([]);
    await s.ownerQuery(sc.orgId, "insert into viewer_scope (org_id, user_id, project_id) values ($1, $2, $3)", [
      sc.orgId, sc.viewerU.userId, sc.c,
    ]);
    expect(codes(await dashboard(sc.viewer))).toEqual(["C"]);
    for (const ck of [sc.admin, sc.colab]) {
      const r = await s.call(ck, "GET", "/api/portfolio/dashboard");
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe("NUC-01");
    }
  });
});

// ------------------------------------------------------------ 1. quando termina

describe("§8.3 Quando termina?", () => {
  test("§8.3 Simples: maior término das tarefas abertas × término do projeto, ordenado pelo maior desvio", async () => {
    const sc = await portfolioScenario();
    // A: termina 30 dias depois de hoje; tarefa aberta vai até +40 → atraso.
    await task(sc.mgr1, sc.a, "Levantar requisitos", sc.today, plusDays(sc.today, 40));
    // Tarefa concluída mais tarde não conta (só as abertas).
    const done = await task(sc.mgr1, sc.a, "Contratar", sc.today, plusDays(sc.today, 90));
    const statuses = await req(sc.pmo, "GET", "/api/simple-statuses");
    const completed = statuses.find((x: { category: string }) => x.category === "completed");
    await req(sc.mgr1, "PATCH", `/api/projects/${sc.a}/tasks/${done.id}`, { simpleStatusId: completed.id });
    // B: termina +60, tarefa até +20 → adiantado. C: sem tarefa aberta → sem previsão.
    await task(sc.mgr1, sc.b, "Fechar balanço", sc.today, plusDays(sc.today, 20));

    const d = await dashboard(sc.pmo);
    const order = d.schedule.map((x) => x.code.split("-")[0]);
    expect(order).toEqual(["A", "B", "C"]);
    const [a, b, c] = d.schedule as [Dashboard["schedule"][0], Dashboard["schedule"][0], Dashboard["schedule"][0]];
    expect(a).toMatchObject({ basis: "open_tasks", forecastFinish: plusDays(sc.today, 40), referenceFinish: plusDays(sc.today, 30) });
    expect(a.deviationDays).toBeGreaterThan(0);
    expect(b.deviationDays).toBeLessThan(0);
    expect(c).toMatchObject({ forecastFinish: null, deviationDays: null });
  });

  test("§8.3 Tradicional: término previsto pelo CPM × baseline, os mesmos do EVM", async () => {
    const sc = await trd.executionScenario();
    // O término previsto é gravado pela varredura (e pelo avanço), como no EVM.
    await runDailySweep(sweepDb, { orgIds: [sc.orgId] });
    const d = await dashboard(sc.pmo);
    const evm = await req(sc.pmo, "GET", `/api/projects/${sc.projectId}/evm`);
    const row = d.schedule.find((x) => x.projectId === sc.projectId)!;
    expect(row).toMatchObject({ basis: "cpm", forecastFinish: evm.forecastFinish, referenceFinish: evm.baselineFinish });
    expect(row.referenceFinish).toBe("2027-04-16");
    // Desvio = dias úteis entre a baseline e o previsto do EVM (o CPM de previsão da fatia 5a
    // agenda o não iniciado a partir de hoje, mesmo antes do início do projeto: aqui sai adiantado).
    expect(row.forecastFinish).not.toBeNull();
    expect(row.deviationDays).toBe(deviationWorkdays(row.referenceFinish!, row.forecastFinish!, { workdays: [1, 2, 3, 4, 5], holidays: new Set() }));
  });
});

// ------------------------------------------------------------ 2. quanto vai custar

describe("§8.3 Quanto vai custar?", () => {
  test("§8.3 Tradicional entra com EAC × BAC e a faixa das três fórmulas; o total do portfólio soma só os com EVM", async () => {
    const sc = await trd.executionScenario();
    const today = await trd.orgToday(sc.orgId);
    // Avanço e horas: CPI e SPI medidos.
    expect((await trd.progress(sc.member, sc, sc.a, { percent: 50, actualStart: today })).statusCode).toBe(200);
    expect((await s.call(sc.member, "POST", "/api/time-entries", { projectId: sc.projectId, taskId: sc.a, workDate: today, hours: 20 })).statusCode).toBe(201);
    // Um Simples com 5 h apontadas (R$ 500) e orçamento de R$ 1.000 na mesma organização.
    const simple = await req(sc.mgr, "POST", "/api/projects", { code: `S-${sc.tag}`, name: "Simples", type: "simple" }, 201);
    await s.ownerQuery(sc.orgId, "update project set budget_total = 1000 where id = $1", [simple.id]);
    const st = await task(sc.mgr, simple.id, "Mudar móveis", today, today);
    await req(sc.mgr, "POST", "/api/time-entries", { projectId: simple.id, taskId: st.id, workDate: today, hours: 5 }, 201);

    const d = await dashboard(sc.pmo);
    const evm = await req(sc.pmo, "GET", `/api/projects/${sc.projectId}/evm`);
    const t = d.cost.projects.find((x) => x.projectId === sc.projectId)!;
    const eacs = [evm.eacCpi, evm.eacAdditive, evm.eacComposite].filter((x: number | null) => x !== null) as number[];
    expect(t).toMatchObject({ kind: "evm", bac: evm.bac, eac: evm.eacCpi ?? evm.eacAdditive, actualCost: evm.ac });
    expect(t).toMatchObject({ eacMin: Math.min(...eacs), eacMax: Math.max(...eacs) });
    const sp = d.cost.projects.find((x) => x.projectId === simple.id)!;
    expect(sp).toMatchObject({ kind: "actual", bac: null, eac: null, actualCost: 500, budget: 1000 });
    // Total: só o Tradicional.
    expect(d.cost.totals).toMatchObject({ projects: 1, bac: evm.bac, eac: t.eac });
    // Custo de horas só o PMO vê (decisão de 03/12/2026): o Gestor recebe o Simples sem custo real.
    const mine = await dashboard(sc.mgr);
    expect(mine.cost.projects.find((x) => x.projectId === simple.id)!.actualCost).toBeNull();
  });
});

// ------------------------------------------------------------ 3. o que ameaça

describe("§8.3 O que ameaça?", () => {
  test("§8.3 riscos e issues críticos de todos os projetos, com dono e prazo; os demais ficam fora", async () => {
    const sc = await portfolioScenario();
    const tomorrow = plusDays(sc.today, 1);
    const yesterday = plusDays(sc.today, -1);
    await req(sc.mgr1, "POST", `/api/projects/${sc.a}/risks`, {
      title: "Fornecedor quebra", probability: 4, impact: 5, ownerPersonId: sc.mgr1U.personId,
      responsePlan: "Fornecedor reserva", dueDate: tomorrow,
    }, 201);
    await req(sc.mgr1, "POST", `/api/projects/${sc.a}/risks`, { title: "Chuva", probability: 2, impact: 2 }, 201);
    await req(sc.mgr2, "POST", `/api/projects/${sc.c}/issues`, {
      title: "Servidor fora do ar", priority: "critical", ownerPersonId: sc.mgr2U.personId, dueDate: yesterday,
    }, 201);
    await req(sc.mgr2, "POST", `/api/projects/${sc.c}/issues`, { title: "Cadeira quebrada", priority: "low" }, 201);

    const d = await dashboard(sc.pmo);
    expect(d.threats.map((x) => x.title).sort()).toEqual(["Fornecedor quebra", "Servidor fora do ar"]);
    expect(d.threats.find((x) => x.kind === "risk")).toMatchObject({ projectId: sc.a, ownerName: "Pessoa manager 1", dueDate: tomorrow, overdue: false });
    expect(d.threats.find((x) => x.kind === "issue")).toMatchObject({ projectId: sc.c, dueDate: yesterday, overdue: true });
    // O Gestor 1 só vê as ameaças dos seus projetos.
    expect((await dashboard(sc.mgr1)).threats.map((x) => x.title)).toEqual(["Fornecedor quebra"]);
  });
});

// ------------------------------------------------------------ 4. quem está sobrecarregado

describe("§8.3 Quem está sobrecarregado? (mapa de capacidade)", () => {
  test("§8.3 12 semanas a partir da atual; acima de 100% em destaque; ausência reduz a capacidade", async () => {
    const sc = await portfolioScenario();
    const week0 = monday(sc.today);
    const week2 = plusDays(week0, 14);
    // Colaborador: 60% no A e 50% no B a partir da semana 2 → 110%.
    await req(sc.mgr1, "POST", `/api/projects/${sc.a}/members`, { personId: sc.colabU.personId, role: "member", allocationPct: 60 }, 201);
    await req(sc.mgr1, "POST", `/api/projects/${sc.b}/members`, {
      personId: sc.colabU.personId, role: "member", allocationPct: 50, startDate: week2,
    }, 201);
    // Colaborador 2: 80% no C, com férias na sexta da semana 1 (80% × 5 ÷ 4 = 100%) e a semana 3 inteira.
    await req(sc.mgr2, "POST", `/api/projects/${sc.c}/members`, { personId: sc.colab2U.personId, role: "member", allocationPct: 80 }, 201);
    const week1 = plusDays(week0, 7);
    const week3 = plusDays(week0, 21);
    await req(sc.pmo, "POST", "/api/absences", { personId: sc.colab2U.personId, startDate: plusDays(week1, 4), endDate: plusDays(week1, 4), reason: "vacation" }, 201);
    await req(sc.pmo, "POST", "/api/absences", { personId: sc.colab2U.personId, startDate: week3, endDate: plusDays(week3, 6), reason: "leave" }, 201);

    const d = await dashboard(sc.pmo);
    expect(d.capacity.weeks).toHaveLength(12);
    expect(d.capacity.weeks[0]).toBe(week0);
    const colab = d.capacity.people.find((p) => p.personId === sc.colabU.personId)!;
    const w = (p: typeof colab, ws: string) => p.weeks.find((x) => x.weekStart === ws)!;
    expect(w(colab, week1)).toMatchObject({ pct: 60, overloaded: false });
    expect(w(colab, week2)).toMatchObject({ pct: 110, overloaded: true });
    const colab2 = d.capacity.people.find((p) => p.personId === sc.colab2U.personId)!;
    expect(w(colab2, week1)).toMatchObject({ pct: 100, overloaded: false, absent: false });
    expect(w(colab2, week3)).toMatchObject({ pct: null, absent: true, overloaded: true });
    // O Gestor 2 vê a pessoa dos seus projetos (com o total dela), não a do Gestor 1.
    const mine = (await dashboard(sc.mgr2)).capacity.people.map((p) => p.personId);
    expect(mine).toContain(sc.colab2U.personId);
    expect(mine).not.toContain(sc.colabU.personId);
  });

  test("§8.3 projeto encerrado ou alocação arquivada não conta", async () => {
    const sc = await portfolioScenario();
    const m = await req(sc.mgr1, "POST", `/api/projects/${sc.a}/members`, { personId: sc.colabU.personId, role: "member", allocationPct: 120 }, 201);
    let d = await dashboard(sc.pmo);
    expect(d.capacity.people.find((p) => p.personId === sc.colabU.personId)!.weeks[1]!.overloaded).toBe(true);
    await req(sc.mgr1, "DELETE", `/api/projects/${sc.a}/members/${m.member.id}`);
    d = await dashboard(sc.pmo);
    const p = d.capacity.people.find((x) => x.personId === sc.colabU.personId);
    expect(p?.weeks.every((x) => !x.overloaded) ?? true).toBe(true);
  });
});

// ------------------------------------------------------------ filtros e ranking

describe("§8.3 filtros e §8.4 ranking por gerente", () => {
  test("§8.3 filtros por departamento, tipo, gerente, saúde, portfólio e programa", async () => {
    const sc = await portfolioScenario();
    const codes = async (q: string) => (await dashboard(sc.pmo, q)).projects.map((p) => p.code.split("-")[0]).sort();
    expect(await codes("?department=TI")).toEqual(["A", "C"]);
    expect(await codes("?type=simple")).toEqual(["A", "B", "C"]);
    expect(await codes("?type=scrum")).toEqual([]);
    expect(await codes(`?managerId=${sc.mgr2U.personId}`)).toEqual(["C"]);
    // C com tarefa vencida (100% das tarefas) fica vermelho.
    await task(sc.mgr2, sc.c, "Atrasada", plusDays(sc.today, -10), plusDays(sc.today, -2));
    expect(await codes("?health=red")).toEqual(["C"]);
    expect(await codes("?health=green")).toEqual(["A", "B"]);

    const pf = await req(sc.pmo, "POST", "/api/portfolios", { name: "Transformação digital" }, 201);
    const pg = await req(sc.pmo, "POST", "/api/programs", { name: "ERP", portfolioId: pf.id }, 201);
    await req(sc.pmo, "PATCH", `/api/projects/${sc.b}/program`, { programId: pg.id });
    expect(await codes(`?portfolioId=${pf.id}`)).toEqual(["B"]);
    expect(await codes(`?programId=${pg.id}`)).toEqual(["B"]);
    // Os filtros também valem para as perguntas.
    const d = await dashboard(sc.pmo, `?programId=${pg.id}`);
    expect(d.schedule.map((x) => x.projectId)).toEqual([sc.b]);
  });

  test("§8.4 ranking por gerente: média do índice do dia dos projetos ativos de cada gerente", async () => {
    const sc = await portfolioScenario();
    const day = sc.today;
    const put = (projectId: string, score: number) =>
      s.ownerQuery(sc.orgId, "insert into adherence_score (org_id, project_id, score_date, score) values ($1, $2, $3, $4)", [
        sc.orgId, projectId, day, score,
      ]);
    await put(sc.a, 90);
    await put(sc.b, 70);
    await put(sc.c, 95);
    const d = await dashboard(sc.pmo);
    expect(d.ranking).toEqual([
      expect.objectContaining({ managerId: sc.mgr2U.personId, projects: 1, average: 95 }),
      expect.objectContaining({ managerId: sc.mgr1U.personId, projects: 2, average: 80 }),
    ]);
    expect(d.projects.find((p) => p.id === sc.a)!.adherence).toBe(90);
  });
});

// ------------------------------------------------------------ portfólio e programa

describe("§8.3 portfólio e programa (cadastro do PMO)", () => {
  test("§8.3 só o PMO cadastra, edita e arquiva portfólio e programa; programa exige portfólio", async () => {
    const sc = await portfolioScenario();
    for (const ck of [sc.mgr1, sc.colab, sc.viewer, sc.admin]) {
      const r = await s.call(ck, "POST", "/api/portfolios", { name: "X" });
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe("NUC-01");
    }
    const pf = await req(sc.pmo, "POST", "/api/portfolios", { name: "Operações" }, 201);
    expect((await s.call(sc.pmo, "POST", "/api/programs", { name: "Sem portfólio" })).statusCode).toBe(422);
    const pg = await req(sc.pmo, "POST", "/api/programs", { name: "Logística", portfolioId: pf.id }, 201);
    expect((await s.call(sc.mgr1, "PATCH", `/api/programs/${pg.id}`, { name: "Y" })).statusCode).toBe(403);
    await req(sc.pmo, "PATCH", `/api/programs/${pg.id}`, { name: "Logística reversa" });
    // Lista para os filtros: todos os perfis do painel leem.
    const list = await req(sc.mgr1, "GET", "/api/programs");
    expect(list).toEqual([expect.objectContaining({ id: pg.id, name: "Logística reversa", portfolioId: pf.id, portfolioName: "Operações" })]);
    // Portfólio com programa ativo não é arquivado; arquivado o programa, pode.
    const blocked = await s.call(sc.pmo, "DELETE", `/api/portfolios/${pf.id}`);
    expect(blocked.statusCode).toBe(422);
    expect(blocked.json().missing).toEqual([expect.stringContaining("Logística reversa")]);
    await req(sc.pmo, "DELETE", `/api/programs/${pg.id}`);
    await req(sc.pmo, "DELETE", `/api/portfolios/${pf.id}`);
    expect(await req(sc.pmo, "GET", "/api/portfolios")).toEqual([]);
  });

  test("§8.3 só o PMO liga o projeto a um programa; o Leitor com o programa concedido passa a ver o projeto", async () => {
    const sc = await portfolioScenario();
    const pf = await req(sc.pmo, "POST", "/api/portfolios", { name: "Operações" }, 201);
    const pg = await req(sc.pmo, "POST", "/api/programs", { name: "Logística", portfolioId: pf.id }, 201);
    const denied = await s.call(sc.mgr1, "PATCH", `/api/projects/${sc.a}/program`, { programId: pg.id });
    expect(denied.statusCode).toBe(403);
    await req(sc.pmo, "PATCH", `/api/projects/${sc.a}/program`, { programId: pg.id });
    await s.ownerQuery(sc.orgId, "insert into viewer_scope (org_id, user_id, portfolio_id) values ($1, $2, $3)", [
      sc.orgId, sc.viewerU.userId, pf.id,
    ]);
    expect((await dashboard(sc.viewer)).projects.map((p) => p.id)).toEqual([sc.a]);
    // Auditado.
    const { rows } = await s.ownerQuery<{ n: number }>(sc.orgId,
      "select count(*)::int as n from audit_log where entity_type = 'project' and entity_id = $1 and after->>'program_id' = $2", [sc.a, pg.id]);
    expect(rows[0]!.n).toBe(1);
    // Desligar.
    await req(sc.pmo, "PATCH", `/api/projects/${sc.a}/program`, { programId: null });
    expect((await dashboard(sc.viewer)).projects).toEqual([]);
  });
});

// ------------------------------------------------------------ §8.5 previsão Scrum

type ScrumSc = Awaited<ReturnType<typeof scr.scrumScenario>>;

/** Uma sprint inteira (Planning → Retro) com os itens Feitos; devolve a sprint. */
async function closedSprint(sc: ScrumSc, done: number[], notDone: number[] = []) {
  const ids: string[] = [];
  for (const [i, e] of done.entries()) ids.push(await scr.refinedItem(sc, `Feito ${e}-${i}`, e));
  const open: string[] = [];
  for (const [i, e] of notDone.entries()) open.push(await scr.refinedItem(sc, `Aberto ${e}-${i}`, e));
  const sp = await scr.plannedSprint(sc, [...ids, ...open]);
  await scr.startSprint(sc, sp.id);
  for (const id of ids) await scr.finishItem(sc, id);
  await scr.review(sc, sp.id, ids);
  await scr.retro(sc, sp.id);
  await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/close`);
  return sp;
}

describe("§8.5 previsão Scrum por velocity (P50/P85)", () => {
  test("§8.5 com 3 sprints encerradas: P50 pela mediana e P85 pelo percentil 15; itens sem estimativa como aviso", async () => {
    const sc = await scr.scrumScenario();
    await scr.publishDod(sc);
    let f = await req(sc.dev, "GET", `${sc.base}/forecast`);
    expect(f).toMatchObject({ status: "not_enough_sprints", closedSprints: 0, needed: 3, unit: "points" });

    await closedSprint(sc, [5]);
    await closedSprint(sc, [8, 2], [3]); // o 3 volta ao backlog (SCR-15) e não conta na velocity
    const last = await closedSprint(sc, [13, 2]);
    // Restante: o 3 que voltou + 8 + 5 refinados, e um item sem estimativa.
    await scr.refinedItem(sc, "Busca", 8);
    await scr.refinedItem(sc, "Anexo", 5);
    await req(sc.dev, "POST", `${sc.base}/backlog`, { title: "Ideia", kind: "story" }, 201);
    // Item descartado não conta.
    const disc = await scr.refinedItem(sc, "Descartado", 21);
    await req(sc.po, "POST", `${sc.base}/backlog/${disc}/discard`);

    f = await req(sc.dev, "GET", `${sc.base}/forecast`);
    expect(f).toMatchObject({ status: "ok", unit: "points", remaining: 16, unestimated: 1 });
    expect(f.velocities.map((v: { value: number }) => v.value)).toEqual([15, 10, 5]);
    // Mediana 10 → 2 sprints; percentil 15 = 6,5 → 3 sprints; sprint de 14 dias a partir do fim da última.
    expect(f.p50).toEqual({ velocity: 10, sprints: 2, finish: plusDays(last.end, 28) });
    expect(f.p85).toEqual({ velocity: 6.5, sprints: 3, finish: plusDays(last.end, 42) });
  });

  test("§8.5 sem a prática de estimativa: sem previsão", async () => {
    const sc = await scr.scrumScenario({ estimation: "none" });
    expect(await req(sc.dev, "GET", `${sc.base}/forecast`)).toEqual({ status: "estimation_off" });
  });

  test("§8.3 Scrum no painel: P85 × término do projeto", async () => {
    const sc = await scr.scrumScenario();
    await scr.publishDod(sc);
    for (const e of [5, 5, 5]) await closedSprint(sc, [e]);
    await scr.refinedItem(sc, "Busca", 13);
    const today = await scr.orgToday(sc.orgId);
    await s.ownerQuery(sc.orgId, "update project set end_date = $2 where id = $1", [sc.projectId, today]);
    const f = await req(sc.po, "GET", `${sc.base}/forecast`);
    const d = await dashboard(sc.pmo);
    const row = d.schedule.find((x) => x.projectId === sc.projectId)!;
    expect(row).toMatchObject({ basis: "p85", forecastFinish: f.p85.finish, referenceFinish: today });
    expect(row.deviationDays).toBeGreaterThan(0);
    // No painel o "gerente" do Scrum é o PO.
    expect(d.projects.find((p) => p.id === sc.projectId)).toMatchObject({ managerId: sc.poU.personId });
  });
});

// ------------------------------------------------------------ encerrar/cancelar Scrum

describe("§3 encerrar e cancelar projeto Scrum", () => {
  async function lesson(sc: ScrumSc) {
    await req(sc.dev, "POST", `/api/projects/${sc.projectId}/lessons`, { situation: "s", impact: "i", recommendation: "r" }, 201);
  }

  test("§3 só o PO ou o PMO encerram ou cancelam", async () => {
    const sc = await scr.scrumScenario();
    for (const ck of [sc.sm, sc.dev, sc.mgr, sc.outsider]) {
      for (const [url, body] of [["close", {}], ["cancel", { reason: "Patrocinador cortou o orçamento" }]] as const) {
        const r = await s.call(ck, "POST", `${sc.base}/${url}`, body);
        expect([403], `${url}`).toContain(r.statusCode);
      }
    }
    const v = await s.call(sc.viewer, "POST", `${sc.base}/cancel`, { reason: "Patrocinador cortou o orçamento" });
    expect(v.statusCode).toBe(403);
    expect(v.json().code).toBe("NUC-01");
    await req(sc.pmo, "POST", `${sc.base}/cancel`, { reason: "Patrocinador cortou o orçamento" });
    expect((await req(sc.pmo, "GET", `/api/projects/${sc.projectId}`)).status).toBe("cancelled");
  });

  test("§3 encerrar exige nenhuma sprint aberta e ao menos 1 lição aprendida", async () => {
    const sc = await scr.scrumScenario();
    await scr.publishDod(sc);
    const it = await scr.refinedItem(sc, "Login");
    const sp = await scr.plannedSprint(sc, [it]);
    let r = await s.call(sc.po, "POST", `${sc.base}/close`, {});
    expect(r.statusCode).toBe(422);
    expect(r.json().missing).toEqual([`Encerrar ou cancelar a sprint ${1} (Planning)`, "Ao menos 1 lição aprendida"]);
    await req(sc.po, "POST", `${sc.base}/sprints/${sp.id}/cancel`, { reason: "Prioridade mudou de vez" });
    await lesson(sc);
    r = await s.call(sc.po, "POST", `${sc.base}/close`, {});
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe("closed");
  });

  test("§3 Product Goal ativo: o PO diz se foi alcançado ou abandonado; o PMO não decide por ele", async () => {
    const sc = await scr.scrumScenario();
    await lesson(sc);
    const g = await req(sc.po, "POST", `${sc.base}/product-goals`, { text: "Cliente se atende sozinho" }, 201);
    let r = await s.call(sc.po, "POST", `${sc.base}/close`, {});
    expect(r.statusCode).toBe(422);
    expect(r.json().missing).toEqual(['Informar se o Product Goal "Cliente se atende sozinho" foi alcançado ou abandonado']);
    r = await s.call(sc.pmo, "POST", `${sc.base}/close`, { goalOutcome: "achieved" });
    expect(r.statusCode).toBe(422);
    expect(r.json().missing).toEqual(['O Product Owner encerrar o Product Goal "Cliente se atende sozinho"']);
    await req(sc.po, "POST", `${sc.base}/close`, { goalOutcome: "achieved" });
    const goals = await req(sc.po, "GET", `${sc.base}/product-goals`);
    expect(goals.find((x: { id: string }) => x.id === g.id).status).toBe("achieved");
  });

  test("§3 cancelar exige motivo ≥ 15, abandona o Product Goal ativo e grava o motivo na auditoria", async () => {
    const sc = await scr.scrumScenario();
    const g = await req(sc.po, "POST", `${sc.base}/product-goals`, { text: "Cliente se atende sozinho" }, 201);
    const short = await s.call(sc.po, "POST", `${sc.base}/cancel`, { reason: "curto" });
    expect(short.statusCode).toBe(422);
    expect(short.json().missing).toEqual(["Motivo com ao menos 15 caracteres"]);
    // Cancelar não exige lição.
    await req(sc.po, "POST", `${sc.base}/cancel`, { reason: "Patrocinador cortou o orçamento" });
    const goals = await req(sc.po, "GET", `${sc.base}/product-goals`);
    expect(goals.find((x: { id: string }) => x.id === g.id).status).toBe("abandoned");
    const { rows } = await s.ownerQuery<{ reason: string }>(sc.orgId,
      "select reason from audit_log where entity_type = 'project' and entity_id = $1 and after->>'status' = 'cancelled'", [sc.projectId]);
    expect(rows.map((x) => x.reason)).toEqual(["Patrocinador cortou o orçamento"]);
    // Encerrado/cancelado não volta.
    const again = await s.call(sc.po, "POST", `${sc.base}/close`, {});
    expect(again.statusCode).toBe(422);
    expect(again.json().missing).toEqual(["Projeto ativo (situação atual: Cancelado)"]);
  });

  test("§3 projeto encerrado: somente leitura, alertas resolvidos, saúde congelada e fora da sobrecarga", async () => {
    const sc = await scr.scrumScenario();
    await lesson(sc);
    // Sobrecarga do Developer (NUC-06) só por causa deste projeto.
    const other = await req(sc.pmo, "POST", "/api/projects", { code: `O-${sc.tag}`, name: "Outro", type: "simple", responsiblePersonId: sc.mgrU.personId }, 201);
    const members = await req(sc.pmo, "GET", `/api/projects/${sc.projectId}/members`);
    const devMember = members.find((m: { personId: string; role: string }) => m.personId === sc.devU.personId && m.role === "developer");
    await req(sc.pmo, "PATCH", `/api/projects/${sc.projectId}/members/${devMember.id}`, { allocationPct: 80 });
    await req(sc.pmo, "POST", `/api/projects/${other.id}/members`, { personId: sc.devU.personId, role: "member", allocationPct: 50 }, 201);
    const open = async () =>
      (await s.ownerQuery<{ n: number }>(sc.orgId, "select count(*)::int as n from alert where rule_code = 'NUC-06' and entity_id = $1 and resolved_at is null", [sc.devU.personId])).rows[0]!.n;
    expect(await open()).toBe(1);
    const healthBefore = await req(sc.po, "GET", `/api/projects/${sc.projectId}/health`);

    await req(sc.po, "POST", `${sc.base}/close`, {});
    expect(await open()).toBe(0);
    // Somente leitura: backlog, governança e horas.
    const it = await s.call(sc.dev, "POST", `${sc.base}/backlog`, { title: "Depois", kind: "story" });
    expect(it.statusCode).toBe(422);
    const risk = await s.call(sc.dev, "POST", `/api/projects/${sc.projectId}/risks`, { title: "R", probability: 1, impact: 1 });
    expect(risk.statusCode).toBe(422);
    const healthAfter = await req(sc.po, "GET", `/api/projects/${sc.projectId}/health`);
    expect(healthAfter.computed.computedAt).toBe(healthBefore.computed.computedAt);
    // Fora do painel (só projetos ativos).
    expect((await dashboard(sc.pmo)).projects.map((p) => p.id)).not.toContain(sc.projectId);
  });

  test("§3 projeto cancelado é somente leitura: governança, equipe, saúde declarada, sprint, Product Goal, DoD e impedimentos", async () => {
    const sc = await scr.scrumScenario();
    await req(sc.po, "POST", `${sc.base}/cancel`, { reason: "Patrocinador cortou o orçamento" });
    const attempts: [Ck, "POST" | "PATCH", string, unknown][] = [
      [sc.dev, "POST", `/api/projects/${sc.projectId}/lessons`, { situation: "s", impact: "i", recommendation: "r" }],
      [sc.pmo, "POST", `/api/projects/${sc.projectId}/members`, { personId: sc.outsiderU.personId, role: "developer" }],
      [sc.pmo, "POST", `/api/projects/${sc.projectId}/health/declared`, { level: "red", reason: "Projeto cancelado pelo patrocinador" }],
      [sc.po, "POST", `/api/projects/${sc.projectId}/health/declared`, { level: "red", reason: "Projeto cancelado pelo patrocinador" }],
      [sc.dev, "POST", `${sc.base}/sprints`, undefined],
      [sc.po, "POST", `${sc.base}/product-goals`, { text: "Novo objetivo" }],
      [sc.sm, "POST", `${sc.base}/dod`, { criteria: ["Revisado"] }],
      [sc.dev, "POST", `${sc.base}/impediments`, { title: "Sem acesso" }],
    ];
    for (const [ck, method, url, body] of attempts) {
      const r = await s.call(ck, method, url, body);
      expect(r.statusCode, `${url}: ${r.body}`).toBe(422);
    }
    const members = await req(sc.pmo, "GET", `/api/projects/${sc.projectId}/members`);
    const dev = members.find((m: { personId: string }) => m.personId === sc.devU.personId);
    expect((await s.call(sc.pmo, "PATCH", `/api/projects/${sc.projectId}/members/${dev.id}`, { allocationPct: 50 })).statusCode).toBe(422);
    expect((await s.call(sc.pmo, "DELETE", `/api/projects/${sc.projectId}/members/${dev.id}`)).statusCode).toBe(422);
    expect((await dashboard(sc.pmo)).projects.map((p) => p.id)).not.toContain(sc.projectId);
  });
});
