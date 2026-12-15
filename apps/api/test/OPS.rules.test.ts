// Fatia 11 — Quadro Operacional (§6.2). Decisões do Igor de 10/12/2026:
// quadro com membros (Responsável configura, Membro trabalha nos cartões, PMO vê
// e configura todos), família OPS, WIP da política vale para todos os quadros,
// métricas a partir dos movimentos, sem horas no cartão, conversão em Simples ou
// Tradicional que deixa o cartão somente leitura.
import { describe, expect, test } from "vitest";
import { setupSuite } from "./helpers.js";
import { scrFixtures } from "./scr-fixtures.js";

const s = await setupSuite();
const { req, orgToday } = scrFixtures(s);
type Ck = string;

interface Column {
  id: string;
  name: string;
  rank: number;
  wipLimit: number | null;
  isDone: boolean;
  count: number;
  overLimit: boolean;
  cards: Card[];
}
interface Card {
  id: string;
  title: string;
  columnId: string;
  priority: string;
  gut: number | null;
  ownerPersonId: string | null;
  convertedProject: { id: string; code: string } | null;
}
interface Board {
  id: string;
  name: string;
  wipEnforced: boolean;
  wipEffective: boolean;
  myRole: string | null;
  canConfigure: boolean;
  canWork: boolean;
  columns: Column[];
  members: { id: string; personId: string; role: string }[];
}

async function scenario() {
  const org = await s.newOrg(["pmo", "manager", "contributor", "contributor", "viewer", "admin", "manager"]);
  const [pmoU, mgrU, memberU, outsiderU, viewerU, adminU, mgr2U] = org.list as [
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
  ];
  const mgr = await s.login(mgrU);
  const board: Board = await req(mgr, "POST", "/api/ops-boards", { name: "Atendimento TI", department: "TI" }, 201);
  await req(mgr, "POST", `/api/ops-boards/${board.id}/members`, { personId: memberU.personId, role: "member" }, 201);
  await req(mgr, "POST", `/api/ops-boards/${board.id}/members`, { personId: viewerU.personId, role: "member" }, 201);
  return {
    ...org, board, pmoU, mgrU, memberU, outsiderU, viewerU, adminU, mgr2U, mgr,
    pmo: await s.login(pmoU),
    member: await s.login(memberU),
    outsider: await s.login(outsiderU),
    viewer: await s.login(viewerU),
    admin: await s.login(adminU),
    mgr2: await s.login(mgr2U),
  };
}

const get = (ck: Ck, id: string): Promise<Board> => req(ck, "GET", `/api/ops-boards/${id}`);
const col = (b: Board, name: string) => b.columns.find((c) => c.name === name)!;
const newCard = (ck: Ck, boardId: string, body: Record<string, unknown> = {}, expected = 201) =>
  req(ck, "POST", `/api/ops-boards/${boardId}/cards`, { title: "Trocar teclado", requester: "Recepção", ...body }, expected);

describe("Quadro novo", () => {
  test("OPS-04 quadro nasce com A fazer, Em andamento e Concluído; quem cria vira Responsável", async () => {
    const sc = await scenario();
    const b = await get(sc.mgr, sc.board.id);
    expect(b.columns.map((c) => [c.name, c.isDone])).toEqual([
      ["A fazer", false],
      ["Em andamento", false],
      ["Concluído", true],
    ]);
    expect(b.myRole).toBe("owner");
    expect(b.members.find((m) => m.personId === sc.mgrU.personId)?.role).toBe("owner");
  });

  test("OPS-07 PMO indica o Responsável; Colaborador e Leitor não criam quadro", async () => {
    const sc = await scenario();
    const b: Board = await req(sc.pmo, "POST", "/api/ops-boards", { name: "Compras", ownerPersonId: sc.memberU.personId }, 201);
    const seen = await get(sc.member, b.id);
    expect(seen.myRole).toBe("owner");
    expect(seen.canConfigure).toBe(true);
    const r = await s.call(sc.member, "POST", "/api/ops-boards", { name: "X" });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("NUC-01");
    expect((await s.call(sc.viewer, "POST", "/api/ops-boards", { name: "X" })).statusCode).toBe(403);
    const sem = await s.call(sc.pmo, "POST", "/api/ops-boards", { name: "Sem dono" });
    expect(sem.statusCode).toBe(422);
  });
});

describe("OPS-07 permissão por papel no quadro", () => {
  test("OPS-07 quem não é membro não vê o quadro nem por URL; PMO vê todos; Admin não", async () => {
    const sc = await scenario();
    const list = async (ck: Ck) => ((await req(ck, "GET", "/api/ops-boards")) as { id: string }[]).map((b) => b.id);
    expect(await list(sc.member)).toContain(sc.board.id);
    expect(await list(sc.pmo)).toContain(sc.board.id);
    expect(await list(sc.outsider)).not.toContain(sc.board.id);
    expect(await list(sc.admin)).not.toContain(sc.board.id);
    expect(await list(sc.mgr2)).not.toContain(sc.board.id);
    const r = await s.call(sc.outsider, "GET", `/api/ops-boards/${sc.board.id}`);
    expect(r.statusCode).toBe(404);
    expect((await s.call(sc.admin, "GET", `/api/ops-boards/${sc.board.id}/metrics`)).statusCode).toBe(404);
  });

  test("OPS-07 Membro cria e move cartão, mas não configura colunas, WIP nem membros", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    const b = await get(sc.member, sc.board.id);
    await req(sc.member, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Em andamento").id });
    for (const [m, url, body] of [
      ["POST", `/api/ops-boards/${sc.board.id}/columns`, { name: "Teste" }],
      ["PATCH", `/api/ops-columns/${col(b, "A fazer").id}`, { wipLimit: 3 }],
      ["PATCH", `/api/ops-boards/${sc.board.id}`, { wipEnforced: true }],
      ["POST", `/api/ops-boards/${sc.board.id}/members`, { personId: sc.outsiderU.personId, role: "member" }],
      ["DELETE", `/api/ops-boards/${sc.board.id}`, undefined],
    ] as const) {
      const r = await s.call(sc.member, m, url, body);
      expect(r.statusCode, `${m} ${url}`).toBe(403);
      expect(r.json().code).toBe("OPS-07");
    }
  });

  test("OPS-07 Leitor membro só consulta; quem está fora não escreve", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    const b = await get(sc.viewer, sc.board.id);
    expect(b.canWork).toBe(false);
    for (const ck of [sc.viewer, sc.outsider]) {
      const r1 = await s.call(ck, "POST", `/api/ops-boards/${sc.board.id}/cards`, { title: "X" });
      const r2 = await s.call(ck, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Concluído").id });
      const r3 = await s.call(ck, "PATCH", `/api/ops-cards/${c.id}`, { title: "Y" });
      for (const r of [r1, r2, r3]) expect([403, 404]).toContain(r.statusCode);
    }
    expect((await s.call(sc.viewer, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Concluído").id })).json().code).toBe(
      "OPS-07",
    );
  });

  test("OPS-07 PMO configura qualquer quadro; responsável do cartão precisa ser membro ativo", async () => {
    const sc = await scenario();
    const b = await get(sc.pmo, sc.board.id);
    expect(b.canConfigure).toBe(true);
    await req(sc.pmo, "PATCH", `/api/ops-columns/${col(b, "Em andamento").id}`, { wipLimit: 4 });
    const r = await s.call(sc.member, "POST", `/api/ops-boards/${sc.board.id}/cards`, {
      title: "X",
      ownerPersonId: sc.outsiderU.personId,
    });
    expect(r.statusCode).toBe(422);
    await newCard(sc.member, sc.board.id, { ownerPersonId: sc.memberU.personId });
  });

  test("OPS-07 Admin só atua no quadro em que recebe papel, como em projeto (§2.6)", async () => {
    const sc = await scenario();
    expect((await s.call(sc.admin, "GET", `/api/ops-boards/${sc.board.id}`)).statusCode).toBe(404);
    await req(sc.mgr, "POST", `/api/ops-boards/${sc.board.id}/members`, { personId: sc.adminU.personId, role: "member" }, 201);
    const b = await get(sc.admin, sc.board.id);
    expect(b).toMatchObject({ myRole: "member", canWork: true, canConfigure: false });
  });

  test("OPS-07 o último Responsável não sai do quadro", async () => {
    const sc = await scenario();
    const b = await get(sc.mgr, sc.board.id);
    const owner = b.members.find((m) => m.role === "owner")!;
    const r = await s.call(sc.mgr, "DELETE", `/api/ops-boards/${sc.board.id}/members/${owner.id}`);
    expect(r.statusCode).toBe(422);
    const r2 = await s.call(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}/members/${owner.id}`, { role: "member" });
    expect(r2.statusCode).toBe(422);
  });
});

describe("OPS-01 e OPS-02 limite de WIP", () => {
  test("OPS-01 com WIP ligado, coluna no limite recusa criar e mover; missing diz coluna e limite", async () => {
    const sc = await scenario();
    let b = await get(sc.mgr, sc.board.id);
    await req(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "A fazer").id}`, { wipLimit: 2 });
    await req(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "Em andamento").id}`, { wipLimit: 1 });
    await req(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { wipEnforced: true });
    const a = await newCard(sc.member, sc.board.id, { title: "A" });
    const c2 = await newCard(sc.member, sc.board.id, { title: "B" });
    const r = await s.call(sc.member, "POST", `/api/ops-boards/${sc.board.id}/cards`, { title: "C" });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("OPS-01");
    expect(r.json().missing.join(" ")).toContain("A fazer");
    expect(r.json().missing.join(" ")).toContain("2");
    b = await get(sc.member, sc.board.id);
    await req(sc.member, "POST", `/api/ops-cards/${a.id}/move`, { columnId: col(b, "Em andamento").id });
    const mv = await s.call(sc.member, "POST", `/api/ops-cards/${c2.id}/move`, { columnId: col(b, "Em andamento").id });
    expect(mv.statusCode).toBe(422);
    expect(mv.json().code).toBe("OPS-01");
    // o cartão recusado ficou onde estava
    b = await get(sc.member, sc.board.id);
    expect(col(b, "A fazer").cards.map((c) => c.id)).toEqual([c2.id]);
  });

  test("OPS-01 com WIP desligado o limite é só informativo e a coluna aparece acima do limite", async () => {
    const sc = await scenario();
    let b = await get(sc.mgr, sc.board.id);
    await req(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "A fazer").id}`, { wipLimit: 1 });
    await newCard(sc.member, sc.board.id, { title: "A" });
    await newCard(sc.member, sc.board.id, { title: "B" });
    b = await get(sc.member, sc.board.id);
    expect(col(b, "A fazer")).toMatchObject({ count: 2, overLimit: true });
  });

  test("OPS-01 baixar o limite abaixo da contagem é aceito e só barra novas entradas", async () => {
    const sc = await scenario();
    await req(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { wipEnforced: true });
    await newCard(sc.member, sc.board.id, { title: "A" });
    await newCard(sc.member, sc.board.id, { title: "B" });
    let b = await get(sc.mgr, sc.board.id);
    await req(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "A fazer").id}`, { wipLimit: 1 });
    b = await get(sc.mgr, sc.board.id);
    expect(col(b, "A fazer")).toMatchObject({ count: 2, overLimit: true });
    expect((await s.call(sc.member, "POST", `/api/ops-boards/${sc.board.id}/cards`, { title: "C" })).json().code).toBe("OPS-01");
  });

  test("OPS-02 política com WIP ligado vale para o quadro e o quadro não desliga", async () => {
    const sc = await scenario();
    await req(sc.pmo, "POST", "/api/policy/wip", { enforced: true });
    let b = await get(sc.mgr, sc.board.id);
    expect(b).toMatchObject({ wipEnforced: false, wipEffective: true });
    await req(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "A fazer").id}`, { wipLimit: 1 });
    await newCard(sc.member, sc.board.id, { title: "A" });
    expect((await s.call(sc.member, "POST", `/api/ops-boards/${sc.board.id}/cards`, { title: "B" })).json().code).toBe("OPS-01");
    // reenviar "desligado" para um quadro que já está desligado não muda nada e é aceito
    await req(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { name: "Atendimento TI", wipEnforced: false });
    await req(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { wipEnforced: true });
    const off = await s.call(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { wipEnforced: false });
    expect(off.statusCode).toBe(422);
    expect(off.json().code).toBe("OPS-02");
    b = await get(sc.mgr, sc.board.id);
    expect(b.wipEnforced).toBe(true);
  });

  test("OPS-02 só o PMO define a política de WIP", async () => {
    const sc = await scenario();
    expect((await s.call(sc.mgr, "POST", "/api/policy/wip", { enforced: true })).statusCode).toBe(403);
    expect(await req(sc.pmo, "GET", "/api/policy/wip")).toEqual({ enforced: false });
  });
});

describe("OPS-04 colunas", () => {
  test("OPS-04 não arquiva a única coluna de conclusão nem a última de trabalho, nem desmarca a conclusão", async () => {
    const sc = await scenario();
    const b = await get(sc.mgr, sc.board.id);
    const done = await s.call(sc.mgr, "DELETE", `/api/ops-columns/${col(b, "Concluído").id}`);
    expect(done.statusCode).toBe(422);
    expect(done.json().code).toBe("OPS-04");
    const unset = await s.call(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "Concluído").id}`, { isDone: false });
    expect(unset.json().code).toBe("OPS-04");
    await req(sc.mgr, "DELETE", `/api/ops-columns/${col(b, "Em andamento").id}`);
    const last = await s.call(sc.mgr, "DELETE", `/api/ops-columns/${col(b, "A fazer").id}`);
    expect(last.json().code).toBe("OPS-04");
    const allDone = await s.call(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "A fazer").id}`, { isDone: true });
    expect(allDone.json().code).toBe("OPS-04");
  });

  test("OPS-04 coluna com cartão não é arquivada; vazia é arquivada (lógica, NUC-08)", async () => {
    const sc = await scenario();
    let b = await get(sc.mgr, sc.board.id);
    await req(sc.mgr, "POST", `/api/ops-boards/${sc.board.id}/columns`, { name: "Validação", wipLimit: 3 }, 201);
    await newCard(sc.member, sc.board.id);
    const r = await s.call(sc.mgr, "DELETE", `/api/ops-columns/${col(b, "A fazer").id}`);
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("OPS-04");
    b = await get(sc.mgr, sc.board.id);
    const v = col(b, "Validação");
    expect(v.rank).toBe(3);
    await req(sc.mgr, "DELETE", `/api/ops-columns/${v.id}`);
    b = await get(sc.mgr, sc.board.id);
    expect(b.columns.map((c) => c.name)).not.toContain("Validação");
    const { rows } = await s.ownerQuery(sc.orgId, "select archived_at from ops_column where id = $1", [v.id]);
    expect(rows[0]!.archived_at).not.toBeNull();
  });

  test("OPS-04 reordenar colunas muda a primeira coluna; cartão novo entra na primeira", async () => {
    const sc = await scenario();
    let b = await get(sc.mgr, sc.board.id);
    const ids = b.columns.map((c) => c.id);
    await req(sc.mgr, "POST", `/api/ops-boards/${sc.board.id}/columns/order`, { columnIds: [ids[1], ids[0], ids[2]] });
    const c = await newCard(sc.member, sc.board.id);
    b = await get(sc.mgr, sc.board.id);
    expect(b.columns[0]!.name).toBe("Em andamento");
    expect(c.columnId).toBe(ids[1]);
    const bad = await s.call(sc.mgr, "POST", `/api/ops-boards/${sc.board.id}/columns/order`, { columnIds: [ids[0]] });
    expect(bad.statusCode).toBe(422);
  });
});

describe("Cartão e coluna do mesmo quadro", () => {
  test("OPS-07 cartão não vai para coluna de outro quadro, nem pela API nem direto no banco", async () => {
    const sc = await scenario();
    const other: Board = await req(sc.mgr, "POST", "/api/ops-boards", { name: "Outro" }, 201);
    const c = await newCard(sc.member, sc.board.id);
    const r = await s.call(sc.member, "POST", `/api/ops-cards/${c.id}/move`, { columnId: other.columns[1]!.id });
    expect(r.statusCode).toBe(422);
    const client = await s.appRole.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.org_id', $1, true)", [sc.orgId]);
      await expect(client.query("update ops_card set column_id = $1 where id = $2", [other.columns[1]!.id, c.id])).rejects.toThrow();
      await client.query("rollback");
    } finally {
      client.release();
    }
  });
});

describe("Cartão", () => {
  test("§6.2 cartão com solicitante, responsável, prioridade, prazo, etiquetas e GUT; ordem por GUT e prioridade", async () => {
    const sc = await scenario();
    const today = await orgToday(sc.orgId);
    const low = await newCard(sc.member, sc.board.id, { title: "Baixa", priority: "low" });
    const crit = await newCard(sc.member, sc.board.id, {
      title: "Crítica",
      priority: "critical",
      dueDate: today,
      tags: ["rede", "urgente"],
      ownerPersonId: sc.memberU.personId,
    });
    const gut = await newCard(sc.member, sc.board.id, { title: "Com GUT", priority: "low" });
    const g = await req(sc.member, "POST", `/api/ops-cards/${gut.id}/gut`, { gravity: 5, urgency: 4, trend: 3 });
    expect(g.score).toBe(60);
    const b = await get(sc.member, sc.board.id);
    expect(col(b, "A fazer").cards.map((c) => c.id)).toEqual([gut.id, crit.id, low.id]);
    const c = col(b, "A fazer").cards.find((x) => x.id === crit.id)!;
    expect(c).toMatchObject({ priority: "critical", ownerPersonId: sc.memberU.personId, gut: null });
    await req(sc.member, "PATCH", `/api/ops-cards/${low.id}`, { title: "Baixa editada", tags: ["x"] });
    await req(sc.member, "DELETE", `/api/ops-cards/${low.id}`);
    const after = await get(sc.member, sc.board.id);
    expect(col(after, "A fazer").cards.map((x) => x.id)).not.toContain(low.id);
  });

  test("NUC-04 criar, mover e editar cartão gravam auditoria", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    const b = await get(sc.member, sc.board.id);
    await req(sc.member, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Em andamento").id });
    await req(sc.member, "PATCH", `/api/ops-cards/${c.id}`, { title: "Trocar mouse" });
    const { rows } = await s.ownerQuery(
      sc.orgId,
      "select action from audit_log where entity_type = 'ops_card' and entity_id = $1 order by occurred_at",
      [c.id],
    );
    expect(rows.map((r) => r.action)).toEqual(["insert", "update", "update"]);
  });

  test("NUC-03 outra organização não lê quadro nem cartão, nem por id direto", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    const other = await s.newOrg(["pmo"]);
    const pmoB = await s.login(other.users.pmo!);
    expect((await s.call(pmoB, "GET", `/api/ops-boards/${sc.board.id}`)).statusCode).toBe(404);
    expect((await s.call(pmoB, "PATCH", `/api/ops-cards/${c.id}`, { title: "x" })).statusCode).toBe(404);
    const ids = ((await req(pmoB, "GET", "/api/ops-boards")) as { id: string }[]).map((b) => b.id);
    expect(ids).not.toContain(sc.board.id);
  });
});

describe("OPS-03 métricas a partir dos movimentos", () => {
  test("OPS-03 cada movimento é gravado pelo banco com quem moveu; o movimento não muda nem some", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    const b = await get(sc.member, sc.board.id);
    await req(sc.member, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Em andamento").id });
    await req(sc.member, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Concluído").id });
    const { rows } = await s.ownerQuery(
      sc.orgId,
      "select from_column_id, to_column_id, moved_by from ops_card_move where card_id = $1 order by moved_at, id",
      [c.id],
    );
    expect(rows.map((r) => r.to_column_id)).toEqual([col(b, "A fazer").id, col(b, "Em andamento").id, col(b, "Concluído").id]);
    expect(rows[0]!.from_column_id).toBeNull();
    expect(rows.every((r) => r.moved_by === sc.memberU.userId)).toBe(true);
    const client = await s.appRole.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.org_id', $1, true)", [sc.orgId]);
      await expect(client.query("update ops_card_move set moved_at = now() - interval '1 day' where card_id = $1", [c.id])).rejects.toThrow();
      await client.query("rollback");
      await client.query("begin");
      await client.query("select set_config('app.org_id', $1, true)", [sc.orgId]);
      await expect(client.query("delete from ops_card_move where card_id = $1", [c.id])).rejects.toThrow();
      await client.query("rollback");
    } finally {
      client.release();
    }
  });

  test("OPS-03 métricas do quadro: concluído entra em lead, cycle e vazão; em andamento entra na idade", async () => {
    const sc = await scenario();
    const b = await get(sc.member, sc.board.id);
    const done = await newCard(sc.member, sc.board.id, { title: "Feito" });
    const doing = await newCard(sc.member, sc.board.id, { title: "Andando" });
    await newCard(sc.member, sc.board.id, { title: "Parado" });
    await req(sc.member, "POST", `/api/ops-cards/${done.id}/move`, { columnId: col(b, "Em andamento").id });
    await req(sc.member, "POST", `/api/ops-cards/${done.id}/move`, { columnId: col(b, "Concluído").id });
    await req(sc.member, "POST", `/api/ops-cards/${doing.id}/move`, { columnId: col(b, "Em andamento").id });
    const m = await req(sc.viewer, "GET", `/api/ops-boards/${sc.board.id}/metrics`);
    expect(m.lead).toMatchObject({ count: 1, average: 0, p50: 0, p85: 0 });
    expect(m.cycle).toMatchObject({ count: 1 });
    expect(m.throughput).toHaveLength(12);
    expect(m.throughput[11].count).toBe(1);
    expect(m.aging.map((a: { cardId: string }) => a.cardId)).toEqual([doing.id]);
    expect(m.aging[0]).toMatchObject({ title: "Andando", columnName: "Em andamento" });
  });
});

describe("OPS-05 converter cartão em projeto", () => {
  test("OPS-05 converter em Simples: projeto nasce, cartão guarda o vínculo, fica somente leitura e sai das métricas", async () => {
    const sc = await scenario();
    const b = await get(sc.mgr, sc.board.id);
    const c = await newCard(sc.member, sc.board.id, { title: "Novo portal", ownerPersonId: sc.memberU.personId });
    await req(sc.member, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Em andamento").id });
    const p = await req(sc.mgr, "POST", `/api/ops-cards/${c.id}/convert`, { code: `OP-${sc.tag}`, name: "Novo portal", type: "simple" }, 201);
    expect(p.type).toBe("simple");
    const after = await get(sc.mgr, sc.board.id);
    const card = col(after, "Em andamento").cards.find((x) => x.id === c.id)!;
    expect(card.convertedProject).toEqual({ id: p.id, code: `OP-${sc.tag}` });
    for (const [m, url, body] of [
      ["PATCH", `/api/ops-cards/${c.id}`, { title: "x" }],
      ["POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Concluído").id }],
      ["POST", `/api/ops-cards/${c.id}/gut`, { gravity: 1, urgency: 1, trend: 1 }],
      ["POST", `/api/ops-cards/${c.id}/convert`, { code: `OQ-${sc.tag}`, name: "y", type: "simple" }],
      ["DELETE", `/api/ops-cards/${c.id}`, undefined],
    ] as const) {
      const r = await s.call(sc.mgr, m, url, body);
      expect(r.statusCode, `${m} ${url}`).toBe(422);
      expect(r.json().code).toBe("OPS-05");
    }
    const m = await req(sc.mgr, "GET", `/api/ops-boards/${sc.board.id}/metrics`);
    expect(m.aging).toEqual([]);
    // OPS-04: a coluna com o cartão convertido não é arquivada (o vínculo não some do quadro)
    const arch = await s.call(sc.mgr, "DELETE", `/api/ops-columns/${col(b, "Em andamento").id}`);
    expect(arch.statusCode).toBe(422);
    expect(arch.json().code).toBe("OPS-04");
    // o convertido não ocupa vaga de WIP
    await req(sc.mgr, "PATCH", `/api/ops-columns/${col(b, "Em andamento").id}`, { wipLimit: 1 });
    await req(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { wipEnforced: true });
    const other = await newCard(sc.member, sc.board.id);
    await req(sc.member, "POST", `/api/ops-cards/${other.id}/move`, { columnId: col(b, "Em andamento").id });
    const audit = await s.ownerQuery(
      sc.orgId,
      "select after->>'converted_project_id' as p from audit_log where entity_type = 'ops_card' and entity_id = $1 and action = 'update' order by occurred_at desc limit 1",
      [c.id],
    );
    expect(audit.rows[0]!.p).toBe(p.id);
  });

  test("OPS-05 converter em Tradicional exige os dados do Tradicional; falha não deixa projeto nem vínculo", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    const code = `TR-${sc.tag}`;
    const bad = await s.call(sc.pmo, "POST", `/api/ops-cards/${c.id}/convert`, {
      code,
      name: "Projeto",
      type: "traditional",
      sponsorPersonId: sc.memberU.personId,
      managerPersonId: sc.mgrU.personId,
    });
    expect(bad.statusCode).toBe(422); // falta início
    // o código já existente faz o INSERT do projeto falhar dentro da transação da conversão
    await req(sc.pmo, "POST", "/api/projects", { code: `DUP-${sc.tag}`, name: "Já existe", type: "simple", responsiblePersonId: sc.mgrU.personId }, 201);
    const dup = await s.call(sc.pmo, "POST", `/api/ops-cards/${c.id}/convert`, { code: `DUP-${sc.tag}`, name: "Outro", type: "simple", responsiblePersonId: sc.mgrU.personId });
    expect(dup.statusCode).toBeGreaterThanOrEqual(400);
    const still = await s.ownerQuery(sc.orgId, "select converted_project_id from ops_card where id = $1", [c.id]);
    expect(still.rows[0]!.converted_project_id).toBeNull();
    const ok = await req(sc.pmo, "POST", `/api/ops-cards/${c.id}/convert`, {
      code,
      name: "Projeto",
      type: "traditional",
      sponsorPersonId: sc.memberU.personId,
      managerPersonId: sc.mgrU.personId,
      startDate: await orgToday(sc.orgId),
    }, 201);
    expect(ok).toMatchObject({ type: "traditional", phase: "initiation" });
  });

  test("OPS-05 só quem cria projeto converte, e só em Simples ou Tradicional", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    const r = await s.call(sc.member, "POST", `/api/ops-cards/${c.id}/convert`, { code: `X-${sc.tag}`, name: "X", type: "simple" });
    expect(r.statusCode).toBe(403);
    const scrum = await s.call(sc.mgr, "POST", `/api/ops-cards/${c.id}/convert`, { code: `X-${sc.tag}`, name: "X", type: "scrum" });
    expect(scrum.statusCode).toBe(422);
    // Gestor de fora do quadro não converte cartão que não vê
    expect((await s.call(sc.mgr2, "POST", `/api/ops-cards/${c.id}/convert`, { code: `X-${sc.tag}`, name: "X", type: "simple" })).statusCode).toBe(404);
  });
});

describe("OPS-06 fora dos indicadores de projeto", () => {
  test("OPS-06 quadro e cartões não mudam o painel do PMO (prazo, custo, ameaças, capacidade, ranking)", async () => {
    const sc = await scenario();
    await req(sc.mgr, "POST", "/api/projects", { code: `P-${sc.tag}`, name: "Projeto real", type: "simple" }, 201);
    const before = await req(sc.pmo, "GET", "/api/portfolio/dashboard");
    const b = await get(sc.mgr, sc.board.id);
    const c = await newCard(sc.member, sc.board.id, { ownerPersonId: sc.memberU.personId, priority: "critical", dueDate: "2020-01-01" });
    await req(sc.member, "POST", `/api/ops-cards/${c.id}/move`, { columnId: col(b, "Concluído").id });
    await req(sc.member, "POST", `/api/ops-cards/${c.id}/gut`, { gravity: 5, urgency: 5, trend: 5 });
    const after = await req(sc.pmo, "GET", "/api/portfolio/dashboard");
    expect(after).toEqual(before);
    const projects = (await req(sc.pmo, "GET", "/api/projects")) as { code: string }[];
    expect(projects.map((p) => p.code)).toEqual([`P-${sc.tag}`]);
  });
});

describe("Quadro arquivado", () => {
  test("NUC-08 arquivar o quadro o tira da lista e recusa novas escritas", async () => {
    const sc = await scenario();
    const c = await newCard(sc.member, sc.board.id);
    await req(sc.mgr, "DELETE", `/api/ops-boards/${sc.board.id}`);
    const ids = ((await req(sc.mgr, "GET", "/api/ops-boards")) as { id: string }[]).map((b) => b.id);
    expect(ids).not.toContain(sc.board.id);
    const r = await s.call(sc.member, "PATCH", `/api/ops-cards/${c.id}`, { title: "x" });
    expect(r.statusCode).toBe(404);
    const { rows } = await s.ownerQuery(sc.orgId, "select archived_at from ops_board where id = $1", [sc.board.id]);
    expect(rows[0]!.archived_at).not.toBeNull();
  });
});

describe("OPS-08 quadro vinculado a projeto ou independente (pedido do Igor, 14/12/2026)", () => {
  interface Linked { id: string; project: { id: string; code: string; name: string } | null }

  test("OPS-08 quadro nasce independente ou vinculado; o vínculo aparece no quadro e no filtro por projeto", async () => {
    const sc = await scenario();
    const p = await req(sc.mgr, "POST", "/api/projects", { code: `QV-${sc.tag}`, name: "Portal", type: "simple" }, 201);
    expect((await get(sc.mgr, sc.board.id) as unknown as Linked).project).toBeNull();
    const linked: Linked = await req(sc.mgr, "POST", "/api/ops-boards", { name: "Suporte do portal", projectId: p.id }, 201);
    expect(linked.project).toEqual({ id: p.id, code: `QV-${sc.tag}`, name: "Portal" });
    const filtered: Linked[] = await req(sc.mgr, "GET", `/api/ops-boards?projectId=${p.id}`);
    expect(filtered.map((b) => b.id)).toEqual([linked.id]);
    const all: Linked[] = await req(sc.mgr, "GET", "/api/ops-boards");
    expect(all.find((b) => b.id === sc.board.id)!.project).toBeNull();
  });

  test("OPS-08 vincular e desvincular depois; só quem configura o quadro e vê o projeto", async () => {
    const sc = await scenario();
    const p = await req(sc.mgr, "POST", "/api/projects", { code: `QW-${sc.tag}`, name: "ERP", type: "simple" }, 201);
    // Membro do quadro não configura (OPS-07).
    const r1 = await s.call(sc.member, "PATCH", `/api/ops-boards/${sc.board.id}`, { projectId: p.id });
    expect(r1.statusCode).toBe(403);
    expect(r1.json().code).toBe("OPS-07");
    // Gestor que não vê o projeto não vincula o próprio quadro a ele.
    const own: Linked = await req(sc.mgr2, "POST", "/api/ops-boards", { name: "Outro" }, 201);
    const r2 = await s.call(sc.mgr2, "PATCH", `/api/ops-boards/${own.id}`, { projectId: p.id });
    expect(r2.statusCode).toBe(403);
    expect(r2.json().code).toBe("OPS-08");
    const r3 = await s.call(sc.mgr2, "POST", "/api/ops-boards", { name: "X", projectId: p.id });
    expect(r3.json().code).toBe("OPS-08");
    // Responsável do quadro que vê o projeto vincula; o PMO desvincula.
    const b: Linked = await req(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { projectId: p.id });
    expect(b.project?.id).toBe(p.id);
    const u: Linked = await req(sc.pmo, "PATCH", `/api/ops-boards/${sc.board.id}`, { projectId: null });
    expect(u.project).toBeNull();
  });

  test("OPS-08 projeto inexistente é recusado e o banco não aceita projeto de outra organização", async () => {
    const sc = await scenario();
    const r = await s.call(sc.mgr, "PATCH", `/api/ops-boards/${sc.board.id}`, { projectId: "0190a1b2-0000-7000-8000-000000000000" });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("OPS-08");
    const other = await s.newOrg(["pmo"]);
    const op = await req(await s.login(other.list[0]!), "POST", "/api/projects", { code: `QO-${other.tag}`, name: "Outra", type: "simple", responsiblePersonId: other.list[0]!.personId }, 201);
    await expect(
      s.ownerQuery(sc.orgId, "update ops_board set project_id = $1 where id = $2", [op.id, sc.board.id]),
    ).rejects.toThrow(/organização do quadro/);
  });
});
