// Correção de registro (docs/spec/02-nucleo-comum.md §2.4).
// COR-04 (marca "corrigido" em item baselinado) depende da baseline (fatia 5);
// COR-05 (Índice de Aderência) depende da fatia 9. Ambos leem as linhas
// audit_log.action = 'correction' que o teste abaixo garante.
import { describe, expect, test } from "vitest";
import { setupSuite } from "./helpers.js";

const s = await setupSuite();
const REASON = "Data digitada errada na importação";

async function scenario() {
  const org = await s.newOrg(["pmo", "manager", "contributor"]);
  const pmo = await s.login(org.users.pmo!);
  const person = await s.call(pmo, "POST", "/api/persons", { name: "Joana Sliva", email: "joana@exemplo.test" });
  return { ...org, pmo, personId: person.json().id as string };
}

describe("COR", () => {
  test("COR-01 só o PMO corrige registro: Gestor e Colaborador recebem 403", async () => {
    const { users, personId, orgId, pmo } = await scenario();
    const body = { entityType: "person", entityId: personId, changes: { name: "Joana Silva" }, reason: REASON };

    for (const role of ["manager", "contributor"] as const) {
      const cookie = await s.login(users[role]!);
      const res = await s.call(cookie, "POST", "/api/corrections", body);
      expect(res.statusCode, role).toBe(403);
      expect(res.json().code).toBe("COR-01");
    }
    const { rows } = await s.ownerQuery(orgId, "select name from person where id = $1", [personId]);
    expect(rows[0]!.name).toBe("Joana Sliva");

    const ok = await s.call(pmo, "POST", "/api/corrections", body);
    expect(ok.statusCode).toBe(200);
    const after = await s.ownerQuery(orgId, "select name from person where id = $1", [personId]);
    expect(after.rows[0]!.name).toBe("Joana Silva");
  });

  test("COR-02 correção que tenta mudar estado é recusada", async () => {
    const { orgId, pmo, users } = await scenario();
    const proj = await s.ownerQuery<{ id: string }>(
      orgId,
      "insert into project (code, name, type) values ('P-1', 'Projeto', 'traditional') returning id",
    );
    const projectId = proj.rows[0]!.id;

    const res = await s.call(pmo, "POST", "/api/corrections", {
      entityType: "project",
      entityId: projectId,
      changes: { status: "closed", name: "Projeto corrigido" },
      reason: REASON,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: "COR-02" });
    expect(res.json().missing.join(" ")).toMatch(/status/);

    const { rows } = await s.ownerQuery(orgId, "select status, name from project where id = $1", [projectId]);
    expect(rows[0]).toMatchObject({ status: "active", name: "Projeto" });

    const active = await s.call(pmo, "POST", "/api/corrections", {
      entityType: "person",
      entityId: users.contributor!.personId,
      changes: { active: false },
      reason: REASON,
    });
    expect(active.statusCode).toBe(422);
    expect(active.json().code).toBe("COR-02");
  });

  test("COR-03 correção sem motivo ou com menos de 15 caracteres é recusada", async () => {
    const { pmo, personId, orgId } = await scenario();
    const base = { entityType: "person", entityId: personId, changes: { name: "Joana Silva" } };

    for (const reason of ["", "curto demais!!"]) {
      const res = await s.call(pmo, "POST", "/api/corrections", { ...base, reason });
      expect(res.statusCode, `motivo "${reason}"`).toBe(422);
      expect(res.json().code).toBe("COR-03");
    }
    const missing = await s.call(pmo, "POST", "/api/corrections", base);
    expect(missing.statusCode).toBe(422);
    expect(missing.json().code).toBe("COR-03");

    const ok = await s.call(pmo, "POST", "/api/corrections", { ...base, reason: "x".repeat(15) });
    expect(ok.statusCode).toBe(200);
    const { rows } = await s.ownerQuery(orgId, "select name from person where id = $1", [personId]);
    expect(rows[0]!.name).toBe("Joana Silva");
  });

  test("COR-03 correção grava auditoria como correction, com motivo e autor", async () => {
    const { pmo, personId, orgId, users } = await scenario();
    const res = await s.call(pmo, "POST", "/api/corrections", {
      entityType: "person",
      entityId: personId,
      changes: { name: "Joana Silva" },
      reason: REASON,
    });
    expect(res.statusCode).toBe(200);
    const { rows } = await s.ownerQuery(
      orgId,
      "select action, reason, actor_user_id, before->>'name' as b, after->>'name' as a from audit_log where entity_id = $1 order by id desc limit 1",
      [personId],
    );
    expect(rows[0]).toMatchObject({
      action: "correction",
      reason: REASON,
      actor_user_id: users.pmo!.userId,
      b: "Joana Sliva",
      a: "Joana Silva",
    });
  });

  // Decisão do Igor (03/12/2026): sem valor diferente do atual não há o que corrigir.
  test("COR-02 correção sem nenhum valor diferente do atual é recusada e nada é gravado", async () => {
    const { pmo, personId, orgId } = await scenario();
    const count = async () =>
      (await s.ownerQuery(orgId, "select count(*)::int as n from audit_log where org_id = $1 and action = 'correction'", [orgId]))
        .rows[0]!.n as number;
    const before = await count();

    const res = await s.call(pmo, "POST", "/api/corrections", {
      entityType: "person",
      entityId: personId,
      changes: { name: "Joana Sliva", hours_per_week: 40 },
      reason: REASON,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: "COR-02", missing: ["Ao menos um campo com valor diferente do atual"] });
    expect(await count()).toBe(before);

    // Um campo diferente basta: a correção passa e é gravada.
    const ok = await s.call(pmo, "POST", "/api/corrections", {
      entityType: "person",
      entityId: personId,
      changes: { name: "Joana Silva", hours_per_week: 40 },
      reason: REASON,
    });
    expect(ok.statusCode).toBe(200);
    expect(await count()).toBe(before + 1);
  });

  // Regras transferidas (docs/progresso.md, "Regras transferidas").
  test.todo("COR-04 item baselinado corrigido exibe a marca \"corrigido\" com link para a auditoria — fatia 5");
  test.todo("COR-05 Índice de Aderência do projeto cai após uma correção — fatia 9");
});
