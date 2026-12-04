// Regras do núcleo (docs/spec/02-nucleo-comum.md §2.3).
// NUC-06 e NUC-07 vieram na fatia 2 (alocação, rate card, horas).
import { describe, expect, test } from "vitest";
import type { ProjectRole } from "@sprezza/shared";
import { createProject, createTask } from "../src/db/seed.js";
import { setupSuite } from "./helpers.js";

const s = await setupSuite();

describe("NUC", () => {
  test("NUC-01 escrita sem permissão retorna 403 e não grava", async () => {
    const { orgId, users } = await s.newOrg(["admin", "contributor", "viewer"]);
    const count = async () =>
      Number((await s.ownerQuery(orgId, "select count(*) from person where org_id = $1", [orgId])).rows[0]!.count);
    const before = await count();

    const colab = await s.login(users.contributor!);
    const res = await s.call(colab, "POST", "/api/persons", { name: "Intrusa", email: "intrusa@exemplo.test" });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "NUC-01" });
    expect(res.json().missing.length).toBeGreaterThan(0);

    const leitor = await s.login(users.viewer!);
    const res2 = await s.call(leitor, "POST", "/api/users", {
      personId: users.viewer!.personId,
      username: "x-intruso",
      globalRole: "admin",
      temporaryPassword: "0123456789",
    });
    expect(res2.statusCode).toBe(403);

    const anon = await s.call(null, "POST", "/api/persons", { name: "Anônima", email: "anon@exemplo.test" });
    expect(anon.statusCode).toBe(401);

    expect(await count()).toBe(before);
  });

  test("NUC-02 senha guardada com argon2id e nenhuma resposta da API contém senha ou hash", async () => {
    const { orgId, users } = await s.newOrg(["admin"]);
    const admin = users.admin!;
    const leak = /password_?hash|passwordHash|\$argon2/i;

    const login = await s.app.inject({ method: "POST", url: "/api/auth/login", payload: admin });
    expect(login.statusCode).toBe(200);
    expect(login.body).not.toMatch(leak);
    const cookie = await s.login(admin);

    const created = await s.call(cookie, "POST", "/api/persons", { name: "Nova Pessoa", email: "nova@exemplo.test" });
    const newUser = await s.call(cookie, "POST", "/api/users", {
      personId: created.json().id,
      username: `novo-${orgId.slice(0, 8)}`,
      globalRole: "contributor",
      temporaryPassword: "provisoria-123",
    });
    expect(newUser.statusCode).toBe(201);

    for (const url of ["/api/auth/me", "/api/users", `/api/users/${newUser.json().id}`, `/api/users/${newUser.json().id}/history`]) {
      const r = await s.call(cookie, "GET", url);
      expect(r.statusCode, url).toBe(200);
      expect(r.body, url).not.toMatch(leak);
    }
    expect(newUser.body).not.toMatch(leak);

    const { rows } = await s.ownerQuery(orgId, "select password_hash from app_user where id = $1", [admin.userId]);
    expect(rows[0]!.password_hash).toMatch(/^\$argon2id\$/);
  });

  test("NUC-03 usuário da org B não lê nenhum registro da org A, nem por id direto", async () => {
    const a = await s.newOrg(["admin", "pmo"]);
    const b = await s.newOrg(["admin", "pmo"]);
    const pmoB = await s.login(b.users.pmo!);
    const idA = a.users.pmo!.personId;

    const byId = await s.call(pmoB, "GET", `/api/persons/${idA}`);
    expect(byId.statusCode).toBe(404);

    const list = await s.call(pmoB, "GET", "/api/persons");
    expect(list.statusCode).toBe(200);
    expect(list.json().map((p: { id: string }) => p.id)).not.toContain(idA);

    const patch = await s.call(pmoB, "PATCH", `/api/persons/${idA}`, { name: "Alterado por B" });
    expect(patch.statusCode).toBe(404);
    const { rows } = await s.ownerQuery(a.orgId, "select name from person where id = $1", [idA]);
    expect(rows[0]!.name).not.toBe("Alterado por B");

    // Direto no banco, como papel da aplicação: a RLS esconde a linha.
    const c = await s.appRole.connect();
    try {
      await c.query("BEGIN");
      await c.query("select set_config('app.org_id', $1, true)", [b.orgId]);
      const r = await c.query("select id from person where id = $1", [idA]);
      expect(r.rowCount).toBe(0);
      const audit = await c.query("select 1 from audit_log where org_id = $1", [a.orgId]);
      expect(audit.rowCount).toBe(0);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  });

  test("NUC-04 alterar qualquer campo gera auditoria com antes e depois", async () => {
    const { orgId, users } = await s.newOrg(["pmo"]);
    const pmo = await s.login(users.pmo!);
    const created = await s.call(pmo, "POST", "/api/persons", {
      name: "Rita Antes",
      email: "rita@exemplo.test",
      department: "TI",
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;

    const upd = await s.call(pmo, "PATCH", `/api/persons/${id}`, { name: "Rita Depois", department: "Operações" });
    expect(upd.statusCode).toBe(200);

    const { rows } = await s.ownerQuery(
      orgId,
      "select action, before, after, actor_user_id from audit_log where entity_type = 'person' and entity_id = $1 order by id",
      [id],
    );
    expect(rows.map((r) => r.action)).toEqual(["insert", "update"]);
    const update = rows[1]!;
    expect(update.before.name).toBe("Rita Antes");
    expect(update.after.name).toBe("Rita Depois");
    expect(update.before.department).toBe("TI");
    expect(update.after.department).toBe("Operações");
    expect(update.actor_user_id).toBe(users.pmo!.userId);
  });

  test("NUC-05 UPDATE e DELETE na auditoria falham até para o administrador do banco", async () => {
    const { orgId } = await s.newOrg(["admin"]);

    for (const stmt of ["update audit_log set reason = 'x'", "delete from audit_log"]) {
      // papel da aplicação
      const c = await s.appRole.connect();
      try {
        await c.query("BEGIN");
        await c.query("select set_config('app.org_id', $1, true)", [orgId]);
        await expect(c.query(stmt)).rejects.toThrow();
        await c.query("ROLLBACK");
      } finally {
        c.release();
      }
      // dono do banco (superusuário no contêiner)
      await expect(s.owner.query(`${stmt} where org_id = $1`, [orgId])).rejects.toThrow(/NUC-05/);
    }
    await expect(s.owner.query("truncate audit_log")).rejects.toThrow(/NUC-05/);

    const { rows } = await s.ownerQuery(orgId, "select count(*) from audit_log where org_id = $1", [orgId]);
    expect(Number(rows[0]!.count)).toBeGreaterThan(0);
  });

  test("NUC-08 excluir registro com histórico arquiva e mantém a auditoria", async () => {
    const { orgId, users } = await s.newOrg(["pmo"]);
    const pmo = await s.login(users.pmo!);
    const created = await s.call(pmo, "POST", "/api/persons", { name: "Arquivável", email: "arq@exemplo.test" });
    const id = created.json().id;
    await s.call(pmo, "PATCH", `/api/persons/${id}`, { jobTitle: "Analista" });

    const del = await s.call(pmo, "DELETE", `/api/persons/${id}`);
    expect(del.statusCode).toBe(200);

    const { rows } = await s.ownerQuery(orgId, "select archived_at from person where id = $1", [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.archived_at).not.toBeNull();

    const audit = await s.ownerQuery(
      orgId,
      "select action from audit_log where entity_type = 'person' and entity_id = $1 order by id",
      [id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(["insert", "update", "update"]);

    const list = await s.call(pmo, "GET", "/api/persons");
    expect(list.json().map((p: { id: string }) => p.id)).not.toContain(id);

    // O papel da aplicação não tem DELETE físico.
    const c = await s.appRole.connect();
    try {
      await c.query("BEGIN");
      await c.query("select set_config('app.org_id', $1, true)", [orgId]);
      await expect(c.query("delete from person where id = $1", [id])).rejects.toThrow(/permission denied/);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
  });

  test("NUC-08 Pessoa arquivada: o usuário dela perde a sessão e não entra mais", async () => {
    const { users } = await s.newOrg(["pmo", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const colab = await s.login(users.contributor!);
    expect((await s.call(colab, "GET", "/api/auth/me")).statusCode).toBe(200);

    const del = await s.call(pmo, "DELETE", `/api/persons/${users.contributor!.personId}`);
    expect(del.statusCode).toBe(200);

    expect((await s.call(colab, "GET", "/api/auth/me")).statusCode).toBe(401);
    const relogin = await s.app.inject({ method: "POST", url: "/api/auth/login", payload: users.contributor! });
    expect(relogin.statusCode).toBe(401);
  });

});

// ---------------------------------------------------------------------------
// Fatia 2: alocação (NUC-06), rate card e apontamento de horas (NUC-07).
// Decisões do Igor (03/12/2026): alerta NUC-06 persistido em `alert`, um aberto
// por pessoa, não bloqueia; ausência fora da NUC-06; sem valor/hora vigente o
// apontamento é recusado (422 NUC-07); cada pessoa aponta só as próprias horas;
// alocação por PMO ou Gestor que é Gerente/Responsável; valores e custos só PMO.
// ---------------------------------------------------------------------------

type Member = { personId: string; role: ProjectRole };
// Fatia 3: apontamento tem exatamente um alvo; cada projeto de teste ganha uma tarefa.
const tasks = new Map<string, string>();
const taskOf = (projectId: string) => tasks.get(projectId)!;
async function project(orgId: string, code: string, members: Member[] = []) {
  const id = await createProject(s.owner, orgId, { code, name: `Projeto ${code}`, type: "traditional", members });
  tasks.set(id, await createTask(s.owner, orgId, { projectId: id, name: `Tarefa de ${code}` }));
  return id;
}

async function openAlerts(orgId: string, personId: string) {
  const { rows } = await s.ownerQuery(
    orgId,
    "select id, severity, title from alert where rule_code = 'NUC-06' and entity_id = $1 and resolved_at is null",
    [personId],
  );
  return rows;
}

describe("NUC-06 sobrecarga de alocação", () => {
  test("NUC-06 alocar 60% + 50% sobrepostos gera alerta de sobrecarga", async () => {
    const { orgId, users } = await s.newOrg(["pmo", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const c = users.contributor!.personId;
    const a = await project(orgId, "A");
    const b = await project(orgId, "B");

    const r1 = await s.call(pmo, "POST", `/api/projects/${a}/members`, {
      personId: c, role: "team_member", allocationPct: 60, startDate: "2027-01-01", endDate: "2027-03-31",
    });
    expect(r1.statusCode).toBe(201);
    expect(r1.json().warnings).toEqual([]);
    expect(await openAlerts(orgId, c)).toHaveLength(0);

    // Sobrepõe em março: 110%. É alerta, não bloqueio: grava e avisa.
    const r2 = await s.call(pmo, "POST", `/api/projects/${b}/members`, {
      personId: c, role: "team_member", allocationPct: 50, startDate: "2027-03-01", endDate: "2027-06-30",
    });
    expect(r2.statusCode).toBe(201);
    expect(r2.json().member.id).toBeTruthy();
    expect(r2.json().warnings).toEqual([expect.objectContaining({ code: "NUC-06" })]);

    const alerts = await openAlerts(orgId, c);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.severity).toBe("warning");

    const list = await s.call(pmo, "GET", "/api/alerts");
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ ruleCode: "NUC-06", entityId: c, resolvedAt: null })]),
    );

    // Arquivar uma das alocações faz a condição sumir: o alerta se resolve.
    const del = await s.call(pmo, "DELETE", `/api/projects/${b}/members/${r2.json().member.id}`);
    expect(del.statusCode).toBe(200);
    expect(await openAlerts(orgId, c)).toHaveLength(0);
    const { rows } = await s.ownerQuery(
      orgId,
      "select resolved_at from alert where rule_code = 'NUC-06' and entity_id = $1",
      [c],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.resolved_at).not.toBeNull();
  });

  test("NUC-06 períodos sem sobreposição ou soma de exatamente 100% não geram alerta", async () => {
    const { orgId, users } = await s.newOrg(["pmo", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const c = users.contributor!.personId;
    const [a, b, x] = [await project(orgId, "A"), await project(orgId, "B"), await project(orgId, "X")];

    await s.call(pmo, "POST", `/api/projects/${a}/members`, {
      personId: c, role: "team_member", allocationPct: 60, startDate: "2027-01-01", endDate: "2027-02-28",
    });
    const r = await s.call(pmo, "POST", `/api/projects/${b}/members`, {
      personId: c, role: "team_member", allocationPct: 50, startDate: "2027-03-01", endDate: "2027-04-30",
    });
    expect(r.json().warnings).toEqual([]);
    const r2 = await s.call(pmo, "POST", `/api/projects/${x}/members`, {
      personId: c, role: "team_member", allocationPct: 40, startDate: "2027-01-15", endDate: "2027-01-31",
    });
    expect(r2.statusCode).toBe(201);
    expect(r2.json().warnings).toEqual([]);
    expect(await openAlerts(orgId, c)).toHaveLength(0);
  });

  test("NUC-06 um só alerta aberto por pessoa, mesmo com várias sobrecargas", async () => {
    const { orgId, users } = await s.newOrg(["pmo", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const c = users.contributor!.personId;
    for (const code of ["A", "B", "C"]) {
      const id = await project(orgId, code);
      await s.call(pmo, "POST", `/api/projects/${id}/members`, { personId: c, role: "member", allocationPct: 60 });
    }
    expect(await openAlerts(orgId, c)).toHaveLength(1);
  });

  test("NUC-06 correção de registro na alocação e arquivamento da pessoa reavaliam o alerta", async () => {
    const { orgId, users } = await s.newOrg(["pmo", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const c = users.contributor!.personId;
    const a = await project(orgId, "A");
    const b = await project(orgId, "B");
    await s.call(pmo, "POST", `/api/projects/${a}/members`, { personId: c, role: "member", allocationPct: 60 });
    const m = await s.call(pmo, "POST", `/api/projects/${b}/members`, { personId: c, role: "member", allocationPct: 30 });

    const fix = await s.call(pmo, "POST", "/api/corrections", {
      entityType: "project_member",
      entityId: m.json().member.id,
      changes: { allocation_pct: 50 },
      reason: "Percentual digitado errado no cadastro",
    });
    expect(fix.statusCode).toBe(200);
    expect(fix.json().warnings).toEqual([expect.objectContaining({ code: "NUC-06" })]);
    expect(await openAlerts(orgId, c)).toHaveLength(1);

    expect((await s.call(pmo, "DELETE", `/api/persons/${c}`)).statusCode).toBe(200);
    expect(await openAlerts(orgId, c)).toHaveLength(0);
  });

  test("NUC-06 editar a alocação reavalia a sobrecarga", async () => {
    const { orgId, users } = await s.newOrg(["pmo", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const c = users.contributor!.personId;
    const a = await project(orgId, "A");
    const b = await project(orgId, "B");
    await s.call(pmo, "POST", `/api/projects/${a}/members`, { personId: c, role: "member", allocationPct: 60 });
    const m = await s.call(pmo, "POST", `/api/projects/${b}/members`, { personId: c, role: "member", allocationPct: 30 });
    expect(m.json().warnings).toEqual([]);

    const up = await s.call(pmo, "PATCH", `/api/projects/${b}/members/${m.json().member.id}`, { allocationPct: 50 });
    expect(up.statusCode).toBe(200);
    expect(up.json().warnings).toEqual([expect.objectContaining({ code: "NUC-06" })]);
    expect(await openAlerts(orgId, c)).toHaveLength(1);

    const down = await s.call(pmo, "PATCH", `/api/projects/${b}/members/${m.json().member.id}`, { allocationPct: 40 });
    expect(down.json().warnings).toEqual([]);
    expect(await openAlerts(orgId, c)).toHaveLength(0);
  });
});

describe("NUC-07 custo de horas pelo valor/hora vigente", () => {
  async function scenario() {
    const org = await s.newOrg(["pmo", "contributor", "contributor"]);
    const pmo = await s.login(org.users.pmo!);
    const [, c, d] = org.list;
    for (const p of [c!, d!]) await s.call(pmo, "PATCH", `/api/persons/${p.personId}`, { jobTitle: "Analista" });
    const proj = await project(org.orgId, "H", [
      { personId: c!.personId, role: "team_member" },
      { personId: d!.personId, role: "team_member" },
    ]);
    return { ...org, pmo, c: c!, d: d!, proj };
  }

  const costOf = async (orgId: string, id: string) => {
    const { rows } = await s.ownerQuery(orgId, "select hourly_rate_applied, cost from time_entry where id = $1", [id]);
    return { rate: Number(rows[0]!.hourly_rate_applied), cost: Number(rows[0]!.cost) };
  };

  test("NUC-07 mudar o rate card não altera o custo de horas já apontadas", async () => {
    const { orgId, pmo, c, proj } = await scenario();
    const card = await s.call(pmo, "POST", "/api/rate-cards", {
      personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01", validTo: "2027-01-31",
    });
    expect(card.statusCode).toBe(201);

    const colab = await s.login(c);
    const e1 = await s.call(colab, "POST", "/api/time-entries", {
      projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 8, description: "Levantamento",
    });
    expect(e1.statusCode).toBe(201);
    expect(await costOf(orgId, e1.json().id)).toEqual({ rate: 100, cost: 800 });

    // Nova vigência a partir de fevereiro e edição do valor da vigência antiga.
    const next = await s.call(pmo, "POST", "/api/rate-cards", {
      personId: c.personId, hourlyRate: 150, validFrom: "2027-02-01",
    });
    expect(next.statusCode).toBe(201);
    const edit = await s.call(pmo, "PATCH", `/api/rate-cards/${card.json().id}`, { hourlyRate: 120 });
    expect(edit.statusCode).toBe(200);

    expect(await costOf(orgId, e1.json().id)).toEqual({ rate: 100, cost: 800 });

    const e2 = await s.call(colab, "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-02-05", hours: 8 });
    expect(e2.statusCode).toBe(201);
    expect(await costOf(orgId, e2.json().id)).toEqual({ rate: 150, cost: 1200 });
  });

  test("NUC-07 o valor/hora da pessoa tem prioridade sobre o do cargo", async () => {
    const { orgId, pmo, c, d, proj } = await scenario();
    await s.call(pmo, "POST", "/api/rate-cards", { jobTitle: "Analista", hourlyRate: 80, validFrom: "2027-01-01" });
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01" });

    const ec = await s.call(await s.login(c), "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 2.5 });
    const ed = await s.call(await s.login(d), "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 2.5 });
    expect(await costOf(orgId, ec.json().id)).toEqual({ rate: 100, cost: 250 });
    expect(await costOf(orgId, ed.json().id)).toEqual({ rate: 80, cost: 200 });
  });

  test("NUC-07 sem valor/hora vigente na data o apontamento é recusado", async () => {
    const { orgId, pmo, c, proj } = await scenario();
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const res = await s.call(await s.login(c), "POST", "/api/time-entries", {
      projectId: proj, taskId: taskOf(proj), workDate: "2026-12-15", hours: 4,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: "NUC-07" });
    expect(res.json().missing[0]).toMatch(/Valor\/hora vigente para .+ em 15\/12\/2026/);
    const { rows } = await s.ownerQuery(orgId, "select count(*) from time_entry where person_id = $1", [c.personId]);
    expect(Number(rows[0]!.count)).toBe(0);
  });

  test("NUC-07 mudar a data do apontamento recalcula pela vigência da nova data", async () => {
    const { orgId, pmo, c, proj } = await scenario();
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01", validTo: "2027-01-31" });
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 150, validFrom: "2027-02-01" });
    const colab = await s.login(c);
    const e = await s.call(colab, "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 8 });
    const up = await s.call(colab, "PATCH", `/api/time-entries/${e.json().id}`, { workDate: "2027-02-10", hours: 4 });
    expect(up.statusCode).toBe(200);
    expect(await costOf(orgId, e.json().id)).toEqual({ rate: 150, cost: 600 });
  });

  test("NUC-07 mudar só as horas mantém a taxa congelada, mesmo após editar o rate card", async () => {
    const { orgId, pmo, c, proj } = await scenario();
    const card = await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const colab = await s.login(c);
    const e = await s.call(colab, "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 8 });
    // Muda valor e vigência do rate card.
    await s.call(pmo, "PATCH", `/api/rate-cards/${card.json().id}`, { hourlyRate: 130, validFrom: "2026-12-01" });
    const up = await s.call(colab, "PATCH", `/api/time-entries/${e.json().id}`, { hours: 4, description: "Revisado" });
    expect(up.statusCode).toBe(200);
    expect(await costOf(orgId, e.json().id)).toEqual({ rate: 100, cost: 400 });
  });

  test("NUC-07 mudar a data para um dia sem valor/hora vigente é recusado e nada muda", async () => {
    const { orgId, pmo, c, proj } = await scenario();
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const colab = await s.login(c);
    const e = await s.call(colab, "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 8 });
    const up = await s.call(colab, "PATCH", `/api/time-entries/${e.json().id}`, { workDate: "2026-12-20" });
    expect(up.statusCode).toBe(422);
    expect(up.json().code).toBe("NUC-07");
    const { rows } = await s.ownerQuery(orgId, "select work_date::text as d from time_entry where id = $1", [e.json().id]);
    expect(rows[0]!.d).toBe("2027-01-10");
  });

  test("NUC-07 horas só em projeto ativo: encerrado ou cancelado recusa apontar, editar e arquivar", async () => {
    const { orgId, pmo, c, proj } = await scenario();
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const colab = await s.login(c);
    const e = await s.call(colab, "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 8 });
    expect(e.statusCode).toBe(201);
    await s.ownerQuery(orgId, "update project set status = 'closed' where id = $1", [proj]);

    const add = await s.call(colab, "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-11", hours: 1 });
    expect(add.statusCode).toBe(422);
    expect(add.json().missing).toEqual(["Projeto ativo (situação atual: Encerrado)"]);
    expect((await s.call(colab, "PATCH", `/api/time-entries/${e.json().id}`, { hours: 2 })).statusCode).toBe(422);
    expect((await s.call(colab, "DELETE", `/api/time-entries/${e.json().id}`)).statusCode).toBe(422);
    expect(await costOf(orgId, e.json().id)).toEqual({ rate: 100, cost: 800 });
  });

  test("NUC-07 vigências sobrepostas para a mesma pessoa são recusadas", async () => {
    const { pmo, c } = await scenario();
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const dup = await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 110, validFrom: "2027-06-01" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().missing).toContain("Vigência sem sobreposição com outro valor/hora");

    // Também ao editar a vigência de uma tabela existente.
    const later = await s.call(pmo, "POST", "/api/rate-cards", { jobTitle: "Analista", hourlyRate: 80, validFrom: "2027-01-01", validTo: "2027-01-31" });
    await s.call(pmo, "POST", "/api/rate-cards", { jobTitle: "Analista", hourlyRate: 90, validFrom: "2027-02-01" });
    const edit = await s.call(pmo, "PATCH", `/api/rate-cards/${later.json().id}`, { validTo: "2027-02-15" });
    expect(edit.statusCode).toBe(409);
  });
});

describe("NUC-01 permissões da fatia 2", () => {
  test("NUC-01 rate card: só o PMO cadastra e consulta", async () => {
    const { orgId, users } = await s.newOrg(["admin", "pmo", "manager", "contributor"]);
    for (const role of ["admin", "manager", "contributor"] as const) {
      const ck = await s.login(users[role]!);
      const w = await s.call(ck, "POST", "/api/rate-cards", { jobTitle: "Analista", hourlyRate: 80, validFrom: "2027-01-01" });
      expect(w.statusCode, role).toBe(403);
      expect(w.json().code).toBe("NUC-01");
      expect((await s.call(ck, "GET", "/api/rate-cards")).statusCode, role).toBe(403);
    }
    const { rows } = await s.ownerQuery(orgId, "select count(*) from rate_card where org_id = $1", [orgId]);
    expect(Number(rows[0]!.count)).toBe(0);
  });

  test("NUC-01 horas: cada pessoa aponta só as próprias e só em projeto do qual é membro", async () => {
    const { orgId, users, list } = await s.newOrg(["pmo", "contributor", "contributor"]);
    const [, c, other] = list;
    const pmo = await s.login(users.pmo!);
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c!.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const mine = await project(orgId, "M", [{ personId: c!.personId, role: "team_member" }]);
    const alien = await project(orgId, "N");
    const colab = await s.login(c!);

    const forOther = await s.call(colab, "POST", "/api/time-entries", {
      projectId: mine, taskId: taskOf(mine), personId: other!.personId, workDate: "2027-01-10", hours: 1,
    });
    expect(forOther.statusCode).toBe(403);
    expect(forOther.json().code).toBe("NUC-01");

    const notMember = await s.call(colab, "POST", "/api/time-entries", { projectId: alien, taskId: taskOf(alien), workDate: "2027-01-10", hours: 1 });
    expect(notMember.statusCode).toBe(403);
    expect(notMember.json()).toMatchObject({ code: "NUC-01", missing: ["Ser membro do projeto"] });

    // Nem o PMO aponta em nome de outra pessoa.
    const byPmo = await s.call(pmo, "POST", "/api/time-entries", {
      projectId: mine, taskId: taskOf(mine), personId: c!.personId, workDate: "2027-01-10", hours: 1,
    });
    expect(byPmo.statusCode).toBe(403);

    const ok = await s.call(colab, "POST", "/api/time-entries", { projectId: mine, taskId: taskOf(mine), workDate: "2027-01-10", hours: 1 });
    expect(ok.statusCode).toBe(201);
    // Editar ou arquivar apontamento alheio também é recusado.
    const otherCk = await s.login(other!);
    expect((await s.call(otherCk, "PATCH", `/api/time-entries/${ok.json().id}`, { hours: 2 })).statusCode).toBe(403);
    expect((await s.call(otherCk, "DELETE", `/api/time-entries/${ok.json().id}`)).statusCode).toBe(403);
  });

  test("NUC-01 valores/hora e custos só aparecem para o PMO", async () => {
    const { orgId, users } = await s.newOrg(["pmo", "manager", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const c = users.contributor!;
    await s.call(pmo, "POST", "/api/rate-cards", { personId: c.personId, hourlyRate: 100, validFrom: "2027-01-01" });
    const proj = await project(orgId, "C", [
      { personId: c.personId, role: "team_member" },
      { personId: users.manager!.personId, role: "project_manager" },
    ]);
    const colab = await s.login(c);
    const created = await s.call(colab, "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 3 });
    expect(created.statusCode).toBe(201);
    expect(created.json()).not.toHaveProperty("cost");
    expect(created.json()).not.toHaveProperty("hourlyRateApplied");

    const own = await s.call(colab, "GET", "/api/time-entries");
    expect(own.statusCode).toBe(200);
    expect(own.json()).toHaveLength(1);
    expect(own.body).not.toMatch(/cost|hourlyRate/);

    const mgr = await s.call(await s.login(users.manager!), "GET", `/api/time-entries?projectId=${proj}`);
    expect(mgr.statusCode).toBe(200);
    expect(mgr.json()).toHaveLength(1);
    expect(mgr.body).not.toMatch(/cost|hourlyRate/);

    const byPmo = await s.call(pmo, "GET", `/api/time-entries?projectId=${proj}`);
    expect(byPmo.json()[0]).toMatchObject({ hourlyRateApplied: "100.00", cost: "300.00" });

    // Colaborador não lista as horas do projeto inteiro.
    expect((await s.call(colab, "GET", `/api/time-entries?projectId=${proj}`)).statusCode).toBe(403);

    // Nem pela auditoria: Gestor do projeto e Admin não veem valor/hora nem custo.
    const mgrAudit = await s.call(await s.login(users.manager!), "GET", `/api/audit?projectId=${proj}`);
    expect(mgrAudit.statusCode).toBe(200);
    expect(mgrAudit.json().some((e: { entityType: string }) => e.entityType === "time_entry")).toBe(true);
    expect(mgrAudit.body).not.toMatch(/hourly_rate|"cost"/);
    const pmoAudit = await s.call(pmo, "GET", `/api/audit?projectId=${proj}`);
    expect(pmoAudit.body).toMatch(/hourly_rate_applied/);
  });

  test("NUC-01 auditoria do rate card não mostra o valor a quem não é PMO", async () => {
    const { users } = await s.newOrg(["admin", "pmo"]);
    const pmo = await s.login(users.pmo!);
    await s.call(pmo, "POST", "/api/rate-cards", { jobTitle: "Analista", hourlyRate: 80, validFrom: "2027-01-01" });
    const admin = await s.call(await s.login(users.admin!), "GET", "/api/audit?entityType=rate_card");
    expect(admin.statusCode).toBe(200);
    expect(admin.json()).toHaveLength(1);
    expect(admin.body).not.toMatch(/hourly_rate/);
  });

  test("NUC-01 Leitor não aponta horas, mesmo sendo membro do projeto", async () => {
    const { orgId, users } = await s.newOrg(["pmo", "viewer"]);
    const v = users.viewer!;
    await s.call(await s.login(users.pmo!), "POST", "/api/rate-cards", { personId: v.personId, hourlyRate: 50, validFrom: "2027-01-01" });
    const proj = await project(orgId, "L", [{ personId: v.personId, role: "viewer" }]);
    const r = await s.call(await s.login(v), "POST", "/api/time-entries", { projectId: proj, taskId: taskOf(proj), workDate: "2027-01-10", hours: 1 });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("NUC-01");
  });

  test("NUC-01 alocação: PMO ou Gestor que é Gerente/Responsável do projeto", async () => {
    const { orgId, users } = await s.newOrg(["admin", "pmo", "manager", "contributor"]);
    const m = users.manager!;
    const c = users.contributor!.personId;
    const own = await project(orgId, "G", [{ personId: m.personId, role: "project_manager" }]);
    const alien = await project(orgId, "Z", [{ personId: m.personId, role: "team_member" }]);
    const body = { personId: c, role: "team_member", allocationPct: 20 };

    for (const role of ["admin", "contributor"] as const) {
      const r = await s.call(await s.login(users[role]!), "POST", `/api/projects/${own}/members`, body);
      expect(r.statusCode, role).toBe(403);
      expect(r.json().code).toBe("NUC-01");
    }
    const mgr = await s.login(m);
    const refused = await s.call(mgr, "POST", `/api/projects/${alien}/members`, body);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().missing).toEqual(["Ser Gerente ou Responsável do projeto"]);
    expect((await s.call(mgr, "POST", `/api/projects/${own}/members`, body)).statusCode).toBe(201);
    expect((await s.call(await s.login(users.pmo!), "POST", `/api/projects/${alien}/members`, body)).statusCode).toBe(201);
  });

  test("NUC-01 ausência: Admin, PMO e Gestor cadastram; Colaborador e Leitor não", async () => {
    const { users } = await s.newOrg(["admin", "pmo", "manager", "contributor", "viewer"]);
    const body = { personId: users.contributor!.personId, startDate: "2027-07-01", endDate: "2027-07-15", reason: "vacation" };
    for (const role of ["contributor", "viewer"] as const) {
      const r = await s.call(await s.login(users[role]!), "POST", "/api/absences", body);
      expect(r.statusCode, role).toBe(403);
      expect(r.json().code).toBe("NUC-01");
    }
    for (const role of ["admin", "pmo", "manager"] as const) {
      const r = await s.call(await s.login(users[role]!), "POST", "/api/absences", body);
      expect(r.statusCode, role).toBe(201);
    }

    // Decisão do Igor (03/12/2026): todos veem o período; o motivo, só quem mantém.
    for (const role of ["contributor", "viewer"] as const) {
      const r = await s.call(await s.login(users[role]!), "GET", "/api/absences");
      expect(r.statusCode, role).toBe(200);
      expect(r.json()).toHaveLength(3);
      expect(r.json().every((a: { reason: unknown; startDate: string }) => a.reason === null && a.startDate === "2027-07-01")).toBe(true);
    }
    const pmoList = await s.call(await s.login(users.pmo!), "GET", "/api/absences");
    expect(pmoList.json()[0].reason).toBe("vacation");
  });
});

describe("NUC-03 isolamento das tabelas da fatia 2", () => {
  test("NUC-03 org B não lê apontamentos nem alertas da org A", async () => {
    const a = await s.newOrg(["pmo", "contributor"]);
    const b = await s.newOrg(["pmo"]);
    const pmoA = await s.login(a.users.pmo!);
    const c = a.users.contributor!.personId;
    await s.call(pmoA, "POST", "/api/rate-cards", { personId: c, hourlyRate: 100, validFrom: "2027-01-01" });
    const p1 = await project(a.orgId, "A1", [{ personId: c, role: "member" }]);
    const p2 = await project(a.orgId, "A2");
    const m1 = await s.call(pmoA, "POST", `/api/projects/${p2}/members`, { personId: c, role: "member", allocationPct: 80 });
    expect(m1.statusCode).toBe(201);
    const m2 = await s.call(pmoA, "POST", `/api/projects/${p1}/members`, { personId: c, role: "team_member", allocationPct: 80 });
    expect(m2.json().warnings).toHaveLength(1);
    const entry = await s.call(await s.login(a.users.contributor!), "POST", "/api/time-entries", {
      projectId: p1, taskId: taskOf(p1), workDate: "2027-01-10", hours: 1,
    });
    expect(entry.statusCode).toBe(201);

    const pmoB = await s.login(b.users.pmo!);
    expect((await s.call(pmoB, "GET", `/api/time-entries/${entry.json().id}`)).statusCode).toBe(404);
    expect((await s.call(pmoB, "GET", "/api/alerts")).json()).toEqual([]);
    expect((await s.call(pmoB, "GET", "/api/rate-cards")).json()).toEqual([]);

    const conn = await s.appRole.connect();
    try {
      await conn.query("BEGIN");
      await conn.query("select set_config('app.org_id', $1, true)", [b.orgId]);
      expect((await conn.query("select 1 from time_entry")).rowCount).toBe(0);
      expect((await conn.query("select 1 from alert")).rowCount).toBe(0);
      await conn.query("ROLLBACK");
    } finally {
      conn.release();
    }
  });
});
