// Cenários do Híbrido (fatia 7): projeto Tradicional com um pacote ágil.
// EAP: Fase → Entrega → Pacote Q (preditivo, tarefa A) e Pacote P (ágil, tarefa-bloco);
// A → bloco de P (fim-início). Time do pacote P: PO, SM e um Developer.
import { expect } from "vitest";
import { createRateCard } from "../src/db/seed.js";
import type { setupSuite } from "./helpers.js";

type Suite = Awaited<ReturnType<typeof setupSuite>>;
type Ck = string;

export const BLOCK = { durationDays: 10, plannedHours: 100, plannedCost: 10000 };

export function hibFixtures(s: Suite) {
  const FULL_CHARTER = {
    objective: "Novo portal de autoatendimento",
    justification: "Reduzir chamados no call center",
    macroScope: "Infraestrutura e portal",
    outOfScope: "Aplicativo móvel",
    assumptions: "Equipe dedicada",
    constraints: "Orçamento do ano",
    keyMilestones: [{ name: "Portal no ar", date: "2027-06-30" }],
    estimatedBudget: 20000,
    keyStakeholders: "Atendimento e TI",
    successCriteria: "30% dos chamados pelo portal",
  };

  async function orgToday(orgId: string, offsetDays = 0): Promise<string> {
    const { rows } = await s.ownerQuery<{ d: string }>(
      orgId,
      "select ((now() at time zone o.timezone)::date + $1::int)::text as d from organization o where o.id = $2",
      [offsetDays, orgId],
    );
    return rows[0]!.d;
  }

  async function req(ck: Ck, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, body?: unknown, expected = 200) {
    const r = await s.call(ck, method, url, body);
    expect(r.statusCode, `${method} ${url}: ${r.body}`).toBe(expected);
    return r.body ? r.json() : null;
  }

  /** Híbrido no Planejamento, com início hoje; `type` permite o mesmo cenário num Tradicional. */
  async function planningScenario(opts: { type?: "hybrid" | "traditional" } = {}) {
    const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "contributor", "contributor", "contributor", "viewer"]);
    const [pmoU, mgrU, sponsorU, poU, smU, devU, memberU, viewerU] = org.list as [
      (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
      (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    ];
    for (const u of org.list) {
      await createRateCard(s.owner, org.orgId, { personId: u.personId, hourlyRate: 100, validFrom: "2020-01-01" });
    }
    const start = await orgToday(org.orgId);
    const mgr = await s.login(mgrU);
    const created = await s.call(mgr, "POST", "/api/projects", {
      code: `H-${org.tag}`, name: "Portal de autoatendimento", type: opts.type ?? "hybrid", startDate: start,
      sponsorPersonId: sponsorU.personId,
    });
    expect(created.statusCode, created.body).toBe(201);
    const projectId: string = created.json().id;
    const base = `/api/projects/${projectId}`;
    for (const u of [poU, smU, devU, memberU, viewerU]) {
      await req(mgr, "POST", `${base}/members`, { personId: u.personId, role: "team_member" }, 201);
    }
    const sponsor = await s.login(sponsorU);
    await req(mgr, "PATCH", `${base}/charter`, FULL_CHARTER);
    await req(sponsor, "POST", `${base}/charter/approve`);
    await req(mgr, "POST", `${base}/phase/advance`);
    return {
      ...org, projectId, base, start, pmoU, mgrU, sponsorU, poU, smU, devU, memberU, viewerU, mgr, sponsor,
      pmo: await s.login(pmoU),
      po: await s.login(poU),
      sm: await s.login(smU),
      dev: await s.login(devU),
      member: await s.login(memberU),
      viewer: await s.login(viewerU),
    };
  }
  type Sc = Awaited<ReturnType<typeof planningScenario>>;

  /** EAP com Q (preditivo, tarefa A de 3 dias, R$ 3.000) e P (ágil); A → bloco de P. */
  async function buildPlan(sc: Sc, opts: { agile?: boolean; team?: boolean } = {}) {
    const phase = (await req(sc.mgr, "POST", `${sc.base}/wbs`, { kind: "phase", name: "Portal" }, 201)).id as string;
    const deliverable = (await req(sc.mgr, "POST", `${sc.base}/wbs`, { kind: "deliverable", parentId: phase, name: "Portal no ar" }, 201)).id as string;
    const pkgQ = (await req(sc.mgr, "POST", `${sc.base}/wbs`, {
      kind: "work_package", parentId: deliverable, name: "Infraestrutura",
      responsiblePersonId: sc.memberU.personId, acceptanceCriteria: "Ambiente homologado",
    }, 201)).id as string;
    const pkgP = (await req(sc.mgr, "POST", `${sc.base}/wbs`, {
      kind: "work_package", parentId: deliverable, name: "Portal (ágil)",
      responsiblePersonId: sc.poU.personId, acceptanceCriteria: "Backlog do portal entregue",
    }, 201)).id as string;
    const a = (await req(sc.mgr, "POST", `${sc.base}/schedule/tasks`, {
      wbsNodeId: pkgQ, name: "Provisionar servidores", durationDays: 3, plannedHours: 30, plannedCost: 3000,
      responsiblePersonId: sc.memberU.personId,
    }, 201)).taskId as string;
    let block: string | null = null;
    if (opts.agile ?? true) {
      const m = await req(sc.mgr, "POST", `${sc.base}/wbs/${pkgP}/execution-mode`, { mode: "agile", ...BLOCK }, 200);
      block = m.blockTaskId as string;
      await req(sc.mgr, "POST", `${sc.base}/schedule/dependencies`, { predecessorId: a, successorId: block, type: "fs", lagDays: 0 }, 201);
      if (opts.team ?? true) await setTeam(sc, pkgP);
    }
    return { phase, deliverable, pkgQ, pkgP, a, block: block!, pbase: `${sc.base}/packages/${pkgP}/scrum` };
  }

  function setTeam(sc: Sc, pkg: string, ck: Ck = sc.mgr, extra: Record<string, unknown> = {}) {
    return req(ck, "POST", `${sc.base}/packages/${pkg}/team`, {
      productOwnerPersonId: sc.poU.personId, scrumMasterPersonId: sc.smU.personId, developerPersonIds: [sc.devU.personId], ...extra,
    });
  }

  /** RACI ("A" do patrocinador na entrega) e riscos revisados. */
  async function governance(sc: Sc, deliverable: string) {
    await req(sc.mgr, "POST", `${sc.base}/raci`, { wbsNodeId: deliverable, personId: sc.sponsorU.personId, letter: "a" });
    await req(sc.mgr, "POST", `${sc.base}/raci`, { wbsNodeId: deliverable, personId: sc.memberU.personId, letter: "r" });
    await req(sc.mgr, "POST", `${sc.base}/risks/review`);
  }

  /** Plano completo, DoD do pacote, baseline aprovada e Execução. */
  async function executionScenario() {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await req(sc.sm, "POST", `${plan.pbase}/dod`, { criteria: ["Código revisado", "Testes passando"] }, 201);
    await governance(sc, plan.deliverable);
    await req(sc.sponsor, "POST", `${sc.base}/baseline/approve`);
    const adv = await req(sc.mgr, "POST", `${sc.base}/phase/advance`);
    expect(adv.phase).toBe("execution");
    return { ...sc, ...plan };
  }
  type Ex = Awaited<ReturnType<typeof executionScenario>>;

  async function refinedItem(sc: Ex, title: string, estimate: number) {
    const it = await req(sc.dev, "POST", `${sc.pbase}/backlog`, { title, kind: "story", estimate }, 201);
    await req(sc.po, "POST", `${sc.pbase}/backlog/${it.id}/refine`);
    return { id: it.id as string, code: it.code as string };
  }

  /** Planning com término `endOffset` dias a partir de hoje e duração `days` (corridos). */
  async function plannedSprint(sc: Ex, itemIds: string[], opts: { endOffset?: number; days?: number } = {}) {
    const endOffset = opts.endOffset ?? 0;
    const sp = await req(sc.dev, "POST", `${sc.pbase}/sprints`, undefined, 201);
    const start = await orgToday(sc.orgId, endOffset - (opts.days ?? 14) + 1);
    const end = await orgToday(sc.orgId, endOffset);
    await req(sc.dev, "PATCH", `${sc.pbase}/sprints/${sp.id}`, { goal: "Cliente abre chamado pelo portal", plan: "Formulário e API", startDate: start, endDate: end });
    for (const id of itemIds) await req(sc.dev, "POST", `${sc.pbase}/sprints/${sp.id}/items`, { backlogItemId: id }, 201);
    return { id: sp.id as string, start, end };
  }

  async function startSprint(sc: Ex, sprintId: string) {
    return req(sc.sm, "POST", `${sc.pbase}/sprints/${sprintId}/start`, { heldOn: await orgToday(sc.orgId), durationMinutes: 120 });
  }

  async function finishItem(sc: Ex, itemId: string) {
    const dod = await req(sc.dev, "GET", `${sc.pbase}/dod`);
    const ids = (dod.current.criteria as { id: string }[]).map((c) => c.id);
    await req(sc.dev, "POST", `${sc.pbase}/backlog/${itemId}/status`, { status: "in_progress" });
    await req(sc.dev, "POST", `${sc.pbase}/backlog/${itemId}/dod-checks`, { checked: ids });
    return req(sc.dev, "POST", `${sc.pbase}/backlog/${itemId}/done`);
  }

  async function blockTask(sc: Ex) {
    const sch = await req(sc.mgr, "GET", `${sc.base}/schedule`);
    return (sch.tasks as { id: string }[]).find((t) => t.id === sc.block) as Record<string, unknown>;
  }

  async function crApproved(sc: Ex, operations: unknown[]) {
    const cr = await req(sc.mgr, "POST", `${sc.base}/change-requests`, {
      title: "Mudança do pacote", description: "Ajuste do plano", justification: "Necessidade do negócio", operations,
    }, 201);
    await req(sc.mgr, "POST", `${sc.base}/change-requests/${cr.id}/submit`);
    return req(sc.sponsor, "POST", `${sc.base}/change-requests/${cr.id}/approve`, { note: "De acordo" });
  }

  return {
    orgToday, req, planningScenario, buildPlan, setTeam, governance, executionScenario, refinedItem, plannedSprint,
    startSprint, finishItem, blockTask, crApproved,
  };
}
