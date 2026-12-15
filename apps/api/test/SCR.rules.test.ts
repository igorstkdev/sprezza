// Regras do Scrum — fatia 6 (docs/spec/03-projeto-scrum.md §3.5): SCR-01 a 21.
// Decisões do Igor de 07/12/2026 em docs/progresso.md.
import { describe, expect, test } from "vitest";
import { setupSuite } from "./helpers.js";
import { scrFixtures } from "./scr-fixtures.js";

const s = await setupSuite();
const { orgToday, req, scrumScenario, publishDod, refinedItem, plannedSprint, startSprint, finishItem, review, retro } = scrFixtures(s);

function expectRule(r: { statusCode: number; json: () => { code: string; missing: string[] } }, status: number, code: string) {
  expect(r.statusCode, JSON.stringify(r.json())).toBe(status);
  expect(r.json().code).toBe(code);
  return r.json();
}

describe("SCR — papéis e criação (§3.1)", () => {
  test("SCR-01 criar projeto Scrum sem PO, sem SM ou com a mesma pessoa nos dois papéis é recusado", async () => {
    const org = await s.newOrg(["pmo", "contributor", "contributor"]);
    const [pmoU, aU, bU] = org.list as [(typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0]];
    const pmo = await s.login(pmoU);
    const base = { code: `S1-${org.tag}`, name: "Portal", type: "scrum" };
    const noPo = expectRule(await s.call(pmo, "POST", "/api/projects", { ...base, scrumMasterPersonId: bU.personId }), 422, "SCR-01");
    expect(noPo.missing).toContain("Product Owner");
    const noSm = expectRule(await s.call(pmo, "POST", "/api/projects", { ...base, productOwnerPersonId: aU.personId }), 422, "SCR-01");
    expect(noSm.missing).toContain("Scrum Master");
    expectRule(
      await s.call(pmo, "POST", "/api/projects", { ...base, productOwnerPersonId: aU.personId, scrumMasterPersonId: aU.personId }),
      422,
      "SCR-01",
    );
    const { rows } = await s.ownerQuery(org.orgId, "select count(*)::int as n from project");
    expect(rows[0]!.n).toBe(0);
  });

  test("SCR-01 um segundo PO ou SM pela tela de Membros é recusado; criação grava os papéis", async () => {
    const sc = await scrumScenario();
    const ov = await req(sc.dev, "GET", sc.base);
    expect(ov.productOwner.personId).toBe(sc.poU.personId);
    expect(ov.scrumMaster.personId).toBe(sc.smU.personId);
    expect(ov.developers.map((d: { personId: string }) => d.personId).sort()).toEqual(
      [sc.devU.personId, sc.dev2U.personId, sc.viewerU.personId].sort(),
    );
    for (const role of ["product_owner", "scrum_master"]) {
      const r = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/members`, { personId: sc.outsiderU.personId, role });
      expectRule(r, 422, "SCR-01");
    }
    // Decisão do Igor (07/12/2026): PO e SM não acumulam o papel de Developer.
    const r = await s.call(sc.pmo, "POST", `/api/projects/${sc.projectId}/members`, { personId: sc.poU.personId, role: "developer" });
    expect(r.statusCode).toBe(422);
  });

  test("SCR-01 troca de PO só pelo PMO, com motivo, auditada", async () => {
    const sc = await scrumScenario();
    const body = { productOwnerPersonId: sc.outsiderU.personId, reason: "Product Owner mudou de área" };
    expect((await s.call(sc.mgr, "POST", `${sc.base}/roles`, body)).statusCode).toBe(403);
    expect((await s.call(sc.pmo, "POST", `${sc.base}/roles`, { ...body, reason: "curto" })).statusCode).toBe(422);
    expectRule(await s.call(sc.pmo, "POST", `${sc.base}/roles`, { productOwnerPersonId: sc.smU.personId, reason: body.reason }), 422, "SCR-01");
    await req(sc.pmo, "POST", `${sc.base}/roles`, body);
    const ov = await req(sc.pmo, "GET", sc.base);
    expect(ov.productOwner.personId).toBe(sc.outsiderU.personId);
    const { rows } = await s.ownerQuery(
      sc.orgId,
      "select count(*)::int as n from audit_log where entity_type = 'agile_scope' and action = 'method_action'",
    );
    expect(rows[0]!.n).toBeGreaterThan(0);
    // O antigo PO perdeu o papel (e deixou de ser membro): não reordena mais.
    const it = await refinedItem({ ...sc, po: await s.login(sc.outsiderU) }, "Busca");
    expect((await s.call(sc.po, "POST", `${sc.base}/backlog/${it}/move`, { afterItemId: null })).statusCode).toBe(403);
  });

  test("§3.1 Scrum Team acima de 10 pessoas gera alerta, sem bloquear", async () => {
    const roles = ["pmo", ...Array.from({ length: 11 }, () => "contributor" as const)] as const;
    const org = await s.newOrg([...roles]);
    const [pmoU, poU, smU, ...devs] = org.list;
    const pmo = await s.login(pmoU!);
    const r = await s.call(pmo, "POST", "/api/projects", {
      code: `ST-${org.tag}`, name: "Time grande", type: "scrum",
      productOwnerPersonId: poU!.personId, scrumMasterPersonId: smU!.personId,
      developerPersonIds: devs.map((d) => d.personId),
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().warnings.map((w: { code: string }) => w.code)).toContain("SCR-TEAM");
    const { rows } = await s.ownerQuery(org.orgId, "select count(*)::int as n from alert where rule_code = 'SCR-TEAM' and resolved_at is null and org_id = $1", [org.orgId]);
    expect(rows[0]!.n).toBe(1);
  });
});

describe("SCR — Product Goal, backlog e DoD (§3.2)", () => {
  test("SCR-09 só o PO reordena o Product Backlog e define o Product Goal", async () => {
    const sc = await scrumScenario();
    const a = await refinedItem(sc, "Login");
    const b = await refinedItem(sc, "Abrir chamado");
    for (const ck of [sc.dev, sc.sm, sc.pmo]) {
      expectRule(await s.call(ck, "POST", `${sc.base}/backlog/${b}/move`, { afterItemId: null }), 403, "SCR-09");
      expectRule(await s.call(ck, "POST", `${sc.base}/product-goals`, { text: "Atendimento 100% digital" }), 403, "SCR-09");
    }
    await req(sc.po, "POST", `${sc.base}/backlog/${b}/move`, { afterItemId: null });
    const list = await req(sc.dev, "GET", `${sc.base}/backlog`);
    expect(list.map((i: { id: string }) => i.id).slice(0, 2)).toEqual([b, a]);
    await req(sc.po, "POST", `${sc.base}/product-goals`, { text: "Atendimento 100% digital" }, 201);
  });

  test("SCR-21 segundo Product Goal ativo é recusado; depois de alcançado, outro pode ser definido", async () => {
    const sc = await scrumScenario();
    const g = await req(sc.po, "POST", `${sc.base}/product-goals`, { text: "Atendimento 100% digital" }, 201);
    expectRule(await s.call(sc.po, "POST", `${sc.base}/product-goals`, { text: "Outro" }), 422, "SCR-21");
    expectRule(await s.call(sc.dev, "POST", `${sc.base}/product-goals/${g.id}/close`, { outcome: "achieved" }), 403, "SCR-09");
    await req(sc.po, "POST", `${sc.base}/product-goals/${g.id}/close`, { outcome: "achieved" });
    await req(sc.po, "POST", `${sc.base}/product-goals`, { text: "Autoatendimento no app" }, 201);
    // O banco também segura (índice único parcial).
    await expect(
      s.ownerQuery(sc.orgId, "insert into product_goal (agile_scope_id, text) select agile_scope_id, 'x' from product_goal limit 1"),
    ).rejects.toThrow();
  });

  test("Backlog: Developers criam; só o PO refina e descarta (decisão do Igor)", async () => {
    const sc = await scrumScenario();
    const it = await req(sc.dev, "POST", `${sc.base}/backlog`, { title: "Busca", kind: "story", estimate: 5 }, 201);
    expect(it.status).toBe("new");
    expect(it.code).toBe("ITM-001");
    expect((await s.call(sc.dev, "POST", `${sc.base}/backlog/${it.id}/refine`)).statusCode).toBe(403);
    expect((await s.call(sc.sm, "POST", `${sc.base}/backlog/${it.id}/discard`)).statusCode).toBe(403);
    expect((await s.call(sc.viewer, "POST", `${sc.base}/backlog`, { title: "Leitor" })).statusCode).toBe(403);
    expect((await s.call(sc.outsider, "GET", `${sc.base}/backlog`)).statusCode).toBe(403);
    const r = await req(sc.po, "POST", `${sc.base}/backlog/${it.id}/refine`);
    expect(r.status).toBe("refined");
    // Estimativa fora da sequência configurada é recusada.
    expect((await s.call(sc.dev, "POST", `${sc.base}/backlog`, { title: "X", estimate: 4 })).statusCode).toBe(422);
  });

  test("SCR-02 abrir Planning sem DoD vigente é recusado", async () => {
    const sc = await scrumScenario();
    const r = expectRule(await s.call(sc.dev, "POST", `${sc.base}/sprints`), 422, "SCR-02");
    expect(r.missing[0]).toMatch(/Definition of Done/);
    expect((await s.call(sc.dev, "POST", `${sc.base}/dod`, { criteria: ["Revisado"] })).statusCode).toBe(403);
    await publishDod(sc);
    await req(sc.dev, "POST", `${sc.base}/sprints`, undefined, 201);
  });

  test("DoD: nova versão vira a vigente; versão publicada é imutável no banco", async () => {
    const sc = await scrumScenario();
    await publishDod(sc, ["Revisado"]);
    await req(sc.po, "POST", `${sc.base}/dod`, { criteria: ["Revisado", "Documentado"] }, 201);
    const dod = await req(sc.dev, "GET", `${sc.base}/dod`);
    expect(dod.current.version).toBe(2);
    expect(dod.versions).toHaveLength(2);
    await expect(s.ownerQuery(sc.orgId, "update definition_of_done set criteria = '[]'")).rejects.toThrow();
    // Critério removido não empresta o id a um critério novo (a marcação antiga não vale para ele).
    await req(sc.po, "POST", `${sc.base}/dod`, { criteria: ["Revisado"] }, 201);
    const v4 = await req(sc.po, "POST", `${sc.base}/dod`, { criteria: ["Revisado", "Homologado"] }, 201);
    const v2 = dod.versions.find((v: { version: number }) => v.version === 2);
    const used = new Set(v2.criteria.map((c: { id: string }) => c.id));
    const homologado = v4.criteria.find((c: { text: string }) => c.text === "Homologado");
    expect(used.has(homologado.id)).toBe(false);
  });
});

describe("SCR — sprint e eventos (§3.3, §3.4)", () => {
  test("SCR-03 iniciar sem Sprint Goal, sem item ou sem plano é recusado", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const sp = await req(sc.dev, "POST", `${sc.base}/sprints`, undefined, 201);
    const today = await orgToday(sc.orgId);
    const r = expectRule(
      await s.call(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/start`, { heldOn: today, durationMinutes: 60 }),
      422,
      "SCR-03",
    );
    expect(r.missing).toEqual(["Sprint Goal", "Ao menos 1 item selecionado", "Plano da sprint"]);
    await req(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, { goal: "Abrir chamado" });
    const it = await refinedItem(sc, "Formulário");
    await req(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: it }, 201);
    const r2 = expectRule(
      await s.call(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/start`, { heldOn: today, durationMinutes: 60 }),
      422,
      "SCR-03",
    );
    expect(r2.missing).toEqual(["Plano da sprint"]);
    // Item ainda Novo não entra na Planning.
    const novo = await req(sc.dev, "POST", `${sc.base}/backlog`, { title: "Não refinado" }, 201);
    expect((await s.call(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: novo.id })).statusCode).toBe(422);
    await req(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, { plan: "Formulário e API" });
    // O PMO não faz transição de método (decisão do Igor).
    expect((await s.call(sc.pmo, "POST", `${sc.base}/sprints/${sp.id}/start`, { heldOn: today, durationMinutes: 60 })).statusCode).toBe(403);
    const ok = await req(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/start`, { heldOn: today, durationMinutes: 60 });
    expect(ok.sprint.state).toBe("active");
  });

  test("SCR-04 segunda sprint simultânea é recusada (serviço e banco)", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const sp = await plannedSprint(sc, [await refinedItem(sc, "A")], { endOffset: 5 });
    expectRule(await s.call(sc.dev, "POST", `${sc.base}/sprints`), 422, "SCR-04");
    await startSprint(sc, sp.id);
    expectRule(await s.call(sc.dev, "POST", `${sc.base}/sprints`), 422, "SCR-04");
    await expect(
      s.ownerQuery(
        sc.orgId,
        "insert into sprint (agile_scope_id, number, start_date, end_date, state) select agile_scope_id, 99, start_date, end_date, 'active' from sprint limit 1",
      ),
    ).rejects.toThrow();
  });

  test("SCR-05 sprint acima de 1 mês é recusada; término da sprint ativa não muda", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const sp = await req(sc.dev, "POST", `${sc.base}/sprints`, undefined, 201);
    const start = await orgToday(sc.orgId);
    const tooFar = await orgToday(sc.orgId, 40);
    expectRule(await s.call(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, { startDate: start, endDate: tooFar }), 422, "SCR-05");
    await req(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, {
      goal: "G", plan: "P", startDate: start, endDate: await orgToday(sc.orgId, 13),
    });
    await req(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: await refinedItem(sc, "A") }, 201);
    await startSprint(sc, sp.id);
    expectRule(
      await s.call(sc.po, "PATCH", `${sc.base}/sprints/${sp.id}`, { endDate: await orgToday(sc.orgId, 20) }),
      422,
      "SCR-05",
    );
    await expect(s.ownerQuery(sc.orgId, "update sprint set end_date = end_date + 1 where id = $1", [sp.id])).rejects.toThrow();
  });

  test("SCR-06 Sprint Goal não é editado após o início", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const sp = await plannedSprint(sc, [await refinedItem(sc, "A")], { endOffset: 5 });
    await startSprint(sc, sp.id);
    expectRule(await s.call(sc.po, "PATCH", `${sc.base}/sprints/${sp.id}`, { goal: "Outro goal" }), 422, "SCR-06");
    await expect(s.ownerQuery(sc.orgId, "update sprint set goal = 'x' where id = $1", [sp.id])).rejects.toThrow();
    // O plano pode ser ajustado pelos Developers.
    await req(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, { plan: "Plano revisto na Daily" });
  });

  test("SCR-07 Scrum Master tentando cancelar recebe 403; PO cancela com motivo e os itens não Feitos voltam", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const b = await refinedItem(sc, "B");
    const sp = await plannedSprint(sc, [a, b], { endOffset: 5 });
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    for (const ck of [sc.sm, sc.dev, sc.pmo]) {
      expectRule(await s.call(ck, "POST", `${sc.base}/sprints/${sp.id}/cancel`, { reason: "Mudança de prioridade" }), 403, "SCR-07");
    }
    expectRule(await s.call(sc.po, "POST", `${sc.base}/sprints/${sp.id}/cancel`, { reason: "" }), 422, "SCR-07");
    await req(sc.po, "POST", `${sc.base}/sprints/${sp.id}/cancel`, { reason: "O Sprint Goal ficou obsoleto" });
    const det = await req(sc.dev, "GET", `${sc.base}/sprints/${sp.id}`);
    expect(det.sprint.state).toBe("cancelled");
    expect(det.sprint.cancelReason).toBe("O Sprint Goal ficou obsoleto");
    const items = await req(sc.dev, "GET", `${sc.base}/backlog`);
    const byId = Object.fromEntries(items.map((i: { id: string }) => [i.id, i]));
    expect(byId[a].status).toBe("done");
    expect(byId[b].status).toBe("refined");
    expect(byId[b].returnedCount).toBe(1);
    // Cancelada é final: não abre Review; a próxima Planning é liberada.
    expect((await s.call(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review/open`)).statusCode).toBe(422);
    await req(sc.dev, "POST", `${sc.base}/sprints`, undefined, 201);
    const { rows } = await s.ownerQuery(
      sc.orgId,
      "select count(*)::int as n from audit_log where entity_type = 'sprint' and action = 'method_action'",
    );
    expect(rows[0]!.n).toBeGreaterThan(0);
  });

  test("SCR-08 Developer adicionando item na sprint em andamento é recusado; o PO renegocia com registro", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const sp = await plannedSprint(sc, [await refinedItem(sc, "A")], { endOffset: 5 });
    await startSprint(sc, sp.id);
    const extra = await refinedItem(sc, "Urgente");
    expectRule(await s.call(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: extra }), 403, "SCR-08");
    expectRule(await s.call(sc.po, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: extra }), 422, "SCR-08");
    await req(
      sc.po,
      "POST",
      `${sc.base}/sprints/${sp.id}/items`,
      { backlogItemId: extra, renegotiationNote: "Falha em produção combinada com os Developers" },
      201,
    );
    const { rows } = await s.ownerQuery(
      sc.orgId,
      "select added_mid_sprint, renegotiated_by_po_id from sprint_item where backlog_item_id = $1",
      [extra],
    );
    expect(rows[0]).toEqual({ added_mid_sprint: true, renegotiated_by_po_id: sc.poU.personId });
  });

  test("SCR-10 marcar Feito com critério da DoD pendente é recusado", async () => {
    const sc = await scrumScenario();
    await publishDod(sc, ["Código revisado", "Testes passando"]);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a], { endOffset: 5 });
    await startSprint(sc, sp.id);
    const dod = await req(sc.dev, "GET", `${sc.base}/dod`);
    await req(sc.dev, "POST", `${sc.base}/backlog/${a}/dod-checks`, { checked: [dod.current.criteria[0].id] });
    const r = expectRule(await s.call(sc.dev, "POST", `${sc.base}/backlog/${a}/done`), 422, "SCR-10");
    expect(r.missing).toEqual(["Testes passando"]);
    const done = await finishItem(sc, a);
    expect(done.status).toBe("done");
  });

  test("SCR-19 reabrir item Feito é recusado; defeito vira novo item vinculado", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a], { endOffset: 5 });
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    expectRule(await s.call(sc.dev, "POST", `${sc.base}/backlog/${a}/status`, { status: "in_progress" }), 422, "SCR-19");
    expectRule(await s.call(sc.dev, "POST", `${sc.base}/backlog/${a}/dod-checks`, { checked: [] }), 422, "SCR-19");
    await expect(s.ownerQuery(sc.orgId, "update backlog_item set status = 'in_progress', done_at = null where id = $1", [a])).rejects.toThrow();
    const bug = await req(sc.dev, "POST", `${sc.base}/backlog`, { title: "Erro no envio", kind: "bug", defectOfItemId: a }, 201);
    expect(bug.defectOfItemId).toBe(a);
    expect(bug.status).toBe("new");
    // Decisão do Igor: o defeito pode se ligar a qualquer item, não só a Feito.
    const novo = await req(sc.dev, "POST", `${sc.base}/backlog`, { title: "Ainda aberto" }, 201);
    await req(sc.dev, "POST", `${sc.base}/backlog`, { title: "Falha no rascunho", kind: "bug", defectOfItemId: novo.id }, 201);
  });

  test("SCR-13 abrir Review antes da data de término é recusado; só o SM abre", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const sp = await plannedSprint(sc, [await refinedItem(sc, "A")], { endOffset: 1 });
    await startSprint(sc, sp.id);
    const r = expectRule(await s.call(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review/open`), 422, "SCR-13");
    expect(r.missing[0]).toContain(sp.end.split("-").reverse().join("/"));
    const sc2 = await scrumScenario();
    await publishDod(sc2);
    const sp2 = await plannedSprint(sc2, [await refinedItem(sc2, "A")], { endOffset: 0 });
    await startSprint(sc2, sp2.id);
    expect((await s.call(sc2.po, "POST", `${sc2.base}/sprints/${sp2.id}/review/open`)).statusCode).toBe(403);
    await req(sc2.sm, "POST", `${sc2.base}/sprints/${sp2.id}/review/open`);
  });

  test("SCR-11 item não Feito não pode ser apresentado na Review", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const b = await refinedItem(sc, "B");
    const sp = await plannedSprint(sc, [a, b]);
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review/open`);
    const today = await orgToday(sc.orgId);
    const r = expectRule(
      await s.call(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review`, {
        heldOn: today, durationMinutes: 60, presentedItemIds: [a, b], feedback: "f", backlogAdjustments: "a",
      }),
      422,
      "SCR-11",
    );
    expect(r.missing[0]).toContain("ITM-002");
    // Depois do início da Review nada mais vira Feito.
    expect((await s.call(sc.dev, "POST", `${sc.base}/backlog/${b}/done`)).statusCode).toBe(422);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review`, {
      heldOn: today, durationMinutes: 60, presentedItemIds: [a], feedback: "Gostaram", backlogAdjustments: "Nenhum",
    });
  });

  test("SCR-12 abrir Retro sem Review registrada é recusado", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a]);
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review/open`);
    const r = expectRule(await s.call(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/retro/open`), 422, "SCR-12");
    expect(r.missing).toEqual(["Itens Feitos apresentados", "Feedback das partes interessadas", "Ajustes no Product Backlog"]);
    const today = await orgToday(sc.orgId);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review`, { heldOn: today, durationMinutes: 60, presentedItemIds: [a] });
    const r2 = expectRule(await s.call(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/retro/open`), 422, "SCR-12");
    expect(r2.missing).toEqual(["Feedback das partes interessadas", "Ajustes no Product Backlog"]);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/review`, {
      heldOn: today, durationMinutes: 60, presentedItemIds: [a], feedback: "Ok", backlogAdjustments: "Nenhum",
    });
    expect((await s.call(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/retro/open`)).statusCode).toBe(403);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/retro/open`);
  });

  test("SCR-14 encerrar sem ação de melhoria com responsável é recusado", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a]);
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    await review(sc, sp.id, [a]);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/retro/open`);
    const r = expectRule(await s.call(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/close`), 422, "SCR-14");
    expect(r.missing).toContain("Ao menos 1 ação de melhoria com responsável");
    const today = await orgToday(sc.orgId);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/retro`, {
      heldOn: today, durationMinutes: 60, wentWell: "x", toImprove: "y", actions: [{ description: "Sem dono" }],
    });
    expectRule(await s.call(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/close`), 422, "SCR-14");
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/retro`, {
      heldOn: today, durationMinutes: 60, wentWell: "x", toImprove: "y",
      actions: [{ description: "Dono definido", ownerPersonId: sc.devU.personId }],
    });
    expect((await s.call(sc.po, "POST", `${sc.base}/sprints/${sp.id}/close`)).statusCode).toBe(403);
    const closed = await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/close`);
    expect(closed.sprint.state).toBe("closed");
  });

  test("SCR-15 item não Feito volta ao Product Backlog com marca de retorno e histórico da sprint", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const b = await refinedItem(sc, "B");
    const sp = await plannedSprint(sc, [a, b]);
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    await req(sc.dev, "POST", `${sc.base}/backlog/${b}/status`, { status: "in_progress" });
    await review(sc, sp.id, [a]);
    await retro(sc, sp.id);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/close`);
    const item = await req(sc.dev, "GET", `${sc.base}/backlog/${b}`);
    expect(item.status).toBe("refined");
    expect(item.sprintId).toBeNull();
    expect(item.returnedCount).toBe(1);
    expect(item.history).toEqual([{ sprintId: sp.id, sprintNumber: 1, outcome: "returned", addedMidSprint: false }]);
    const done = await req(sc.dev, "GET", `${sc.base}/backlog/${a}`);
    expect(done.history[0].outcome).toBe("done");
  });

  test("SCR-16 abrir Planning com sprint em Retro é recusado", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a]);
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    await review(sc, sp.id, [a]);
    expectRule(await s.call(sc.dev, "POST", `${sc.base}/sprints`), 422, "SCR-16");
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/retro/open`);
    const r = expectRule(await s.call(sc.dev, "POST", `${sc.base}/sprints`), 422, "SCR-16");
    expect(r.missing[0]).toContain("Sprint 1");
  });

  test("SCR-17 Planning sem ação de melhoria da Retro anterior exibe alerta", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a], { endOffset: -14 });
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    await review(sc, sp.id, [a]);
    await retro(sc, sp.id, [{ description: "Automatizar o deploy" }]);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/close`);

    const b = await refinedItem(sc, "B");
    const sp2 = await plannedSprint(sc, [b], { endOffset: 0 });
    const det = await req(sc.dev, "GET", `${sc.base}/sprints/${sp2.id}`);
    expect(det.previousRetroActions.map((x: { description: string }) => x.description)).toEqual(["Automatizar o deploy"]);
    expect(det.warnings.map((w: { code: string }) => w.code)).toContain("SCR-17");
    const started = await startSprint(sc, sp2.id);
    expect(started.warnings.map((w: { code: string }) => w.code)).toContain("SCR-17");
    const { rows } = await s.ownerQuery(sc.orgId, "select count(*)::int as n from alert where rule_code = 'SCR-17' and entity_id = $1", [sp2.id]);
    expect(rows[0]!.n).toBe(1);
  });

  test("SCR-17 ação da Retro ligada a item do Sprint Backlog não gera alerta", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a], { endOffset: -14 });
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    await review(sc, sp.id, [a]);
    await retro(sc, sp.id, [{ description: "Automatizar o deploy" }]);
    await req(sc.sm, "POST", `${sc.base}/sprints/${sp.id}/close`);
    const imp = await refinedItem(sc, "Pipeline de deploy");
    const sp2 = await plannedSprint(sc, [imp]);
    const det = await req(sc.dev, "GET", `${sc.base}/sprints/${sp2.id}`);
    await req(sc.dev, "POST", `${sc.base}/retro-actions/${det.previousRetroActions[0].id}/link`, { backlogItemId: imp });
    const det2 = await req(sc.dev, "GET", `${sc.base}/sprints/${sp2.id}`);
    expect(det2.warnings).toEqual([]);
    const started = await startSprint(sc, sp2.id);
    expect(started.warnings.map((w: { code: string }) => w.code)).not.toContain("SCR-17");
  });

  test("SCR-18 impedimento aberto aparece no painel da sprint e na Review até ser resolvido", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await plannedSprint(sc, [a]);
    await startSprint(sc, sp.id);
    const imp = await req(sc.dev, "POST", `${sc.base}/impediments`, {
      title: "Ambiente de homologação fora do ar", sprintId: sp.id, backlogItemId: a,
    }, 201);
    expect(imp.kind).toBe("impediment");
    // Sem sprint informada, entra na sprint aberta.
    const resolved = await req(sc.dev, "POST", `${sc.base}/impediments`, { title: "Acesso ao repositório" }, 201);
    expect(resolved.sprintId).toBe(sp.id);
    // Decisão do Igor: só o SM resolve ou fecha.
    for (const ck of [sc.dev, sc.po, sc.pmo]) {
      expect((await s.call(ck, "PATCH", `${sc.base}/impediments/${resolved.id}`, { status: "resolved" })).statusCode).toBe(403);
    }
    await req(sc.dev, "PATCH", `${sc.base}/impediments/${resolved.id}`, { status: "in_progress" });
    await req(sc.sm, "PATCH", `${sc.base}/impediments/${resolved.id}`, { status: "resolved", resolution: "Acesso liberado" });
    const det = await req(sc.dev, "GET", `${sc.base}/sprints/${sp.id}`);
    expect(det.impediments.filter((i: { status: string }) => i.status !== "resolved").map((i: { id: string }) => i.id)).toEqual([imp.id]);
    await finishItem(sc, a);
    await review(sc, sp.id, [a]);
    const det2 = await req(sc.dev, "GET", `${sc.base}/sprints/${sp.id}`);
    const rev = det2.events.find((e: { kind: string }) => e.kind === "review");
    expect(rev.data.openImpediments.map((i: { id: string }) => i.id)).toEqual([imp.id]);
    expect(det2.openImpediments.map((i: { id: string }) => i.id)).toEqual([imp.id]);
  });

  test("SCR-20 Retro registrada com 4 h numa sprint de 1 mês gera alerta; limites proporcionais", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const sp = await req(sc.dev, "POST", `${sc.base}/sprints`, undefined, 201);
    await req(sc.dev, "PATCH", `${sc.base}/sprints/${sp.id}`, {
      goal: "G", plan: "P", startDate: await orgToday(sc.orgId, -29), endDate: await orgToday(sc.orgId),
    });
    await req(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/items`, { backlogItemId: a }, 201);
    // 1 mês (30 dias): Planning de 8 h está no limite, sem alerta.
    const st = await startSprint(sc, sp.id, 480);
    expect(st.warnings.filter((w: { code: string }) => w.code === "SCR-20")).toEqual([]);
    const today = await orgToday(sc.orgId);
    const daily = await req(sc.dev, "POST", `${sc.base}/sprints/${sp.id}/dailies`, { heldOn: today, durationMinutes: 20 }, 201);
    expect(daily.warnings.map((w: { code: string }) => w.code)).toEqual(["SCR-20"]);
    await finishItem(sc, a);
    await review(sc, sp.id, [a], 240);
    const r = await retro(sc, sp.id, undefined, 240);
    expect(r.warnings.map((w: { code: string }) => w.code)).toEqual(["SCR-20"]);
    expect(r.warnings[0].message).toMatch(/3 h/);
    const { rows } = await s.ownerQuery(sc.orgId, "select count(*)::int as n from alert where rule_code = 'SCR-20' and org_id = $1", [sc.orgId]);
    expect(rows[0]!.n).toBe(2);

    // Sprint de 2 semanas: Planning de 4 h passa do limite proporcional (3 h 44).
    const sc2 = await scrumScenario();
    await publishDod(sc2);
    const sp2 = await plannedSprint(sc2, [await refinedItem(sc2, "A")]);
    const st2 = await startSprint(sc2, sp2.id, 240);
    expect(st2.warnings.map((w: { code: string }) => w.code)).toEqual(["SCR-20"]);
    expect(st2.warnings[0].message).toMatch(/3 h 44/);
  });
});

describe("SCR — horas, burndown e fluxo completo", () => {
  test("Horas no Scrum só em item da sprint em andamento (decisão do Igor)", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A");
    const fora = await refinedItem(sc, "Fora da sprint");
    const sp = await plannedSprint(sc, [a]);
    const today = await orgToday(sc.orgId);
    const entry = { projectId: sc.projectId, workDate: today, hours: 2 };
    expect((await s.call(sc.dev, "POST", "/api/time-entries", { ...entry, backlogItemId: a })).statusCode).toBe(422);
    await startSprint(sc, sp.id);
    expect((await s.call(sc.dev, "POST", "/api/time-entries", { ...entry, backlogItemId: fora })).statusCode).toBe(422);
    expect((await s.call(sc.dev, "POST", "/api/time-entries", { ...entry, backlogItemId: a })).statusCode).toBe(201);
    expect((await s.call(sc.dev, "POST", "/api/time-entries", { ...entry })).statusCode).toBe(422);
  });

  test("Burndown da sprint calculado no servidor (pontos restantes por dia)", async () => {
    const sc = await scrumScenario();
    await publishDod(sc);
    const a = await refinedItem(sc, "A", 3);
    const b = await refinedItem(sc, "B", 5);
    const sp = await plannedSprint(sc, [a, b]);
    await startSprint(sc, sp.id);
    await finishItem(sc, a);
    const bd = await req(sc.dev, "GET", `${sc.base}/sprints/${sp.id}/burndown`);
    expect(bd.unit).toBe("points");
    expect(bd.days).toHaveLength(14);
    expect(bd.days[0]).toMatchObject({ date: sp.start, ideal: 8 });
    expect(bd.days[13]).toMatchObject({ date: sp.end, ideal: 0, remaining: 5 });
  });

  test("Fluxo completo de 2 sprints passa sem atalho", async () => {
    const sc = await scrumScenario();
    await req(sc.po, "POST", `${sc.base}/product-goals`, { text: "Atendimento 100% digital" }, 201);
    await publishDod(sc);
    const a = await refinedItem(sc, "Formulário de chamado", 3);
    const b = await refinedItem(sc, "Notificação por e-mail", 5);
    const c = await refinedItem(sc, "Busca de chamados", 8);

    // Sprint 1: A feito, B fica pela metade e volta.
    const s1 = await plannedSprint(sc, [a, b], { endOffset: -14 });
    await startSprint(sc, s1.id);
    await req(sc.dev, "POST", `${sc.base}/sprints/${s1.id}/dailies`, { heldOn: await orgToday(sc.orgId, -20), durationMinutes: 15 }, 201);
    await finishItem(sc, a);
    await req(sc.dev, "POST", `${sc.base}/backlog/${b}/status`, { status: "in_progress" });
    await review(sc, s1.id, [a]);
    await retro(sc, s1.id, [{ description: "Quebrar histórias maiores que 5 pontos" }]);
    await req(sc.sm, "POST", `${sc.base}/sprints/${s1.id}/close`);

    // Sprint 2: B volta (já Refinado), C entra; a ação da Retro vira item ligado.
    const melhoria = await refinedItem(sc, "Quebrar a busca em duas histórias", 1);
    const s2 = await plannedSprint(sc, [b, c, melhoria], { endOffset: 0 });
    const det = await req(sc.dev, "GET", `${sc.base}/sprints/${s2.id}`);
    expect(det.sprint.number).toBe(2);
    await req(sc.dev, "POST", `${sc.base}/retro-actions/${det.previousRetroActions[0].id}/link`, { backlogItemId: melhoria });
    const st = await startSprint(sc, s2.id);
    expect(st.warnings).toEqual([]);
    for (const it of [b, c, melhoria]) await finishItem(sc, it);
    await review(sc, s2.id, [b, c, melhoria]);
    await retro(sc, s2.id);
    await req(sc.sm, "POST", `${sc.base}/sprints/${s2.id}/close`);

    const sprints = await req(sc.dev, "GET", `${sc.base}/sprints`);
    expect(sprints.map((x: { number: number; state: string }) => [x.number, x.state])).toEqual([[2, "closed"], [1, "closed"]]);
    const items = await req(sc.dev, "GET", `${sc.base}/backlog`);
    expect(items.every((i: { status: string }) => i.status === "done")).toBe(true);
    // Relatório da sprint encerrada (pedido do Igor, 14/12/2026): calculado dos registros.
    const r1 = await req(sc.dev, "GET", `${sc.base}/sprints/${s1.id}/report`);
    expect(r1).toMatchObject({
      number: 1, state: "closed", unit: "points",
      committed: { items: 2, value: 8 }, done: { items: 1, value: 3 }, returned: { items: 1, value: 5 },
      velocity: 3, previousAverage: null, dailies: 1, retroActions: { open: 1, done: 0 },
    });
    // O item A ficou Feito depois do término (a sprint terminou há 14 dias): conta na velocity,
    // não no compromisso, igual ao burndown, que termina com os 8 pontos em aberto.
    expect(r1.doneLate).toEqual({ items: 1, value: 3 });
    expect(r1.commitmentRate).toBe(0);
    expect(r1.remainingAtEnd).toBe(8);
    expect(r1.review.feedback).toBeTruthy();
    const r2 = await req(sc.dev, "GET", `${sc.base}/sprints/${s2.id}/report`);
    expect(r2).toMatchObject({ committed: { items: 3, value: 14 }, done: { value: 14 }, velocity: 14, previousAverage: 3, commitmentRate: 1 });
    expect((await req(sc.dev, "GET", `${sc.base}/backlog/${b}`)).history.map((h: { outcome: string }) => h.outcome)).toEqual([
      "returned",
      "done",
    ]);
    // Nenhum atalho: a sequência foi registrada como eventos.
    const { rows } = await s.ownerQuery(
      sc.orgId,
      "select kind::text, count(*)::int as n from sprint_event where org_id = $1 group by kind order by kind",
      [sc.orgId],
    );
    expect(rows).toEqual([
      { kind: "daily", n: 1 },
      { kind: "planning", n: 2 },
      { kind: "retro", n: 2 },
      { kind: "review", n: 2 },
    ]);
  });
});
