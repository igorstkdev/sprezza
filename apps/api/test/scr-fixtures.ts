// Cenários do Scrum (fatia 6): projeto com PO, SM, dois Developers, alguém de
// fora, um Leitor membro, PMO e Gestor; DoD, itens refinados e sprints.
import { expect } from "vitest";
import { createRateCard } from "../src/db/seed.js";
import type { setupSuite } from "./helpers.js";

type Suite = Awaited<ReturnType<typeof setupSuite>>;
type Ck = string;

export function scrFixtures(s: Suite) {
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

  /** Projeto Scrum criado pelo Gestor (PO, SM e dois Developers; o Leitor entra como Developer). */
  async function scrumScenario(opts: { sprintLengthDays?: number; estimation?: "none" | "points" | "hours" } = {}) {
    const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "contributor", "contributor", "contributor", "viewer"]);
    const [pmoU, mgrU, poU, smU, devU, dev2U, outsiderU, viewerU] = org.list as [
      (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
      (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    ];
    for (const u of org.list) {
      await createRateCard(s.owner, org.orgId, { personId: u.personId, hourlyRate: 100, validFrom: "2020-01-01" });
    }
    const mgr = await s.login(mgrU);
    const created = await s.call(mgr, "POST", "/api/projects", {
      code: `S-${org.tag}`,
      name: "Portal do cliente",
      type: "scrum",
      productOwnerPersonId: poU.personId,
      scrumMasterPersonId: smU.personId,
      developerPersonIds: [devU.personId, dev2U.personId, viewerU.personId],
      sprintLengthDays: opts.sprintLengthDays ?? 14,
      estimation: opts.estimation ?? "points",
    });
    expect(created.statusCode, created.body).toBe(201);
    const projectId: string = created.json().id;
    const base = `/api/projects/${projectId}/scrum`;
    return {
      ...org, projectId, base, pmoU, mgrU, poU, smU, devU, dev2U, outsiderU, viewerU, mgr,
      pmo: await s.login(pmoU),
      po: await s.login(poU),
      sm: await s.login(smU),
      dev: await s.login(devU),
      dev2: await s.login(dev2U),
      outsider: await s.login(outsiderU),
      viewer: await s.login(viewerU),
    };
  }
  type Sc = Awaited<ReturnType<typeof scrumScenario>>;

  async function publishDod(sc: Sc, criteria = ["Código revisado", "Testes passando"]) {
    return req(sc.sm, "POST", `${sc.base}/dod`, { criteria }, 201);
  }

  /** Item criado por um Developer e refinado pelo PO. */
  async function refinedItem(sc: Sc, title: string, estimate = 3) {
    const it = await req(sc.dev, "POST", `${sc.base}/backlog`, { title, kind: "story", estimate }, 201);
    await req(sc.po, "POST", `${sc.base}/backlog/${it.id}/refine`);
    return it.id as string;
  }

  /**
   * Abre a Planning com término em `endOffset` dias a partir de hoje (0 = a
   * Review já pode abrir hoje), seleciona os itens e registra goal e plano.
   */
  async function plannedSprint(sc: Sc, itemIds: string[], opts: { endOffset?: number; goal?: string } = {}) {
    const endOffset = opts.endOffset ?? 0;
    const sp = await req(sc.dev, "POST", `${sc.base}/sprints`, undefined, 201);
    const start = await orgToday(sc.orgId, endOffset - 13);
    const end = await orgToday(sc.orgId, endOffset);
    await req(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, {
      goal: opts.goal ?? "Cliente consegue abrir chamado pelo portal",
      plan: "Formulário, API e notificação",
      startDate: start,
      endDate: end,
    });
    for (const id of itemIds) await req(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: id }, 201);
    return { id: sp.id as string, start, end };
  }

  async function startSprint(sc: Sc, sprintId: string, durationMinutes = 120) {
    const today = await orgToday(sc.orgId);
    return req(sc.sm, "POST", `${sc.base}/sprints/${sprintId}/start`, { heldOn: today, durationMinutes });
  }

  /** Marca toda a DoD vigente no item e o move para Feito. */
  async function finishItem(sc: Sc, itemId: string) {
    const dod = await req(sc.dev, "GET", `${sc.base}/dod`);
    const ids = (dod.current.criteria as { id: string }[]).map((c) => c.id);
    await req(sc.dev, "POST", `${sc.base}/backlog/${itemId}/status`, { status: "in_progress" });
    await req(sc.dev, "POST", `${sc.base}/backlog/${itemId}/dod-checks`, { checked: ids });
    return req(sc.dev, "POST", `${sc.base}/backlog/${itemId}/done`);
  }

  async function review(sc: Sc, sprintId: string, presented: string[], durationMinutes = 90) {
    const today = await orgToday(sc.orgId);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sprintId}/review/open`);
    return req(sc.sm, "POST", `${sc.base}/sprints/${sprintId}/review`, {
      heldOn: today,
      durationMinutes,
      presentedItemIds: presented,
      feedback: "Clientes pediram anexo no chamado",
      backlogAdjustments: "Novo item de anexo; prioridade da busca subiu",
    });
  }

  async function retro(sc: Sc, sprintId: string, actions = [{ description: "Revisar PRs no mesmo dia" }], durationMinutes = 60) {
    const today = await orgToday(sc.orgId);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sprintId}/retro/open`);
    return req(sc.sm, "POST", `${sc.base}/sprints/${sprintId}/retro`, {
      heldOn: today,
      durationMinutes,
      wentWell: "Pareamento no formulário",
      toImprove: "PRs parados",
      actions: actions.map((a) => ({ ownerPersonId: sc.devU.personId, ...a })),
    });
  }

  return { orgToday, req, scrumScenario, publishDod, refinedItem, plannedSprint, startSprint, finishItem, review, retro };
}
