// Pedido do Igor (14/12/2026): perfil Proprietário (USR-08), perfil do usuário (USR-09),
// empresas do grupo (GRP-01 a 05) e configuração do ambiente (CFG-01, CFG-02).
import { describe, expect, test } from "vitest";
import { createProject, createUser } from "../src/db/seed.js";
import { PASSWORD, setupSuite } from "./helpers.js";

const s = await setupSuite();

// PNG 1x1 transparente, JPEG mínimo e SVGs de teste.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const svg = (body: string) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`).toString("base64")}`;

async function groupOrg() {
  const o = await s.newOrg(["owner", "admin", "pmo", "pmo", "manager", "contributor"]);
  const [owner, admin, groupPmo, companyPmo, manager, colab] = o.list as [typeof o.list[0], typeof o.list[0], typeof o.list[0], typeof o.list[0], typeof o.list[0], typeof o.list[0]];
  const ownerC = await s.login(owner);
  const pmoC = await s.login(groupPmo);
  const mk = async (name: string, shortName: string) => {
    const r = await s.call(pmoC, "POST", "/api/companies", { name, shortName });
    expect(r.statusCode).toBe(201);
    return r.json().id as string;
  };
  const mart = await mk("Mart Minas", "MART");
  const dom = await mk("Dom Atacadista", "DOM");
  // O PMO de empresa é da Mart Minas.
  const adminC = await s.login(admin);
  const scoped = await s.call(adminC, "PATCH", `/api/users/${companyPmo.userId}/role`, { globalRole: "pmo", companyScopeId: mart });
  expect(scoped.statusCode).toBe(200);
  return { ...o, owner, admin, groupPmo, companyPmo, manager, colab, ownerC, pmoC, adminC, mart, dom };
}

describe("USR-08 Proprietário", () => {
  test("USR-08 o Proprietário soma Administrador, PMO e Gestor: gerencia usuários, cria projeto e vê todos", async () => {
    const { users } = await s.newOrg(["owner", "contributor"]);
    const c = await s.login(users.owner!);
    const me = (await s.call(c, "GET", "/api/auth/me")).json();
    expect(me.capabilities).toEqual(expect.arrayContaining(["manageUsers", "managePolicy", "createProject", "manageSettings", "correctRecord"]));
    expect((await s.call(c, "GET", "/api/users")).statusCode).toBe(200);
    const p = await s.call(c, "POST", "/api/projects", { code: "OWN-1", name: "Projeto do dono", type: "simple", responsiblePersonId: users.contributor!.personId });
    expect(p.statusCode).toBe(201);
    expect((await s.call(c, "GET", "/api/projects")).json().map((x: { code: string }) => x.code)).toContain("OWN-1");
  });

  test("USR-08 só um Proprietário concede ou retira o perfil Proprietário", async () => {
    const { users, list, orgId } = await s.newOrg(["owner", "admin", "contributor", "owner"]);
    const adminC = await s.login(users.admin!);
    const grant = await s.call(adminC, "PATCH", `/api/users/${users.contributor!.userId}/role`, { globalRole: "owner" });
    expect(grant.statusCode).toBe(403);
    expect(grant.json().code).toBe("USR-08");
    const demote = await s.call(adminC, "PATCH", `/api/users/${users.owner!.userId}/role`, { globalRole: "contributor" });
    expect(demote.json().code).toBe("USR-08");
    const off = await s.call(adminC, "POST", `/api/users/${users.owner!.userId}/deactivate`);
    expect(off.json().code).toBe("USR-08");
    const reset = await s.call(adminC, "POST", `/api/users/${users.owner!.userId}/reset-password`, { temporaryPassword: "nova-provisoria-1" });
    expect(reset.json().code).toBe("USR-08");

    const ownerC = await s.login(users.owner!);
    expect((await s.call(ownerC, "PATCH", `/api/users/${users.contributor!.userId}/role`, { globalRole: "owner" })).statusCode).toBe(200);
    expect((await s.call(ownerC, "PATCH", `/api/users/${list[3]!.userId}/role`, { globalRole: "pmo" })).statusCode).toBe(200);
    const { rows } = await s.ownerQuery(orgId, "select global_role from app_user where id = $1", [users.contributor!.userId]);
    expect(rows[0]!.global_role).toBe("owner");
  });

  test("USR-08 o Proprietário conta como Administrador na USR-01", async () => {
    const { users } = await s.newOrg(["owner", "admin"]);
    const ownerC = await s.login(users.owner!);
    // Há o Proprietário ativo: o último Administrador pode sair.
    expect((await s.call(ownerC, "POST", `/api/users/${users.admin!.userId}/deactivate`)).statusCode).toBe(200);
    const adminC2 = await s.newOrg(["admin", "owner"]);
    const a = await s.login(adminC2.users.admin!);
    expect((await s.call(a, "POST", `/api/users/${adminC2.users.admin!.userId}/deactivate`)).statusCode).toBe(200);
  });

  test("USR-08 as regras de método valem também para o Proprietário", async () => {
    const { users, orgId } = await s.newOrg(["owner"]);
    const c = await s.login(users.owner!);
    // Correção de registro (COR-03): o Proprietário corrige, mas o motivo continua obrigatório.
    const pid = await createProject(s.owner, orgId, { code: "MET-1", name: "Método", type: "simple" });
    const r = await s.call(c, "POST", "/api/corrections", { entityType: "project", entityId: pid, changes: { name: "Outro" }, reason: "curto" });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe("COR-03");
  });
});

describe("USR-09 perfil do usuário", () => {
  test("USR-09 o usuário edita a própria foto, telefone, e-mail, apresentação e página inicial", async () => {
    const { users, orgId } = await s.newOrg(["contributor"]);
    const c = await s.login(users.contributor!);
    const r = await s.call(c, "PATCH", "/api/me/profile", {
      email: "novo.email@exemplo.test", phone: "(31) 99999-0000", bio: "Cuido das entregas do time.", avatar: PNG, homePage: "/projetos",
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ email: "novo.email@exemplo.test", phone: "(31) 99999-0000", hasAvatar: true, homePage: "/projetos" });
    const img = await s.call(c, "GET", `/api/avatars/${users.contributor!.userId}`);
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    // Auditoria (NUC-04) registra a troca do e-mail.
    const { rows } = await s.ownerQuery(orgId, "select count(*)::int as n from audit_log where entity_type = 'person' and entity_id = $1 and action = 'update'", [users.contributor!.personId]);
    expect(rows[0]!.n).toBeGreaterThan(0);
  });

  test("USR-09 foto fora do formato ou acima de 256 KB é recusada; nome e perfil global não mudam pelo perfil", async () => {
    const { users } = await s.newOrg(["contributor"]);
    const c = await s.login(users.contributor!);
    const svgPhoto = await s.call(c, "PATCH", "/api/me/profile", { avatar: svg("<rect/>") });
    expect(svgPhoto.statusCode).toBe(422);
    expect(svgPhoto.json().code).toBe("USR-09");
    const fake = await s.call(c, "PATCH", "/api/me/profile", { avatar: `data:image/png;base64,${Buffer.from("não é png").toString("base64")}` });
    expect(fake.json().code).toBe("USR-09");
    const big = Buffer.alloc(300 * 1024);
    Buffer.from("89504e470d0a1a0a", "hex").copy(big);
    const huge = await s.call(c, "PATCH", "/api/me/profile", { avatar: `data:image/png;base64,${big.toString("base64")}` });
    expect(huge.json().code).toBe("USR-09");
    const role = await s.call(c, "PATCH", "/api/me/profile", { globalRole: "pmo", name: "Outro nome" });
    expect(role.statusCode).toBe(422);
  });

  test("USR-09 e-mail de outra pessoa é recusado", async () => {
    const { list } = await s.newOrg(["contributor", "contributor"]);
    const c = await s.login(list[0]!);
    const r = await s.call(c, "PATCH", "/api/me/profile", { email: `${list[1]!.username}@exemplo.test` });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("USR-09");
  });
});

describe("GRP empresas do grupo", () => {
  test("GRP-01 PMO de empresa só vê projetos e quadros da empresa dele (líder ou participante)", async () => {
    const g = await groupOrg();
    const mk = async (code: string, companyId: string | null) => {
      const r = await s.call(g.pmoC, "POST", "/api/projects", { code, name: code, type: "simple", responsiblePersonId: g.manager.personId, companyId });
      expect(r.statusCode).toBe(201);
      return r.json().id as string;
    };
    const pMart = await mk("MART-1", g.mart);
    const pDom = await mk("DOM-1", g.dom);
    const pShared = await mk("DOM-2", g.dom);
    expect((await s.call(g.pmoC, "PUT", `/api/projects/${pShared}/companies`, { companyId: g.dom, participantIds: [g.mart] })).statusCode).toBe(204);

    const cp = await s.login(g.companyPmo);
    const codes = (await s.call(cp, "GET", "/api/projects")).json().map((p: { code: string }) => p.code).sort();
    expect(codes).toEqual(["DOM-2", "MART-1"]);
    const denied = await s.call(cp, "GET", `/api/projects/${pDom}`);
    expect(denied.statusCode).toBe(403);
    // Poder de PMO só onde vê: não cria tarefa no projeto da outra empresa.
    const task = await s.call(cp, "POST", `/api/projects/${pDom}/tasks`, { name: "Tarefa" });
    expect(task.statusCode).toBe(403);
    expect((await s.call(cp, "POST", `/api/projects/${pMart}/tasks`, { name: "Tarefa" })).statusCode).toBe(201);
    // O PMO do grupo vê tudo.
    expect((await s.call(g.pmoC, "GET", "/api/projects")).json()).toHaveLength(3);

    // Quadros: o da outra empresa não aparece nem abre.
    const bDom = await s.call(g.pmoC, "POST", "/api/ops-boards", { name: "Suporte Dom", ownerPersonId: g.manager.personId, companyId: g.dom });
    const bMart = await s.call(g.pmoC, "POST", "/api/ops-boards", { name: "Suporte Mart", ownerPersonId: g.manager.personId, companyId: g.mart });
    const names = (await s.call(cp, "GET", "/api/ops-boards")).json().map((b: { name: string }) => b.name);
    expect(names).toEqual(["Suporte Mart"]);
    expect((await s.call(cp, "GET", `/api/ops-boards/${bDom.json().id}`)).statusCode).toBe(404);
    expect((await s.call(cp, "GET", `/api/ops-boards/${bMart.json().id}`)).statusCode).toBe(200);
  });

  test("GRP-02 só o PMO do grupo ou o Proprietário cadastra empresas e define líder e participantes", async () => {
    const g = await groupOrg();
    const cp = await s.login(g.companyPmo);
    const r = await s.call(cp, "POST", "/api/companies", { name: "Outra", shortName: "OUT" });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe("GRP-02");
    const mgr = await s.login(g.manager);
    expect((await s.call(mgr, "POST", "/api/companies", { name: "Outra", shortName: "OUT" })).json().code).toBe("GRP-02");
    expect((await s.call(g.ownerC, "POST", "/api/companies", { name: "Outra", shortName: "OUT" })).statusCode).toBe(201);

    const pid = await createProject(s.owner, g.orgId, { code: "X-1", name: "X", type: "simple" });
    const set = await s.call(cp, "PUT", `/api/projects/${pid}/companies`, { companyId: g.mart, participantIds: [] });
    expect(set.json().code).toBe("GRP-02");
    const noLead = await s.call(g.pmoC, "PUT", `/api/projects/${pid}/companies`, { companyId: null, participantIds: [g.mart] });
    expect(noLead.statusCode).toBe(422);
    expect(noLead.json().code).toBe("GRP-02");
    expect((await s.call(g.pmoC, "PUT", `/api/projects/${pid}/companies`, { companyId: g.mart, participantIds: [g.dom] })).statusCode).toBe(204);
    const p = (await s.call(g.pmoC, "GET", `/api/projects/${pid}`)).json();
    expect(p.company.shortName).toBe("MART");
    expect(p.participants.map((c: { shortName: string }) => c.shortName)).toEqual(["DOM"]);
    // Sigla repetida é recusada.
    expect((await s.call(g.pmoC, "POST", "/api/companies", { name: "Mart 2", shortName: "MART" })).statusCode).toBe(409);
  });

  test("GRP-03 PMO de empresa cria projetos e quadros só na própria empresa", async () => {
    const g = await groupOrg();
    const cp = await s.login(g.companyPmo);
    const other = await s.call(cp, "POST", "/api/projects", { code: "P-1", name: "P", type: "simple", responsiblePersonId: g.manager.personId, companyId: g.dom });
    expect(other.statusCode).toBe(403);
    expect(other.json().code).toBe("GRP-03");
    const own = await s.call(cp, "POST", "/api/projects", { code: "P-2", name: "P", type: "simple", responsiblePersonId: g.manager.personId });
    expect(own.statusCode).toBe(201);
    expect(own.json().company.shortName).toBe("MART");
    const board = await s.call(cp, "POST", "/api/ops-boards", { name: "Q", ownerPersonId: g.manager.personId, companyId: g.dom });
    expect(board.json().code).toBe("GRP-03");
    // Gestor cria na empresa da própria pessoa.
    await s.ownerQuery(g.orgId, "update person set company_id = $1 where id = $2", [g.dom, g.manager.personId]);
    const mgr = await s.login(g.manager);
    const pm = await s.call(mgr, "POST", "/api/projects", { code: "P-3", name: "P", type: "simple" });
    expect(pm.json().company.shortName).toBe("DOM");
  });

  test("GRP-04 política, valores/hora, status do Simples e portfólios: só o PMO do grupo altera", async () => {
    const g = await groupOrg();
    const cp = await s.login(g.companyPmo);
    const pf = await s.call(cp, "POST", "/api/portfolios", { name: "Varejo" });
    expect(pf.statusCode).toBe(403);
    expect(pf.json().code).toBe("GRP-04");
    const st = await s.call(cp, "POST", "/api/simple-statuses", { name: "Em teste" });
    expect(st.json().code).toBe("GRP-04");
    const me = (await s.call(cp, "GET", "/api/auth/me")).json();
    expect(me.capabilities).not.toContain("managePolicy");
    expect(me.capabilities).toContain("createProject");
    expect((await s.call(g.pmoC, "POST", "/api/portfolios", { name: "Varejo" })).statusCode).toBe(201);
  });

  test("GRP-05 empresa com projeto ou quadro ativo não é arquivada", async () => {
    const g = await groupOrg();
    const p = await s.call(g.pmoC, "POST", "/api/projects", { code: "D-1", name: "D", type: "simple", responsiblePersonId: g.manager.personId, companyId: g.dom });
    const r = await s.call(g.pmoC, "DELETE", `/api/companies/${g.dom}`);
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("GRP-05");
    await s.call(g.pmoC, "PUT", `/api/projects/${p.json().id}/companies`, { companyId: g.mart, participantIds: [] });
    expect((await s.call(g.pmoC, "DELETE", `/api/companies/${g.dom}`)).statusCode).toBe(204);
    const list = (await s.call(g.pmoC, "GET", "/api/companies")).json().map((c: { shortName: string }) => c.shortName);
    expect(list).toEqual(["MART"]);
    // NUC-08: arquivada, não apagada.
    const { rows } = await s.ownerQuery(g.orgId, "select archived_at from company where id = $1", [g.dom]);
    expect(rows[0]!.archived_at).not.toBeNull();
  });

  test("GRP-01 empresa de outra organização é recusada pelo banco", async () => {
    const a = await groupOrg();
    const b = await s.newOrg(["pmo"]);
    await expect(
      s.ownerQuery(b.orgId, "insert into project (code, name, type, company_id) values ('Z', 'Z', 'simple', $1)", [a.mart]),
    ).rejects.toThrow(/mesma organização/);
  });
});

describe("Busca global", () => {
  test("USR-05 a busca só devolve o que a pessoa já vê (sem acento e sem diferenciar maiúsculas)", async () => {
    const { users, orgId } = await s.newOrg(["pmo", "contributor"]);
    const mine = await createProject(s.owner, orgId, {
      code: "BUS-1", name: "Gestão do Armazém", type: "simple",
      members: [{ personId: users.contributor!.personId, role: "member" }],
    });
    await createProject(s.owner, orgId, { code: "BUS-2", name: "Gestão Financeira", type: "simple" });
    const colab = await s.login(users.contributor!);
    const hits = (await s.call(colab, "GET", "/api/search?q=gestao")).json() as { kind: string; id: string; href: string }[];
    expect(hits.filter((h) => h.kind === "project").map((h) => h.id)).toEqual([mine]);
    expect(hits[0]!.href).toBe(`/projetos/${mine}`);
    const pmo = await s.login(users.pmo!);
    expect((await s.call(pmo, "GET", "/api/search?q=GESTÃO")).json().filter((h: { kind: string }) => h.kind === "project")).toHaveLength(2);
    expect((await s.call(pmo, "GET", "/api/search?q=g")).json()).toEqual([]);
  });
});

describe("CFG configuração do ambiente", () => {
  test("CFG-01 só Administrador ou Proprietário altera modo, nome e logo; todos veem a marca", async () => {
    const { users } = await s.newOrg(["admin", "pmo", "contributor"]);
    const pmo = await s.login(users.pmo!);
    const denied = await s.call(pmo, "PATCH", "/api/settings", { mode: "colab" });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe("CFG-01");
    const admin = await s.login(users.admin!);
    const ok = await s.call(admin, "PATCH", "/api/settings", { mode: "colab", name: "Grupo Teste", logo: PNG });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ mode: "colab", name: "Grupo Teste", hasLogo: true });
    const colab = await s.login(users.contributor!);
    expect((await s.call(colab, "GET", "/api/branding")).json()).toMatchObject({ mode: "colab", name: "Grupo Teste", hasLogo: true, company: null });
    const logo = await s.call(colab, "GET", "/api/branding/logo");
    expect(logo.statusCode).toBe(200);
    expect(logo.headers["content-security-policy"]).toContain("sandbox");
    expect((await s.call(admin, "PATCH", "/api/settings", { logo: null })).json().hasLogo).toBe(false);
  });

  test("CFG-02 logo: PNG, JPG, WEBP ou SVG até 512 KB; SVG com script é recusado", async () => {
    const { users, orgId } = await s.newOrg(["owner"]);
    const c = await s.login(users.owner!);
    expect((await s.call(c, "PATCH", "/api/settings", { logo: svg('<rect width="4" height="4"/>') })).statusCode).toBe(200);
    for (const bad of [svg("<script>alert(1)</script>"), svg('<rect onload="x()"/>'), "data:image/gif;base64,R0lGODlhAQABAAAAACw="]) {
      const r = await s.call(c, "PATCH", "/api/settings", { logo: bad });
      expect(r.statusCode).toBe(422);
      expect(r.json().code).toBe("CFG-02");
    }
    const co = await s.call(c, "POST", "/api/companies", { name: "Empresa", shortName: "EMP", logo: svg("<script/>") });
    expect(co.json().code).toBe("CFG-02");
    await createUser(s.owner, orgId, { username: `x-${orgId.slice(0, 6)}`, name: "X", email: `x-${orgId}@t.test`, password: PASSWORD, role: "viewer" });
  });
});
