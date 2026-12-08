// Acesso e gestão de usuários (docs/spec/02-nucleo-comum.md §2.6).
// USR-06 (papel obrigatório): Gerente/Patrocinador na fatia 4, PO/SM na fatia 6.
import { describe, expect, test } from "vitest";
import { addViewerScope, createProject } from "../src/db/seed.js";
import { PASSWORD, setupSuite } from "./helpers.js";

const s = await setupSuite();

describe("USR", () => {
  test("USR-01 desativar o último Administrador ativo é recusado", async () => {
    const { list, orgId } = await s.newOrg(["admin", "admin"]);
    const [a1, a2] = list as [(typeof list)[0], (typeof list)[0]];
    const c1 = await s.login(a1);

    const ok = await s.call(c1, "POST", `/api/users/${a2.userId}/deactivate`);
    expect(ok.statusCode).toBe(200);

    const res = await s.call(c1, "POST", `/api/users/${a1.userId}/deactivate`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("USR-01");

    const { rows } = await s.ownerQuery(orgId, "select active from app_user where id = $1", [a1.userId]);
    expect(rows[0]!.active).toBe(true);
  });

  test("USR-02 token de usuário desativado retorna 401 na próxima chamada", async () => {
    const { users } = await s.newOrg(["admin", "contributor"]);
    const admin = await s.login(users.admin!);
    const colab = await s.login(users.contributor!);
    expect((await s.call(colab, "GET", "/api/auth/me")).statusCode).toBe(200);

    const off = await s.call(admin, "POST", `/api/users/${users.contributor!.userId}/deactivate`);
    expect(off.statusCode).toBe(200);
    expect((await s.call(colab, "GET", "/api/auth/me")).statusCode).toBe(401);

    const relogin = await s.app.inject({ method: "POST", url: "/api/auth/login", payload: users.contributor! });
    expect(relogin.statusCode).toBe(401);
  });

  test("USR-03 ninguém altera o próprio perfil global", async () => {
    const { users, orgId } = await s.newOrg(["admin", "admin"]);
    const admin = await s.login(users.admin!);
    const res = await s.call(admin, "PATCH", `/api/users/${users.admin!.userId}/role`, { globalRole: "pmo" });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("USR-03");
    const { rows } = await s.ownerQuery(orgId, "select global_role from app_user where id = $1", [users.admin!.userId]);
    expect(rows[0]!.global_role).toBe("admin");
  });

  test("USR-04 mudança de perfil, desativação e redefinição de senha geram auditoria com antes/depois", async () => {
    const { users, orgId } = await s.newOrg(["admin", "contributor"]);
    const admin = await s.login(users.admin!);
    const target = users.contributor!.userId;

    expect((await s.call(admin, "PATCH", `/api/users/${target}/role`, { globalRole: "manager" })).statusCode).toBe(200);
    expect((await s.call(admin, "POST", `/api/users/${target}/deactivate`)).statusCode).toBe(200);
    expect((await s.call(admin, "POST", `/api/users/${target}/reactivate`)).statusCode).toBe(200);
    expect(
      (await s.call(admin, "POST", `/api/users/${target}/reset-password`, { temporaryPassword: "nova-provisoria-1" }))
        .statusCode,
    ).toBe(200);

    const { rows } = await s.ownerQuery(
      orgId,
      "select before, after, actor_user_id from audit_log where entity_type = 'app_user' and entity_id = $1 and action = 'update' order by id",
      [target],
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]!.before.global_role).toBe("contributor");
    expect(rows[0]!.after.global_role).toBe("manager");
    expect(rows[1]!.after.active).toBe(false);
    expect(rows[2]!.after.active).toBe(true);
    expect(rows[3]!.after.password_changed).toBe(true);
    expect(rows[3]!.after.must_change_password).toBe(true);
    for (const r of rows) {
      expect(r.actor_user_id).toBe(users.admin!.userId);
      expect(JSON.stringify(r)).not.toMatch(/password_hash|\$argon2/);
    }

    const history = await s.call(admin, "GET", `/api/users/${target}/history`);
    expect(history.statusCode).toBe(200);
    expect(history.json().length).toBeGreaterThanOrEqual(4);
  });

  test("USR-05 Colaborador não acessa projeto alheio nem por URL direta", async () => {
    const { orgId, users } = await s.newOrg(["admin", "pmo", "manager", "contributor", "viewer"]);
    const mine = await createProject(s.owner, orgId, {
      code: "MEU-1",
      name: "Projeto do colaborador",
      type: "simple",
      members: [{ personId: users.contributor!.personId, role: "member" }],
    });
    const other = await createProject(s.owner, orgId, { code: "OUT-1", name: "Projeto alheio", type: "simple" });
    await addViewerScope(s.owner, orgId, users.viewer!.userId, other);

    const ids = (r: { json: () => { id: string }[] }) => r.json().map((p) => p.id).sort();

    const colab = await s.login(users.contributor!);
    expect(ids(await s.call(colab, "GET", "/api/projects"))).toEqual([mine]);
    expect((await s.call(colab, "GET", `/api/projects/${mine}`)).statusCode).toBe(200);
    const denied = await s.call(colab, "GET", `/api/projects/${other}`);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe("USR-05");

    const leitor = await s.login(users.viewer!);
    expect(ids(await s.call(leitor, "GET", "/api/projects"))).toEqual([other]);
    expect((await s.call(leitor, "GET", `/api/projects/${mine}`)).statusCode).toBe(403);

    const pmo = await s.login(users.pmo!);
    expect(ids(await s.call(pmo, "GET", "/api/projects"))).toEqual([mine, other].sort());

    // Admin é perfil técnico: sem papel no projeto, não vê conteúdo.
    const admin = await s.login(users.admin!);
    expect(ids(await s.call(admin, "GET", "/api/projects"))).toEqual([]);
    expect((await s.call(admin, "GET", `/api/projects/${mine}`)).statusCode).toBe(403);
  });

  test("USR-07 senha com menos de 10 caracteres é recusada", async () => {
    const { users } = await s.newOrg(["admin", "contributor"]);
    const admin = await s.login(users.admin!);
    const person = await s.call(admin, "POST", "/api/persons", { name: "Nina Nova", email: "nina@exemplo.test" });

    const short = await s.call(admin, "POST", "/api/users", {
      personId: person.json().id,
      username: `nina-${person.json().id.slice(-6)}`,
      globalRole: "contributor",
      temporaryPassword: "123456789",
    });
    expect(short.statusCode).toBe(422);
    expect(short.json().code).toBe("USR-07");

    const colab = await s.login(users.contributor!);
    const change = await s.call(colab, "POST", "/api/auth/change-password", {
      currentPassword: PASSWORD,
      newPassword: "curta",
    });
    expect(change.statusCode).toBe(422);
    expect(change.json().code).toBe("USR-07");
  });

  test("USR-07 sexta tentativa em sequência é recusada mesmo com senha certa", async () => {
    const { users, orgId } = await s.newOrg(["contributor"]);
    const u = users.contributor!;
    for (let i = 0; i < 5; i++) {
      const r = await s.app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: u.username, password: "senha-errada-000" },
      });
      // A 5ª falha já aplica o bloqueio e avisa (423).
      expect(r.statusCode).toBe(i < 4 ? 401 : 423);
    }
    const sixth = await s.app.inject({ method: "POST", url: "/api/auth/login", payload: u });
    expect(sixth.statusCode).toBe(423);
    expect(sixth.json().code).toBe("USR-07");

    const { rows } = await s.ownerQuery(orgId, "select locked_until > now() + interval '14 minutes' as locked from app_user where id = $1", [u.userId]);
    expect(rows[0]!.locked).toBe(true);

    // Passados os 15 minutos, a senha certa entra e o contador zera.
    await s.ownerQuery(orgId, "update app_user set locked_until = now() - interval '1 second' where id = $1", [u.userId]);
    const after = await s.app.inject({ method: "POST", url: "/api/auth/login", payload: u });
    expect(after.statusCode).toBe(200);
    const reset = await s.ownerQuery(orgId, "select failed_attempts, locked_until from app_user where id = $1", [u.userId]);
    expect(reset.rows[0]).toMatchObject({ failed_attempts: 0, locked_until: null });
  });

  test("USR-07 tentativas em paralelo não passam do limite de 5", async () => {
    const { users, orgId } = await s.newOrg(["contributor"]);
    const u = users.contributor!;
    const wrong = { username: u.username, password: "senha-errada-000" };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => s.app.inject({ method: "POST", url: "/api/auth/login", payload: wrong })),
    );
    expect(results.filter((r) => r.statusCode === 401).length).toBeLessThanOrEqual(4);
    const { rows } = await s.ownerQuery(orgId, "select failed_attempts, locked_until > now() as locked from app_user where id = $1", [u.userId]);
    expect(rows[0]).toMatchObject({ failed_attempts: 5, locked: true });
    expect((await s.app.inject({ method: "POST", url: "/api/auth/login", payload: u })).statusCode).toBe(423);
  });

  test("§2.6 senha provisória exige troca no primeiro acesso antes de qualquer outra ação", async () => {
    const { users } = await s.newOrg(["admin"]);
    const admin = await s.login(users.admin!);
    const person = await s.call(admin, "POST", "/api/persons", { name: "Otto Novo", email: "otto@exemplo.test" });
    const username = `otto-${person.json().id.slice(-6)}`;
    const created = await s.call(admin, "POST", "/api/users", {
      personId: person.json().id,
      username,
      globalRole: "contributor",
      temporaryPassword: "provisoria-otto",
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().mustChangePassword).toBe(true);

    const otto = await s.login({ username, password: "provisoria-otto" });
    const blocked = await s.call(otto, "GET", "/api/persons");
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().missing).toContain("Trocar a senha provisória");

    const change = await s.call(otto, "POST", "/api/auth/change-password", {
      currentPassword: "provisoria-otto",
      newPassword: "minha-senha-forte",
    });
    expect(change.statusCode).toBe(204);
    expect((await s.call(otto, "GET", "/api/persons")).statusCode).toBe(200);
  });

  test("USR-02 admin encerra sessões ativas e o token deixa de valer", async () => {
    const { users } = await s.newOrg(["admin", "manager"]);
    const admin = await s.login(users.admin!);
    const gestor = await s.login(users.manager!);
    const r = await s.call(admin, "POST", `/api/users/${users.manager!.userId}/revoke-sessions`);
    expect(r.statusCode).toBe(200);
    expect((await s.call(gestor, "GET", "/api/auth/me")).statusCode).toBe(401);
  });

  // Decisões do Igor (03/12/2026) sobre redefinição e troca de senha.
  test("USR-02 redefinir a senha encerra na hora as sessões abertas do usuário", async () => {
    const { users } = await s.newOrg(["admin", "contributor"]);
    const admin = await s.login(users.admin!);
    const colab = await s.login(users.contributor!);
    expect((await s.call(colab, "GET", "/api/auth/me")).statusCode).toBe(200);

    const r = await s.call(admin, "POST", `/api/users/${users.contributor!.userId}/reset-password`, {
      temporaryPassword: "provisoria-nova-1",
    });
    expect(r.statusCode).toBe(200);
    expect((await s.call(colab, "GET", "/api/auth/me")).statusCode).toBe(401);
  });

  test("USR-07 redefinir a senha desbloqueia o usuário bloqueado por tentativas", async () => {
    const { users, orgId } = await s.newOrg(["admin", "contributor"]);
    const u = users.contributor!;
    for (let i = 0; i < 5; i++) {
      await s.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: u.username, password: "senha-errada-000" } });
    }
    expect((await s.app.inject({ method: "POST", url: "/api/auth/login", payload: u })).statusCode).toBe(423);

    const admin = await s.login(users.admin!);
    const r = await s.call(admin, "POST", `/api/users/${u.userId}/reset-password`, { temporaryPassword: "provisoria-nova-1" });
    expect(r.statusCode).toBe(200);
    const { rows } = await s.ownerQuery(orgId, "select failed_attempts, locked_until from app_user where id = $1", [u.userId]);
    expect(rows[0]).toMatchObject({ failed_attempts: 0, locked_until: null });

    const login = await s.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: u.username, password: "provisoria-nova-1" },
    });
    expect(login.statusCode).toBe(200);
  });

  test("USR-07 errar a senha atual na troca de senha conta para o bloqueio de 5 tentativas", async () => {
    const { users, orgId } = await s.newOrg(["contributor"]);
    const u = users.contributor!;
    const colab = await s.login(u);
    const wrong = { currentPassword: "senha-atual-errada", newPassword: "nova-senha-forte-1" };

    for (let i = 0; i < 4; i++) {
      const r = await s.call(colab, "POST", "/api/auth/change-password", wrong);
      expect(r.statusCode).toBe(422);
    }
    const fifth = await s.call(colab, "POST", "/api/auth/change-password", wrong);
    expect(fifth.statusCode).toBe(423);
    expect(fifth.json().code).toBe("USR-07");

    // Bloqueado: nem a senha atual certa troca, e o login também é recusado.
    const right = await s.call(colab, "POST", "/api/auth/change-password", { ...wrong, currentPassword: u.password });
    expect(right.statusCode).toBe(423);
    expect((await s.app.inject({ method: "POST", url: "/api/auth/login", payload: u })).statusCode).toBe(423);

    const { rows } = await s.ownerQuery(orgId, "select failed_attempts, locked_until > now() as locked from app_user where id = $1", [u.userId]);
    expect(rows[0]).toMatchObject({ failed_attempts: 5, locked: true });
  });

  test("USR-01 arquivar a Pessoa do último Administrador ativo é recusado", async () => {
    const { users, orgId } = await s.newOrg(["admin", "pmo"]);
    const pmo = await s.login(users.pmo!);
    const res = await s.call(pmo, "DELETE", `/api/persons/${users.admin!.personId}`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("USR-01");
    const { rows } = await s.ownerQuery(orgId, "select archived_at from person where id = $1", [users.admin!.personId]);
    expect(rows[0]!.archived_at).toBeNull();
    expect((await s.app.inject({ method: "POST", url: "/api/auth/login", payload: users.admin! })).statusCode).toBe(200);

    // Com outro Administrador ativo, o arquivamento passa.
    const two = await s.newOrg(["admin", "admin", "pmo"]);
    const [a1] = two.list.filter((x) => x.role === "admin");
    const pmo2 = await s.login(two.users.pmo!);
    expect((await s.call(pmo2, "DELETE", `/api/persons/${a1!.personId}`)).statusCode).toBe(200);

    // O Admin da Pessoa arquivada não conta mais: o outro passa a ser o último.
    const a2 = two.list.find((x) => x.role === "admin" && x.userId !== a1!.userId)!;
    const c2 = await s.login(a2);
    const off = await s.call(c2, "POST", `/api/users/${a2.userId}/deactivate`);
    expect(off.statusCode).toBe(409);
    expect(off.json().code).toBe("USR-01");
  });

  // Regras transferidas (docs/progresso.md, "Regras transferidas").
  test("USR-06 desativar o único PO de um Scrum ativo é recusado e indica o projeto", async () => {
    const org = await s.newOrg(["admin", "pmo", "contributor", "contributor", "contributor"]);
    const [adminU, pmoU, poU, smU, newPoU] = org.list as [
      (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    ];
    const pmo = await s.login(pmoU);
    const p = await s.call(pmo, "POST", "/api/projects", {
      code: `SC-${org.tag}`, name: "Portal", type: "scrum",
      productOwnerPersonId: poU.personId, scrumMasterPersonId: smU.personId,
    });
    expect(p.statusCode, p.body).toBe(201);
    const admin = await s.login(adminU);
    for (const u of [poU, smU]) {
      const r = await s.call(admin, "POST", `/api/users/${u.userId}/deactivate`);
      expect(r.statusCode).toBe(409);
      expect(r.json().code).toBe("USR-06");
      expect(r.json().missing[0]).toContain(`SC-${org.tag}`);
      expect(r.json().missing[0]).toContain(u === poU ? "Product Owner" : "Scrum Master");
    }
    // Depois da substituição pelo PMO (decisão do Igor, 07/12/2026), o antigo PO sai.
    const sw = await s.call(pmo, "POST", `/api/projects/${p.json().id}/scrum/roles`, {
      productOwnerPersonId: newPoU.personId, reason: "Troca de área do Product Owner",
    });
    expect(sw.statusCode, sw.body).toBe(200);
    expect((await s.call(admin, "POST", `/api/users/${poU.userId}/deactivate`)).statusCode).toBe(200);
  });

  test("USR-06 desativar o Gerente ou o Patrocinador de um Tradicional ativo é recusado e indica o projeto", async () => {
    const org = await s.newOrg(["admin", "pmo", "manager", "contributor", "manager"]);
    const [adminU, pmoU, mgrU, sponsorU, otherU] = org.list as [
      (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0], (typeof org.list)[0],
    ];
    const pmo = await s.login(pmoU);
    const p = await s.call(pmo, "POST", "/api/projects", {
      code: `TR-${org.tag}`, name: "ERP", type: "traditional", startDate: "2027-04-12",
      sponsorPersonId: sponsorU.personId, managerPersonId: mgrU.personId,
    });
    expect(p.statusCode, p.body).toBe(201);
    const admin = await s.login(adminU);
    for (const u of [mgrU, sponsorU]) {
      const r = await s.call(admin, "POST", `/api/users/${u.userId}/deactivate`);
      expect(r.statusCode).toBe(409);
      expect(r.json().code).toBe("USR-06");
      expect(r.json().missing[0]).toContain(`TR-${org.tag}`);
      const { rows } = await s.ownerQuery(org.orgId, "select active from app_user where id = $1", [u.userId]);
      expect(rows[0]!.active).toBe(true);
      // Arquivar a Pessoa também é recusado.
      const arch = await s.call(pmo, "DELETE", `/api/persons/${u.personId}`);
      expect(arch.statusCode).toBe(409);
      expect(arch.json().code).toBe("USR-06");
    }
    // Inativar a Pessoa pelo cadastro também é recusado.
    const inactive = await s.call(pmo, "PATCH", `/api/persons/${mgrU.personId}`, { active: false });
    expect(inactive.statusCode).toBe(409);
    expect(inactive.json().code).toBe("USR-06");
    // Quem não ocupa papel obrigatório é desativado normalmente.
    expect((await s.call(admin, "POST", `/api/users/${otherU.userId}/deactivate`)).statusCode).toBe(200);
  });
});
