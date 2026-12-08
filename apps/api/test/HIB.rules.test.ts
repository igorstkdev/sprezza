// Regras do Híbrido (docs/spec/05-hibrido.md), fatia 7. Decisões do Igor de
// 08/12/2026: tarefa-bloco, time por pacote, HIB-05 no aceite da entrega,
// sprints só na Execução, CR `set_execution_mode`, HIB-04 × baseline vigente.
import { describe, expect, test } from "vitest";
import { BLOCK, hibFixtures } from "./hib-fixtures.js";
import { setupSuite } from "./helpers.js";

const s = await setupSuite();
const {
  orgToday, req, planningScenario, buildPlan, executionScenario, refinedItem, plannedSprint, startSprint,
  finishItem, blockTask, crApproved, governance,
} = hibFixtures(s);

describe("HIB-01 execução ágil só em pacote, antes do G2", () => {
  test("HIB-01 marcar uma fase ou entrega como ágil é recusado", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc, { agile: false });
    for (const node of [plan.phase, plan.deliverable]) {
      const r = await s.call(sc.mgr, "POST", `${sc.base}/wbs/${node}/execution-mode`, { mode: "agile", ...BLOCK });
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().code).toBe("HIB-01");
    }
  });

  test("HIB-01 pacote ágil só em projeto Híbrido; só PMO ou Gerente marcam", async () => {
    const sc = await planningScenario({ type: "traditional" });
    const plan = await buildPlan(sc, { agile: false });
    const r = await s.call(sc.mgr, "POST", `${sc.base}/wbs/${plan.pkgP}/execution-mode`, { mode: "agile", ...BLOCK });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-01");

    const h = await planningScenario();
    const hp = await buildPlan(h, { agile: false });
    expect((await s.call(h.member, "POST", `${h.base}/wbs/${hp.pkgP}/execution-mode`, { mode: "agile", ...BLOCK })).statusCode).toBe(403);
    const ok = await req(h.pmo, "POST", `${h.base}/wbs/${hp.pkgP}/execution-mode`, { mode: "agile", ...BLOCK });
    expect(ok.blockTaskId).toBeTruthy();
    const wbs = await req(h.mgr, "GET", `${h.base}/wbs`);
    const node = (wbs.nodes ?? wbs).find((n: { id: string }) => n.id === hp.pkgP);
    expect(node.executionMode).toBe("agile");
  });

  test("HIB-01 desmarcar antes do G2 arquiva a tarefa-bloco; com itens no backlog é recusado", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await req(sc.dev, "POST", `${plan.pbase}/backlog`, { title: "Formulário", kind: "story", estimate: 3 }, 201);
    let r = await s.call(sc.mgr, "POST", `${sc.base}/wbs/${plan.pkgP}/execution-mode`, { mode: "predictive" });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-01");

    const other = await planningScenario();
    const op = await buildPlan(other);
    r = await s.call(other.mgr, "POST", `${other.base}/wbs/${op.pkgP}/execution-mode`, { mode: "predictive" });
    expect(r.statusCode, r.body).toBe(200);
    const sch = await req(other.mgr, "GET", `${other.base}/schedule`);
    expect((sch.tasks as { id: string }[]).some((t) => t.id === op.block)).toBe(false);
  });

  test("HIB-01 depois do G2 mudar o modo fora de change request é recusado", async () => {
    const sc = await executionScenario();
    const r = await s.call(sc.mgr, "POST", `${sc.base}/wbs/${sc.pkgQ}/execution-mode`, { mode: "agile", ...BLOCK });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: "HIB-01" });
    expect(r.json().missing.join(" ")).toMatch(/change request/i);
  });

  test("HIB-01 CR torna ágil um pacote intocado: tarefas canceladas, bloco nasce e entra na baseline nova", async () => {
    const sc = await executionScenario();
    const ok = await crApproved(sc, [{ op: "set_execution_mode", wbsNodeId: sc.pkgQ, mode: "agile", durationDays: 4, plannedHours: 40, plannedCost: 4000 }]);
    expect(ok.status).toBe("approved");
    const sch = await req(sc.mgr, "GET", `${sc.base}/schedule`);
    const a = (sch.tasks as { id: string; status: string }[]).find((t) => t.id === sc.a)!;
    expect(a.status).toBe("cancelled");
    const blockQ = (sch.tasks as { wbsNodeId: string; isAgileBlock: boolean; status: string; plannedCost: string }[])
      .find((t) => t.wbsNodeId === sc.pkgQ && t.isAgileBlock && t.status !== "cancelled")!;
    expect(blockQ.plannedCost).toBe("4000.00");
    const bl = await req(sc.mgr, "GET", `${sc.base}/baseline`);
    expect(Math.max(...(bl.versions as { version: number }[]).map((v) => v.version))).toBe(2);
  });

  test("HIB-01 CR recusada para pacote com avanço ou pacote ágil que já iniciou sprint", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    await req(sc.mgr, "POST", `${sc.base}/schedule/tasks/${sc.a}/progress`, { actualStart: today, percent: 10 });
    let r = await s.call(sc.mgr, "POST", `${sc.base}/change-requests`, {
      title: "Q ágil", description: "x", justification: "y",
      operations: [{ op: "set_execution_mode", wbsNodeId: sc.pkgQ, mode: "agile", ...BLOCK }],
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-01");

    const it = await refinedItem(sc, "Formulário", 3);
    const sp = await plannedSprint(sc, [it.id]);
    await startSprint(sc, sp.id);
    r = await s.call(sc.mgr, "POST", `${sc.base}/change-requests`, {
      title: "P preditivo", description: "x", justification: "y",
      operations: [{ op: "set_execution_mode", wbsNodeId: sc.pkgP, mode: "predictive" }],
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-01");
  });
});

describe("HIB-02 time e DoD antes da primeira sprint", () => {
  test("HIB-02 abrir sprint no pacote com time mas sem DoD é recusado", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await governance(sc, plan.deliverable);
    await req(sc.sponsor, "POST", `${sc.base}/baseline/approve`);
    await req(sc.mgr, "POST", `${sc.base}/phase/advance`);
    const r = await s.call(sc.dev, "POST", `${plan.pbase}/sprints`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-02");
    expect(r.json().missing.join(" ")).toMatch(/Definition of Done/);
  });

  test("HIB-02 sem PO o pacote recusa a Planning listando o que falta", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc, { team: false });
    await req(sc.mgr, "POST", `${sc.base}/packages/${plan.pkgP}/team`, { developerPersonIds: [sc.devU.personId] });
    await governance(sc, plan.deliverable);
    await req(sc.sponsor, "POST", `${sc.base}/baseline/approve`);
    await req(sc.mgr, "POST", `${sc.base}/phase/advance`);
    const r = await s.call(sc.dev, "POST", `${plan.pbase}/sprints`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-02");
    expect(r.json().missing).toEqual(expect.arrayContaining(["Product Owner do pacote", "Scrum Master do pacote"]));
  });

  test("Sprint só na Execução: no Planejamento a Planning é recusada (decisão do Igor)", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await req(sc.sm, "POST", `${plan.pbase}/dod`, { criteria: ["Testes passando"] }, 201);
    const r = await s.call(sc.dev, "POST", `${plan.pbase}/sprints`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-04");
  });

  test("Time do pacote: depois da primeira sprint só o PMO troca PO ou SM, com motivo", async () => {
    const sc = await executionScenario();
    const it = await refinedItem(sc, "Formulário", 3);
    const sp = await plannedSprint(sc, [it.id]);
    await startSprint(sc, sp.id);
    const swap = { productOwnerPersonId: sc.memberU.personId };
    expect((await s.call(sc.mgr, "POST", `${sc.base}/packages/${sc.pkgP}/team`, swap)).statusCode).toBe(403);
    expect((await s.call(sc.pmo, "POST", `${sc.base}/packages/${sc.pkgP}/team`, swap)).statusCode).toBe(422);
    const ok = await req(sc.pmo, "POST", `${sc.base}/packages/${sc.pkgP}/team`, { ...swap, reason: "PO anterior saiu da empresa" });
    expect(ok.productOwner.personId).toBe(sc.memberU.personId);
    // Developers seguem com o Gerente.
    await req(sc.mgr, "POST", `${sc.base}/packages/${sc.pkgP}/team`, { developerPersonIds: [sc.devU.personId, sc.poU.personId] });
  });
});

describe("HIB-03 avanço do pacote pelos itens Feitos", () => {
  test("HIB-03 concluir itens altera o % do pacote e o EV do projeto; descartado sai do total", async () => {
    const sc = await executionScenario();
    const i1 = await refinedItem(sc, "Formulário", 3);
    const i2 = await refinedItem(sc, "API", 5);
    const i3 = await refinedItem(sc, "Busca", 2);
    const sp = await plannedSprint(sc, [i1.id, i2.id]);
    await startSprint(sc, sp.id);
    let b = await blockTask(sc);
    expect(b).toMatchObject({ status: "in_progress", percentComplete: "0.00", actualStart: sp.start });

    await finishItem(sc, i1.id);
    b = await blockTask(sc);
    expect(b.percentComplete).toBe("30.00"); // 3 de 10
    let evm = await req(sc.viewer, "GET", `${sc.base}/evm`);
    expect(evm.ev).toBeCloseTo(3000, 6); // 30% de 10.000; A em 0%

    await req(sc.po, "POST", `${sc.pbase}/backlog/${i3.id}/discard`);
    b = await blockTask(sc);
    expect(b.percentComplete).toBe("37.50"); // 3 de 8
    evm = await req(sc.viewer, "GET", `${sc.base}/evm`);
    expect(evm.ev).toBeCloseTo(3750, 6);
  });

  test("HIB-03 avanço e horas digitados na tarefa-bloco são recusados; horas vão no item da sprint", async () => {
    const sc = await executionScenario();
    const today = await orgToday(sc.orgId);
    const r = await s.call(sc.mgr, "POST", `${sc.base}/schedule/tasks/${sc.block}/progress`, { actualStart: today, percent: 50 });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-03");
    const it = await refinedItem(sc, "Formulário", 3);
    const sp = await plannedSprint(sc, [it.id]);
    await startSprint(sc, sp.id);
    const entry = { projectId: sc.projectId, workDate: today, hours: 2 };
    expect((await s.call(sc.dev, "POST", "/api/time-entries", { ...entry, taskId: sc.block })).statusCode).toBe(422);
    expect((await s.call(sc.dev, "POST", "/api/time-entries", { ...entry, backlogItemId: it.id })).statusCode).toBe(201);
    const evm = await req(sc.viewer, "GET", `${sc.base}/evm`);
    expect(evm.ac).toBe(200);
  });
});

describe("HIB-04 sprint além da data planejada do pacote", () => {
  test("HIB-04 sprint que termina depois do pacote gera alerta; CR que estica o pacote resolve", async () => {
    const sc = await executionScenario();
    const it = await refinedItem(sc, "Formulário", 3);
    const bl = await req(sc.mgr, "GET", `${sc.base}/baseline`);
    expect(bl).toBeTruthy();
    const sp = await plannedSprint(sc, [it.id], { endOffset: 40, days: 14 });
    const started = await startSprint(sc, sp.id);
    expect((started.warnings ?? []).map((w: { code: string }) => w.code)).toContain("HIB-04");
    let alerts = await req(sc.mgr, "GET", "/api/alerts?open=true");
    const list = (alerts.alerts ?? alerts) as { ruleCode: string; entityId: string }[];
    expect(list.some((a) => a.ruleCode === "HIB-04" && a.entityId === sp.id)).toBe(true);

    const pkgs = await req(sc.mgr, "GET", `${sc.base}/packages`);
    const p = (pkgs as { wbsNodeId: string; warnings: { code: string }[] }[]).find((x) => x.wbsNodeId === sc.pkgP)!;
    expect(p.warnings.map((w) => w.code)).toContain("HIB-04");

    await crApproved(sc, [{ op: "update_task", taskId: sc.block, durationDays: 60 }]);
    alerts = await req(sc.mgr, "GET", "/api/alerts?open=true");
    const after = (alerts.alerts ?? alerts) as { ruleCode: string; entityId: string }[];
    expect(after.some((a) => a.ruleCode === "HIB-04" && a.entityId === sp.id)).toBe(false);
  });

  test("HIB-04 sprint dentro do pacote não gera alerta", async () => {
    const sc = await executionScenario();
    const it = await refinedItem(sc, "Formulário", 3);
    const sp = await plannedSprint(sc, [it.id]);
    const started = await startSprint(sc, sp.id);
    expect((started.warnings ?? []).map((w: { code: string }) => w.code)).not.toContain("HIB-04");
  });
});

describe("HIB-05 aceite com backlog do pacote fechado", () => {
  test("HIB-05 aceitar entrega com item ativo no pacote é recusado e lista o item", async () => {
    const sc = await executionScenario();
    const i1 = await refinedItem(sc, "Formulário", 3);
    const i2 = await refinedItem(sc, "API", 5);
    const sp = await plannedSprint(sc, [i1.id, i2.id]);
    await startSprint(sc, sp.id);
    await finishItem(sc, i1.id);
    const r = await s.call(sc.sponsor, "POST", `${sc.base}/wbs/${sc.deliverable}/accept`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-05");
    expect(r.json().missing.join(" ")).toContain(i2.code);
  });

  test("HIB-05 com os restantes descartados pelo PO e o resto concluído, a entrega é aceita", async () => {
    const sc = await executionScenario();
    const i1 = await refinedItem(sc, "Formulário", 3);
    const i2 = await refinedItem(sc, "Busca", 5);
    await req(sc.po, "POST", `${sc.pbase}/backlog/${i2.id}/discard`);
    const sp = await plannedSprint(sc, [i1.id]);
    await startSprint(sc, sp.id);
    await finishItem(sc, i1.id);
    const b = await blockTask(sc);
    expect(b).toMatchObject({ status: "completed", percentComplete: "100.00" });
    const today = await orgToday(sc.orgId);
    await req(sc.mgr, "POST", `${sc.base}/schedule/tasks/${sc.a}/progress`, { actualStart: today, percent: 100, actualFinish: today });
    const r = await s.call(sc.sponsor, "POST", `${sc.base}/wbs/${sc.deliverable}/accept`);
    expect(r.statusCode, r.body).toBe(200);
  });
});

describe("HIB-06 o pacote ágil entra no CPM como bloco", () => {
  test("HIB-06 criar tarefa num pacote ágil é recusado; o bloco é a única tarefa", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    const r = await s.call(sc.mgr, "POST", `${sc.base}/schedule/tasks`, { wbsNodeId: plan.pkgP, name: "Tela", durationDays: 2 });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-06");
    const arch = await s.call(sc.mgr, "DELETE", `${sc.base}/schedule/tasks/${plan.block}`);
    expect(arch.statusCode).toBe(422);
    expect(arch.json().code).toBe("HIB-06");
  });

  test("HIB-06 o caminho crítico considera o pacote inteiro; itens não têm datas", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    const sch = await req(sc.mgr, "GET", `${sc.base}/schedule`);
    expect(sch.criticalPath).toEqual([plan.a, plan.block]);
    expect(sch.projectDuration).toBe(3 + BLOCK.durationDays);
    const it = await req(sc.dev, "POST", `${plan.pbase}/backlog`, { title: "Formulário", kind: "story", estimate: 3, plannedStart: sc.start }, 201);
    expect(it).not.toHaveProperty("plannedStart");
    const blk = (sch.tasks as Record<string, unknown>[]).find((t) => t.id === plan.block)!;
    expect(blk).toMatchObject({ isAgileBlock: true, durationDays: BLOCK.durationDays });
  });

  test("HIB-06 a mudança de duração do bloco recalcula o CPM antes do G2", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    await req(sc.mgr, "PATCH", `${sc.base}/schedule/tasks/${plan.block}`, { durationDays: 15 });
    const sch = await req(sc.mgr, "GET", `${sc.base}/schedule`);
    expect(sch.projectDuration).toBe(18);
  });
});

describe("Híbrido — regras SCR por pacote", () => {
  test("HIB-06 pacote com tarefa não vira ágil; o Scrum de projeto não responde no Híbrido", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    // Q tem tarefa: marcar como ágil é recusado (HIB-06) até ela sair.
    const r = await s.call(sc.mgr, "POST", `${sc.base}/wbs/${plan.pkgQ}/execution-mode`, { mode: "agile", ...BLOCK });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-06");
    const back = await req(sc.dev, "GET", `${plan.pbase}/backlog`);
    expect(back.items ?? back).toHaveLength(0);
    // Scrum de projeto não responde para o Híbrido.
    expect((await s.call(sc.dev, "GET", `${sc.base}/scrum`)).statusCode).toBe(404);
  });

  test("USR-05 fora do projeto não vê o pacote ágil; Leitor só consulta", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    expect((await s.call(sc.viewer, "GET", `${plan.pbase}/backlog`)).statusCode).toBe(200);
    expect((await s.call(sc.viewer, "POST", `${plan.pbase}/backlog`, { title: "x", kind: "story" })).statusCode).toBe(403);
    const outsider = await s.newOrg(["contributor"]);
    const ck = await s.login(outsider.list[0]!);
    expect([403, 404]).toContain((await s.call(ck, "GET", `${plan.pbase}/backlog`)).statusCode);
  });
});

describe("Híbrido — atalhos fechados (revisão de 08/12/2026)", () => {
  test("SCR-18 impedimento do pacote não aparece nem muda pela lista de issues do projeto", async () => {
    const sc = await executionScenario();
    const imp = await req(sc.dev, "POST", `${sc.pbase}/impediments`, { title: "Ambiente fora do ar" }, 201);
    const issues = await req(sc.mgr, "GET", `${sc.base}/issues`);
    expect((issues as { id: string }[]).some((i) => i.id === imp.id)).toBe(false);
    const r = await s.call(sc.mgr, "PATCH", `${sc.base}/issues/${imp.id}`, { status: "resolved" });
    expect(r.statusCode).toBe(404);
  });

  test("HIB-05 aceite é final: com a entrega aceita, o backlog do pacote não muda mais", async () => {
    const sc = await executionScenario();
    const i1 = await refinedItem(sc, "Formulário", 3);
    const sp = await plannedSprint(sc, [i1.id]);
    await startSprint(sc, sp.id);
    await finishItem(sc, i1.id);
    const today = await orgToday(sc.orgId);
    await req(sc.mgr, "POST", `${sc.base}/schedule/tasks/${sc.a}/progress`, { actualStart: today, percent: 100, actualFinish: today });
    await req(sc.sponsor, "POST", `${sc.base}/wbs/${sc.deliverable}/accept`);
    const r = await s.call(sc.dev, "POST", `${sc.pbase}/backlog`, { title: "Item novo", kind: "story", estimate: 5 });
    expect(r.statusCode).toBe(422);
    expect(r.json().missing).toContain("Entrega do pacote aberta");
    expect((await blockTask(sc)).percentComplete).toBe("100.00");
  });

  test("HIB-03 correção de registro não muda as datas reais da tarefa-bloco", async () => {
    const sc = await executionScenario();
    const r = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "task", entityId: sc.block, changes: { actual_start: sc.start }, reason: "Data informada errada no sistema",
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("HIB-03");
  });

  test("Membros: quem está no time do pacote não é arquivado do projeto antes de sair do time", async () => {
    const sc = await planningScenario();
    await buildPlan(sc);
    const members = await req(sc.mgr, "GET", `${sc.base}/members`);
    const row = ((members.members ?? members) as { id: string; personId: string }[]).find((m) => m.personId === sc.devU.personId)!;
    const r = await s.call(sc.mgr, "DELETE", `${sc.base}/members/${row.id}`);
    expect(r.statusCode).toBe(422);
    expect(r.json().missing.join(" ")).toMatch(/time do pacote/);
  });

  test("SCR por escopo: dois pacotes ágeis têm backlog, DoD e sprints independentes", async () => {
    const sc = await planningScenario();
    const plan = await buildPlan(sc);
    const pkg2 = (await req(sc.mgr, "POST", `${sc.base}/wbs`, {
      kind: "work_package", parentId: plan.deliverable, name: "App interno",
      responsiblePersonId: sc.poU.personId, acceptanceCriteria: "App entregue",
    }, 201)).id as string;
    await req(sc.mgr, "POST", `${sc.base}/wbs/${pkg2}/execution-mode`, { mode: "agile", ...BLOCK });
    await req(sc.mgr, "POST", `${sc.base}/packages/${pkg2}/team`, {
      productOwnerPersonId: sc.smU.personId, scrumMasterPersonId: sc.poU.personId, developerPersonIds: [sc.memberU.personId],
    });
    const p2 = `${sc.base}/packages/${pkg2}/scrum`;
    await req(sc.dev, "POST", `${plan.pbase}/backlog`, { title: "Formulário", kind: "story", estimate: 3 }, 201);
    await req(sc.sm, "POST", `${plan.pbase}/dod`, { criteria: ["Testes passando"] }, 201);
    expect(await req(sc.member, "GET", `${p2}/backlog`)).toHaveLength(0);
    expect((await req(sc.member, "GET", `${p2}/dod`)).current).toBeNull();
    // Os papéis são do pacote: o PO do pacote P é o SM do pacote 2.
    expect((await s.call(sc.dev, "POST", `${p2}/backlog`, { title: "x", kind: "story" })).statusCode).toBe(403);
    const pkgs = await req(sc.mgr, "GET", `${sc.base}/packages`);
    expect(pkgs).toHaveLength(2);
  });
});
