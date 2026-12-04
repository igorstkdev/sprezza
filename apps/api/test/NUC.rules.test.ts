// Regras do núcleo (docs/spec/02-nucleo-comum.md §2.3).
// NUC-06 e NUC-07 entram na fatia 2 (alocação, rate card, horas).
import { describe, expect, test } from "vitest";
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

  // Regras transferidas (docs/progresso.md, "Regras transferidas").
  test.todo("NUC-06 alocar 60% + 50% sobrepostos gera alerta de sobrecarga — fatia 2");
  test.todo("NUC-07 mudar o rate card não altera o custo de horas já apontadas — fatia 2");
});
