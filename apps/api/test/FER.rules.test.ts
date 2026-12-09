// Regras das Ferramentas de gestão — fatia 8a (docs/spec/07-ferramentas-de-gestao.md §7.4):
// FER-01, 02, 03, 04, 06 e 07, e os registros de governança em todos os tipos.
// Decisões do Igor de 08/12/2026 em docs/progresso.md.
import { describe, expect, test } from "vitest";
import { setupSuite } from "./helpers.js";
import { scrFixtures } from "./scr-fixtures.js";
import { trdFixtures } from "./trd-fixtures.js";

const s = await setupSuite();
const trd = trdFixtures(s);
const scr = scrFixtures(s);
type Ck = string;

async function req(ck: Ck, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, body?: unknown, expected = 200) {
  const r = await s.call(ck, method, url, body);
  expect(r.statusCode, `${method} ${url}: ${r.body}`).toBe(expected);
  return r.body ? r.json() : null;
}

/** Projeto Simples do Gestor (Responsável), com um membro, um Leitor membro e alguém de fora. */
async function simpleScenario(opts: { department?: string; tags?: string[]; code?: string } = {}) {
  const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "viewer"]);
  const [pmoU, mgrU, memberU, outsiderU, viewerU] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr = await s.login(mgrU);
  const p = await req(mgr, "POST", "/api/projects", {
    code: opts.code ?? `S-${org.tag}`, name: "Mudança de escritório", type: "simple",
    department: opts.department ?? "Facilities", tags: opts.tags ?? ["mudança"],
  }, 201);
  for (const u of [memberU, viewerU]) {
    await req(mgr, "POST", `/api/projects/${p.id}/members`, { personId: u.personId, role: "team_member" }, 201);
  }
  return {
    ...org, projectId: p.id as string, base: `/api/projects/${p.id}`, pmoU, mgrU, memberU, outsiderU, viewerU, mgr,
    pmo: await s.login(pmoU), member: await s.login(memberU), outsider: await s.login(outsiderU), viewer: await s.login(viewerU),
  };
}

const RISK = { title: "Fornecedor atrasar a entrega", category: "Fornecedores", probability: 2, impact: 3 };

describe("Registros de governança em todos os tipos (decisão do Igor, 08/12/2026)", () => {
  test("Simples: membro registra risco, issue, decisão, parte interessada e lição; Leitor e quem é de fora não", async () => {
    const sc = await simpleScenario();
    await req(sc.member, "POST", `${sc.base}/risks`, RISK, 201);
    await req(sc.member, "POST", `${sc.base}/issues`, { title: "Elevador interditado", priority: "medium" }, 201);
    await req(sc.member, "POST", `${sc.base}/decisions`, { title: "Data da mudança", decision: "Fim de semana", decidedOn: "2027-01-10" }, 201);
    await req(sc.member, "POST", `${sc.base}/stakeholders`, { externalName: "Síndico", interest: 3, influence: 4 }, 201);
    await req(sc.member, "POST", `${sc.base}/lessons`, { situation: "s", impact: "i", recommendation: "r" }, 201);
    for (const ck of [sc.viewer, sc.outsider]) {
      expect((await s.call(ck, "POST", `${sc.base}/risks`, RISK)).statusCode).toBe(403);
      expect((await s.call(ck, "POST", `${sc.base}/decisions`, { title: "x", decision: "y", decidedOn: "2027-01-10" })).statusCode).toBe(403);
      expect((await s.call(ck, "POST", `${sc.base}/stakeholders`, { externalName: "X", interest: 1, influence: 1 })).statusCode).toBe(403);
    }
    // O Leitor membro consulta; quem é de fora nem vê (USR-05).
    expect((await req(sc.viewer, "GET", `${sc.base}/decisions`)).length).toBe(1);
    expect((await s.call(sc.outsider, "GET", `${sc.base}/risks`)).statusCode).toBe(403);
  });

  test("Scrum: Developer registra risco e issue; a lista de issues não traz impedimentos", async () => {
    const sc = await scr.scrumScenario();
    const base = `/api/projects/${sc.projectId}`;
    await req(sc.dev, "POST", `${base}/risks`, RISK, 201);
    await req(sc.dev, "POST", `${base}/issues`, { title: "Ambiente de homologação instável", priority: "high" }, 201);
    await req(sc.dev, "POST", `${sc.base}/impediments`, { title: "Sem acesso ao repositório", priority: "high" }, 201);
    const issues = await req(sc.po, "GET", `${base}/issues`);
    expect(issues.map((i: { title: string }) => i.title)).toEqual(["Ambiente de homologação instável"]);
    expect((await s.call(sc.viewer, "POST", `${base}/risks`, RISK)).statusCode).toBe(403);
  });

  test("TRD-12 vale no Simples: risco 4×4 sem dono e plano é recusado", async () => {
    const sc = await simpleScenario();
    const r = await s.call(sc.member, "POST", `${sc.base}/risks`, { ...RISK, probability: 4, impact: 4 });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-12");
    expect(r.json().missing).toEqual(["Dono do risco", "Plano de resposta"]);
  });

  test("TRD-13 vale no Scrum: issue crítica sem prazo é recusada", async () => {
    const sc = await scr.scrumScenario();
    const r = await s.call(sc.dev, "POST", `/api/projects/${sc.projectId}/issues`, {
      title: "Produção fora do ar", priority: "critical", ownerPersonId: sc.devU.personId,
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("TRD-13");
    expect(r.json().missing).toEqual(["Prazo"]);
  });

  test("Projeto encerrado é somente leitura nos registros novos", async () => {
    const sc = await simpleScenario();
    await s.ownerQuery(sc.orgId, "update project set status = 'closed' where id = $1", [sc.projectId]);
    for (const [path, body] of [
      ["decisions", { title: "x", decision: "y", decidedOn: "2027-01-10" }],
      ["stakeholders", { externalName: "X", interest: 1, influence: 1 }],
      ["risks", RISK],
    ] as const) {
      expect((await s.call(sc.mgr, "POST", `${sc.base}/${path}`, body)).statusCode, path).toBe(422);
    }
  });
});

describe("FER-01 risco ocorrido gera issue", () => {
  test("FER-01 Risco ocorrido gera issue com link para o risco", async () => {
    const sc = await simpleScenario();
    const r = await req(sc.member, "POST", `${sc.base}/risks`, { ...RISK, ownerPersonId: sc.memberU.personId }, 201);
    const due = await trd.orgToday(sc.orgId, 5);
    const occ = await req(sc.member, "PATCH", `${sc.base}/risks/${r.id}`, {
      status: "occurred",
      occurrenceIssue: { title: "Fornecedor atrasou a entrega", priority: "high", ownerPersonId: sc.memberU.personId, dueDate: due },
    });
    expect(occ.status).toBe("occurred");
    expect(occ.linkedIssues).toHaveLength(1);
    const issues = await req(sc.member, "GET", `${sc.base}/issues`);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      title: "Fornecedor atrasou a entrega", priority: "high", riskId: r.id, riskCode: r.code,
      ownerPersonId: sc.memberU.personId, dueDate: due, category: "Fornecedores", status: "open",
    });
    expect(occ.linkedIssues[0].id).toBe(issues[0].id);
  });

  test("FER-01 marcar como ocorrido sem os dados da issue é recusado e nada muda", async () => {
    const sc = await simpleScenario();
    const r = await req(sc.member, "POST", `${sc.base}/risks`, RISK, 201);
    const res = await s.call(sc.member, "PATCH", `${sc.base}/risks/${r.id}`, { status: "occurred" });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("FER-01");
    expect(res.json().missing).toEqual(["Dados da issue gerada (título e prioridade)"]);
    const cur = await req(sc.member, "GET", `${sc.base}/risks`);
    expect(cur.risks[0].status).toBe("identified");
  });

  test("FER-01 a issue gerada segue a TRD-13: crítica sem prazo recusa a marcação inteira", async () => {
    const sc = await simpleScenario();
    const r = await req(sc.member, "POST", `${sc.base}/risks`, RISK, 201);
    const res = await s.call(sc.member, "PATCH", `${sc.base}/risks/${r.id}`, {
      status: "occurred", occurrenceIssue: { title: "Atraso", priority: "critical", ownerPersonId: sc.memberU.personId },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("TRD-13");
    const n = await s.ownerQuery(sc.orgId, "select count(*)::int as n from issue where project_id = $1", [sc.projectId]);
    expect(n.rows[0]!.n).toBe(0);
    const cur = await req(sc.member, "GET", `${sc.base}/risks`);
    expect(cur.risks[0].status).toBe("identified");
  });

  test("FER-01 criar o risco já ocorrido também gera a issue; salvar ocorrido de novo não duplica", async () => {
    const sc = await simpleScenario();
    const r = await req(sc.member, "POST", `${sc.base}/risks`, {
      ...RISK, status: "occurred", occurrenceIssue: { title: "Atraso do fornecedor", priority: "medium" },
    }, 201);
    expect(r.linkedIssues).toHaveLength(1);
    await req(sc.member, "PATCH", `${sc.base}/risks/${r.id}`, { status: "occurred", description: "Atualizado" });
    await req(sc.member, "PATCH", `${sc.base}/risks/${r.id}`, { title: "Fornecedor atrasar (revisado)" });
    let n = await s.ownerQuery(sc.orgId, "select count(*)::int as n from issue where risk_id = $1", [r.id]);
    expect(n.rows[0]!.n).toBe(1);
    // Voltou a monitorar e ocorreu de novo: nova issue.
    await req(sc.member, "PATCH", `${sc.base}/risks/${r.id}`, { status: "monitoring" });
    await req(sc.member, "PATCH", `${sc.base}/risks/${r.id}`, {
      status: "occurred", occurrenceIssue: { title: "Novo atraso", priority: "medium" },
    });
    n = await s.ownerQuery(sc.orgId, "select count(*)::int as n from issue where risk_id = $1", [r.id]);
    expect(n.rows[0]!.n).toBe(2);
  });

  test("FER-01 no Tradicional e no Scrum", async () => {
    const t = await trd.planningScenario();
    const tb = `/api/projects/${t.projectId}`;
    const r1 = await req(t.member, "POST", `${tb}/risks`, RISK, 201);
    const o1 = await req(t.member, "PATCH", `${tb}/risks/${r1.id}`, { status: "occurred", occurrenceIssue: { title: "Atraso", priority: "high" } });
    expect(o1.linkedIssues).toHaveLength(1);
    const sc = await scr.scrumScenario();
    const sb = `/api/projects/${sc.projectId}`;
    const r2 = await req(sc.dev, "POST", `${sb}/risks`, RISK, 201);
    const o2 = await req(sc.dev, "PATCH", `${sb}/risks/${r2.id}`, { status: "occurred", occurrenceIssue: { title: "Atraso", priority: "high" } });
    expect(o2.linkedIssues).toHaveLength(1);
    expect((await req(sc.dev, "GET", `${sb}/issues`))[0].riskId).toBe(r2.id);
  });
});

describe("FER-02 sugestão de Ishikawa", () => {
  test("FER-02 Terceira issue da mesma categoria exibe sugestão", async () => {
    const sc = await simpleScenario();
    const mk = (title: string, category: string) =>
      req(sc.member, "POST", `${sc.base}/issues`, { title, category, priority: "medium" }, 201);
    const a = await mk("Falta de material 1", "Suprimentos");
    const b = await mk("Falta de material 2", " suprimentos ");
    let list = await req(sc.member, "GET", `${sc.base}/issues`);
    expect(list.every((i: { ishikawaSuggestion: string | null }) => i.ishikawaSuggestion === null)).toBe(true);
    // Fechada também conta (qualquer status).
    await req(sc.member, "PATCH", `${sc.base}/issues/${a.id}`, { status: "closed", resolution: "Comprado" });
    const c = await mk("Falta de material 3", "SUPRIMENTOS");
    await mk("Outra coisa", "Pessoas");
    list = await req(sc.member, "GET", `${sc.base}/issues`);
    const byId = Object.fromEntries(list.map((i: { id: string }) => [i.id, i]));
    expect(byId[c.id].ishikawaSuggestion).toBe("repeated");
    expect(byId[a.id].ishikawaSuggestion).toBe("repeated");
    expect(byId[b.id].ishikawaSuggestion).toBe("repeated");
    expect(list.find((i: { title: string }) => i.title === "Outra coisa").ishikawaSuggestion).toBeNull();
  });

  test("FER-02 issue crítica sugere; a sugestão some quando a issue ganha um Ishikawa", async () => {
    const sc = await simpleScenario();
    const due = await trd.orgToday(sc.orgId, 3);
    const i = await req(sc.member, "POST", `${sc.base}/issues`, {
      title: "Vazamento no servidor", priority: "critical", ownerPersonId: sc.memberU.personId, dueDate: due,
    }, 201);
    expect(i.ishikawaSuggestion).toBe("critical");
    const ish = await req(sc.member, "POST", `${sc.base}/ishikawa`, { issueId: i.id }, 201);
    const list = await req(sc.member, "GET", `${sc.base}/issues`);
    expect(list[0]).toMatchObject({ ishikawaSuggestion: null, ishikawaId: ish.id });
  });

  test("FER-02 impedimento conta para a categoria repetida no Scrum", async () => {
    const sc = await scr.scrumScenario();
    const base = `/api/projects/${sc.projectId}`;
    await req(sc.dev, "POST", `${sc.base}/impediments`, { title: "Sem VPN", category: "Infra", priority: "medium" }, 201);
    await req(sc.dev, "POST", `${sc.base}/impediments`, { title: "Sem servidor", category: "infra", priority: "medium" }, 201);
    const i = await req(sc.dev, "POST", `${base}/issues`, { title: "Rede lenta", category: "Infra", priority: "medium" }, 201);
    expect(i.ishikawaSuggestion).toBe("repeated");
  });
});

describe("FER-03 Ishikawa", () => {
  async function scenarioWithIssue() {
    const sc = await simpleScenario();
    const i = await req(sc.member, "POST", `${sc.base}/issues`, { title: "Entrega de móveis atrasada", priority: "high" }, 201);
    const ish = await req(sc.member, "POST", `${sc.base}/ishikawa`, { issueId: i.id }, 201);
    return { ...sc, issueId: i.id as string, ishId: ish.id as string, ish };
  }

  test("FER-03 Fechar análise sem ação é recusado", async () => {
    const sc = await scenarioWithIssue();
    expect(sc.ish).toMatchObject({ problem: "Entrega de móveis atrasada", status: "open", causes: [] });
    let r = await s.call(sc.member, "POST", `${sc.base}/ishikawa/${sc.ishId}/close`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("FER-03");
    expect(r.json().missing).toEqual(["Causa confirmada", "Ação", "Responsável pela ação", "Prazo da ação"]);
    await req(sc.member, "PATCH", `${sc.base}/ishikawa/${sc.ishId}`, {
      causes: [{ category: "method", text: "Pedido feito tarde", whys: ["Ninguém era dono da compra", "Sem RACI"] }],
      confirmedCause: "Compra sem dono definido",
      actionDescription: "Definir dono das compras",
    });
    r = await s.call(sc.member, "POST", `${sc.base}/ishikawa/${sc.ishId}/close`);
    expect(r.statusCode).toBe(422);
    expect(r.json().missing).toEqual(["Responsável pela ação", "Prazo da ação"]);
  });

  test("FER-03 análise completa fecha e fica final (inclusive no banco)", async () => {
    const sc = await scenarioWithIssue();
    const due = await trd.orgToday(sc.orgId, 10);
    await req(sc.member, "PATCH", `${sc.base}/ishikawa/${sc.ishId}`, {
      causes: [{ category: "manpower", text: "Equipe reduzida", whys: ["Férias coletivas"] }],
      confirmedCause: "Férias coletivas não planejadas",
      actionDescription: "Incluir férias no calendário do projeto",
      actionOwnerPersonId: sc.mgrU.personId,
      actionDueDate: due,
    });
    const closed = await req(sc.member, "POST", `${sc.base}/ishikawa/${sc.ishId}/close`);
    expect(closed).toMatchObject({ status: "closed", actionOwnerPersonId: sc.mgrU.personId, actionDueDate: due });
    const again = await s.call(sc.member, "PATCH", `${sc.base}/ishikawa/${sc.ishId}`, { problem: "Outro" });
    expect(again.statusCode).toBe(422);
    expect(again.json().code).toBe("FER-03");
    const c = await s.appRole.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.org_id', $1, true)", [sc.orgId]);
      await expect(c.query("update ishikawa set status = 'open' where id = $1", [sc.ishId])).rejects.toThrow();
    } finally {
      await c.query("rollback");
      c.release();
    }
    // Sem fechar pela regra, o banco também recusa (check ishikawa_closed_complete).
    const other = await req(sc.member, "POST", `${sc.base}/issues`, { title: "Outra", priority: "low" }, 201);
    const ish2 = await req(sc.member, "POST", `${sc.base}/ishikawa`, { issueId: other.id }, 201);
    await expect(
      s.ownerQuery(sc.orgId, "update ishikawa set status = 'closed' where id = $1", [ish2.id]),
    ).rejects.toThrow();
  });

  test("FER-03 tarefa da ação precisa ser do projeto; causa fora do 6M é recusada; um Ishikawa por issue", async () => {
    const sc = await scenarioWithIssue();
    const other = await simpleScenario();
    const t = await req(other.mgr, "POST", `${other.base}/tasks`, { name: "Tarefa alheia" }, 201);
    const bad = await s.call(sc.member, "PATCH", `${sc.base}/ishikawa/${sc.ishId}`, { actionTaskId: t.task.id });
    expect(bad.statusCode).toBe(422);
    const cat = await s.call(sc.member, "PATCH", `${sc.base}/ishikawa/${sc.ishId}`, { causes: [{ category: "money", text: "x" }] });
    expect(cat.statusCode).toBe(422); // Zod → VALIDATION
    const dup = await s.call(sc.member, "POST", `${sc.base}/ishikawa`, { issueId: sc.issueId });
    expect(dup.statusCode).toBe(422);
    expect((await s.call(sc.viewer, "PATCH", `${sc.base}/ishikawa/${sc.ishId}`, { problem: "x" })).statusCode).toBe(403);
  });
});

describe("FER-04 decisão gerada pela CR", () => {
  test("FER-04 Aprovar CR cria decisão vinculada", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const cr = await trd.post(sc.mgr, `${base}/change-requests`, {
      title: "Ampliar a configuração", description: "Incluir o módulo fiscal", justification: "Exigência legal nova",
      alternatives: "Adiar o módulo fiscal para 2028",
      operations: [{ op: "update_task", taskId: sc.a, durationDays: 5, plannedCost: 5000 }],
    });
    await trd.post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    await trd.post(sc.sponsor, `${base}/change-requests/${cr.id}/approve`, { note: "Aprovada na reunião de 10/05" }, 200);
    const list = await req(sc.member, "GET", `${base}/decisions`);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      code: "DEC-001",
      title: `${cr.code} — Ampliar a configuração`,
      context: "Exigência legal nova",
      options: ["Adiar o módulo fiscal para 2028"],
      decision: "Change request aprovada",
      rationale: "Aprovada na reunião de 10/05",
      decidedByPersonId: sc.sponsorU.personId,
      decidedOn: await trd.orgToday(sc.orgId),
      changeRequestId: cr.id,
      changeRequestCode: cr.code,
      fromChangeRequest: true,
    });
    expect(list[0].impact).toContain("2 dias úteis");
    // Decisão gerada pela CR não é editada nem arquivada.
    const e = await s.call(sc.mgr, "PATCH", `${base}/decisions/${list[0].id}`, { rationale: "outra" });
    expect(e.statusCode).toBe(422);
    expect(e.json().code).toBe("FER-04");
    expect((await s.call(sc.pmo, "DELETE", `${base}/decisions/${list[0].id}`)).statusCode).toBe(422);
  });

  test("FER-04 Rejeitar CR também cria decisão; decisão manual edita e arquiva", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const cr = await trd.post(sc.mgr, `${base}/change-requests`, {
      title: "Cortar homologação", description: "Remover B", justification: "Prazo",
      operations: [{ op: "cancel_task", taskId: sc.b }],
    });
    await trd.post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    await trd.post(sc.mgr, `${base}/change-requests/${cr.id}/reject`, { note: "Homologação é obrigatória" }, 200);
    const manual = await req(sc.member, "POST", `${base}/decisions`, {
      title: "Ferramenta de testes", context: "Precisamos automatizar", options: ["Ferramenta A", "Ferramenta B"],
      decision: "Ferramenta A", rationale: "Licença já existe", decidedByPersonId: sc.mgrU.personId, decidedOn: "2027-04-20",
    }, 201);
    expect(manual.code).toBe("DEC-002");
    const list = await req(sc.member, "GET", `${base}/decisions`);
    const fromCr = list.find((d: { changeRequestId: string | null }) => d.changeRequestId === cr.id);
    expect(fromCr).toMatchObject({ decision: "Change request rejeitada", rationale: "Homologação é obrigatória" });
    await req(sc.member, "PATCH", `${base}/decisions/${manual.id}`, { rationale: "Licença já existe e o time conhece" });
    await req(sc.member, "DELETE", `${base}/decisions/${manual.id}`);
    expect(await req(sc.member, "GET", `${base}/decisions`)).toHaveLength(1);
  });
});

describe("FER-06 só pessoas cadastradas", () => {
  test("FER-06 RACI não aceita texto livre nem pessoa inexistente", async () => {
    const sc = await trd.planningScenario();
    const plan = await trd.buildPlan(sc);
    const base = `/api/projects/${sc.projectId}`;
    const free = await s.call(sc.mgr, "POST", `${base}/raci`, { wbsNodeId: plan.deliverable, personId: "Maria da Silva", letter: "r" });
    expect(free.statusCode).toBe(422);
    expect(free.json().code).toBe("VALIDATION");
    const ghost = await s.call(sc.mgr, "POST", `${base}/raci`, {
      wbsNodeId: plan.deliverable, personId: "01900000-0000-7000-8000-000000000000", letter: "r",
    });
    expect(ghost.statusCode).toBe(422);
    const ok = await s.call(sc.mgr, "POST", `${base}/raci`, { wbsNodeId: plan.deliverable, personId: sc.memberU.personId, letter: "r" });
    expect(ok.statusCode).toBe(200);
  });

  test("FER-06 parte interessada interna é pessoa cadastrada; externa é nome; nunca as duas nem nenhuma", async () => {
    const sc = await simpleScenario();
    const ext = await req(sc.member, "POST", `${sc.base}/stakeholders`, {
      externalName: "Prefeitura", organization: "Município", interest: 2, influence: 5, engagementStrategy: "Manter informada",
    }, 201);
    const int = await req(sc.member, "POST", `${sc.base}/stakeholders`, { personId: sc.memberU.personId, interest: 5, influence: 2 }, 201);
    expect(int.personName).toBe("Pessoa contributor 2");
    for (const body of [
      { interest: 1, influence: 1 },
      { personId: sc.memberU.personId, externalName: "Também", interest: 1, influence: 1 },
      { personId: "Fulano", interest: 1, influence: 1 },
    ]) {
      const r = await s.call(sc.member, "POST", `${sc.base}/stakeholders`, body);
      expect(r.statusCode, JSON.stringify(body)).toBe(422);
    }
    const ghost = await s.call(sc.member, "POST", `${sc.base}/stakeholders`, {
      personId: "01900000-0000-7000-8000-000000000000", interest: 1, influence: 1,
    });
    expect(ghost.statusCode).toBe(422);
    await req(sc.member, "PATCH", `${sc.base}/stakeholders/${ext.id}`, { influence: 4 });
    await req(sc.member, "DELETE", `${sc.base}/stakeholders/${int.id}`);
    const list = await req(sc.member, "GET", `${sc.base}/stakeholders`);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ externalName: "Prefeitura", influence: 4 });
  });
});

describe("FER-07 lições sugeridas", () => {
  test("FER-07 Projeto novo mostra lições relacionadas", async () => {
    const old = await simpleScenario({ department: "Facilities", tags: ["obra"] });
    const byDept = await req(old.member, "POST", `${old.base}/lessons`, {
      situation: "Mudança sem vistoria", impact: "Retrabalho", recommendation: "Vistoriar antes", tags: ["vistoria"],
    }, 201);
    await req(old.member, "POST", `${old.base}/lessons`, { situation: "s2", impact: "i2", recommendation: "r2", tags: [] }, 201);
    // Lição arquivada não é sugerida.
    const arch = await req(old.member, "POST", `${old.base}/lessons`, { situation: "s3", impact: "i3", recommendation: "r3" }, 201);
    await req(old.member, "DELETE", `${old.base}/lessons/${arch.id}`);
    // Projeto de outro tipo, mesmo departamento (em outra caixa), sem etiqueta em comum.
    const mgr = await s.login(old.mgrU);
    const created = await req(mgr, "POST", "/api/projects", {
      code: `T-${old.tag}`, name: "Reforma do andar", type: "traditional", startDate: "2027-04-12",
      sponsorPersonId: old.memberU.personId, department: " facilities ", tags: ["VISTORIA"],
    }, 201);
    const sug = await req(mgr, "GET", `/api/projects/${created.id}/lesson-suggestions`);
    expect(sug).toHaveLength(2);
    // Primeiro a que casa departamento + etiqueta, depois a que só casa departamento.
    expect(sug[0]).toMatchObject({ id: byDept.id, projectCode: `S-${old.tag}`, matches: ["department", "tags"] });
    expect(sug[1].matches).toEqual(["department"]);
    // O próprio projeto não sugere as suas lições.
    const own = await req(old.mgr, "GET", `${old.base}/lesson-suggestions`);
    expect(own).toEqual([]);
  });

  test("FER-07 sugere por tipo e mostra lição de projeto que o usuário não vê (base da empresa)", async () => {
    const a = await simpleScenario({ department: "TI", tags: [] });
    const l = await req(a.member, "POST", `${a.base}/lessons`, { situation: "Sem backup", impact: "Perda", recommendation: "Backup" }, 201);
    const b = await s.call(a.pmo, "POST", "/api/projects", {
      code: `B-${a.tag}`, name: "Outro", type: "simple", responsiblePersonId: a.outsiderU.personId, department: "Financeiro",
    });
    expect(b.statusCode, b.body).toBe(201);
    // Quem é de fora não vê o projeto de origem, mas vê a lição sugerida.
    expect((await s.call(a.outsider, "GET", `${a.base}/lessons`)).statusCode).toBe(403);
    const sug = await req(a.outsider, "GET", `/api/projects/${b.json().id}/lesson-suggestions`);
    expect(sug).toHaveLength(1);
    expect(sug[0]).toMatchObject({ id: l.id, situation: "Sem backup", matches: ["type"] });
    // Mas não vê sugestões de um projeto que ele mesmo não enxerga (USR-05).
    expect((await s.call(a.outsider, "GET", `${a.base}/lesson-suggestions`)).statusCode).toBe(403);
  });
});

describe("GUT", () => {
  test("Matriz GUT de issue e risco: score = G × U × T e ordem por GUT", async () => {
    const sc = await simpleScenario();
    const i1 = await req(sc.member, "POST", `${sc.base}/issues`, { title: "Baixa", priority: "low" }, 201);
    const i2 = await req(sc.member, "POST", `${sc.base}/issues`, { title: "Alta", priority: "low" }, 201);
    await req(sc.member, "POST", `${sc.base}/gut`, { entityType: "issue", entityId: i1.id, gravity: 2, urgency: 2, trend: 2 });
    const g = await req(sc.member, "POST", `${sc.base}/gut`, { entityType: "issue", entityId: i2.id, gravity: 5, urgency: 4, trend: 3 });
    expect(g.score).toBe(60);
    await req(sc.member, "POST", `${sc.base}/gut`, { entityType: "issue", entityId: i2.id, gravity: 5, urgency: 5, trend: 3 });
    const list = await req(sc.member, "GET", `${sc.base}/issues?order=gut`);
    expect(list.map((i: { title: string; gut: { score: number } | null }) => [i.title, i.gut?.score])).toEqual([["Alta", 75], ["Baixa", 8]]);
    const r = await req(sc.member, "POST", `${sc.base}/risks`, RISK, 201);
    await req(sc.member, "POST", `${sc.base}/gut`, { entityType: "risk", entityId: r.id, gravity: 1, urgency: 1, trend: 1 });
    expect((await req(sc.member, "GET", `${sc.base}/risks`)).risks[0].gut.score).toBe(1);
    // Entidade de outro projeto e valor fora de 1–5 são recusados; Leitor não pontua.
    const other = await simpleScenario();
    const oi = await req(other.member, "POST", `${other.base}/issues`, { title: "X", priority: "low" }, 201);
    expect((await s.call(sc.member, "POST", `${sc.base}/gut`, { entityType: "issue", entityId: oi.id, gravity: 1, urgency: 1, trend: 1 })).statusCode).toBe(404);
    expect((await s.call(sc.member, "POST", `${sc.base}/gut`, { entityType: "issue", entityId: i1.id, gravity: 6, urgency: 1, trend: 1 })).statusCode).toBe(422);
    expect((await s.call(sc.viewer, "POST", `${sc.base}/gut`, { entityType: "issue", entityId: i1.id, gravity: 1, urgency: 1, trend: 1 })).statusCode).toBe(403);
  });
});

describe("Revisão da fatia 8a", () => {
  test("FER-04 decisão gerada pela CR muda só por correção de registro do PMO (opções em jsonb)", async () => {
    const sc = await trd.executionScenario();
    const base = `/api/projects/${sc.projectId}`;
    const cr = await trd.post(sc.mgr, `${base}/change-requests`, {
      title: "Cortar homologação", description: "Remover B", justification: "Prazo",
      operations: [{ op: "cancel_task", taskId: sc.b }],
    });
    await trd.post(sc.mgr, `${base}/change-requests/${cr.id}/submit`, undefined, 200);
    await trd.post(sc.mgr, `${base}/change-requests/${cr.id}/reject`, { note: "Homologação é obrigatória" }, 200);
    const [d] = await req(sc.mgr, "GET", `${base}/decisions`);
    const fix = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "decision", entityId: d.id, changes: { options: ["Manter homologação", "Homologar em paralelo"] },
      reason: "Alternativas não foram registradas na CR",
    });
    expect(fix.statusCode, fix.body).toBe(200);
    const [after] = await req(sc.mgr, "GET", `${base}/decisions`);
    expect(after.options).toEqual(["Manter homologação", "Homologar em paralelo"]);
    const state = await s.call(sc.pmo, "POST", "/api/corrections", {
      entityType: "decision", entityId: d.id, changes: { change_request_id: null }, reason: "Tentativa de desvincular a CR",
    });
    expect(state.statusCode).toBe(422);
    expect(state.json().code).toBe("COR-02");
  });

  test("Ishikawa, GUT, issue e lição: Leitor e projeto encerrado recusam; Ishikawa de issue de outro projeto não existe", async () => {
    const sc = await simpleScenario();
    const i = await req(sc.member, "POST", `${sc.base}/issues`, { title: "Falha", priority: "low" }, 201);
    const ish = await req(sc.member, "POST", `${sc.base}/ishikawa`, { issueId: i.id }, 201);
    for (const [m, url, body] of [
      ["POST", `${sc.base}/issues`, { title: "x", priority: "low" }],
      ["POST", `${sc.base}/lessons`, { situation: "s", impact: "i", recommendation: "r" }],
      ["POST", `${sc.base}/gut`, { entityType: "issue", entityId: i.id, gravity: 1, urgency: 1, trend: 1 }],
      ["PATCH", `${sc.base}/ishikawa/${ish.id}`, { problem: "y" }],
      ["POST", `${sc.base}/ishikawa/${ish.id}/close`, undefined],
    ] as const) {
      expect((await s.call(sc.viewer, m, url, body)).statusCode, `Leitor ${url}`).toBe(403);
      expect((await s.call(sc.outsider, m, url, body)).statusCode, `de fora ${url}`).toBe(403);
    }
    const other = await simpleScenario();
    const oi = await req(other.member, "POST", `${other.base}/issues`, { title: "Alheia", priority: "low" }, 201);
    expect((await s.call(sc.member, "POST", `${sc.base}/ishikawa`, { issueId: oi.id })).statusCode).toBe(404);
    await s.ownerQuery(sc.orgId, "update project set status = 'closed' where id = $1", [sc.projectId]);
    for (const [m, url, body] of [
      ["POST", `${sc.base}/issues`, { title: "x", priority: "low" }],
      ["POST", `${sc.base}/lessons`, { situation: "s", impact: "i", recommendation: "r" }],
      ["POST", `${sc.base}/gut`, { entityType: "issue", entityId: i.id, gravity: 1, urgency: 1, trend: 1 }],
      ["PATCH", `${sc.base}/ishikawa/${ish.id}`, { problem: "y" }],
    ] as const) {
      expect((await s.call(sc.mgr, m, url, body)).statusCode, `encerrado ${url}`).toBe(422);
    }
  });
});
