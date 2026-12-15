import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { inject, afterAll } from "vitest";
import type { GlobalRole } from "@sprezza/shared";
import { buildApp } from "../src/app.js";
import { createOrg, createUser, type CreatedUser } from "../src/db/seed.js";
import { installDevLicense } from "../src/db/dev-license.js";

export const PASSWORD = "senha-de-teste-123";

export async function setupSuite() {
  const owner = new pg.Pool({ connectionString: inject("dbOwnerUrl") });
  const appRole = new pg.Pool({ connectionString: inject("dbAppUrl") });
  const filesDir = join("test-files", randomUUID());
  const app = await buildApp({ databaseUrl: inject("dbAppUrl"), cookieSecure: false, logger: false, filesDir });
  afterAll(async () => {
    await app.close();
    await rm(filesDir, { recursive: true, force: true });
    await owner.end();
    await appRole.end();
  });

  /** Cria uma organização nova com um usuário por perfil pedido. */
  async function newOrg(roles: GlobalRole[] = ["admin", "pmo", "manager", "contributor", "viewer"]) {
    const tag = randomUUID().slice(0, 8);
    const orgId = await createOrg(owner, `Org ${tag}`);
    // Fatia 12: sem licença a org fica somente leitura (INS-02).
    await installDevLicense(owner, orgId, `Org ${tag}`);
    const users: Record<string, CreatedUser> = {};
    const list: CreatedUser[] = [];
    for (const [i, role] of roles.entries()) {
      const username = `${role}-${i}-${tag}`;
      const u = await createUser(owner, orgId, {
        username,
        name: `Pessoa ${role} ${i}`,
        email: `${username}@exemplo.test`,
        password: PASSWORD,
        role,
      });
      list.push(u);
      users[role] ??= u;
    }
    return { orgId, users, list, tag };
  }

  async function login(user: { username: string; password: string }): Promise<string> {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: user });
    if (res.statusCode !== 200) throw new Error(`login falhou: ${res.statusCode} ${res.body}`);
    const cookie = res.cookies.find((c) => c.name === "sprezza_session");
    return `sprezza_session=${cookie!.value}`;
  }

  function call(cookie: string | null, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: unknown) {
    return app.inject({
      method,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  }

  /** Consulta como dono do banco, já dentro do contexto da organização. */
  async function ownerQuery<T extends pg.QueryResultRow = pg.QueryResultRow>(orgId: string, text: string, params: unknown[] = []) {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("select set_config('app.org_id', $1, true)", [orgId]);
      const r = await c.query<T>(text, params);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }

  return { app, owner, appRole, newOrg, login, call, ownerQuery };
}
