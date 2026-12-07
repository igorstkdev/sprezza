// Cenários do Tradicional usados pelos testes das fatias 5a e 5b:
// projeto no Planejamento, EAP completa, governança (RACI e riscos) e Execução.
import { expect } from "vitest";
import { createRateCard } from "../src/db/seed.js";
import type { setupSuite } from "./helpers.js";

type Suite = Awaited<ReturnType<typeof setupSuite>>;

export function trdFixtures(s: Suite) {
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
  return { START, REASON, FULL_CHARTER, orgToday, planningScenario, post, buildPlan, governance, executionScenario, progress };
}
export type TrdScenario = Awaited<ReturnType<ReturnType<typeof trdFixtures>["executionScenario"]>>;
