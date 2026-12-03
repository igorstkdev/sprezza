// Seed de desenvolvimento: duas organizações para provar o isolamento (NUC-03).
// Senhas de TESTE, só para ambiente local. Nunca use em produção.
import pg from "pg";
import { requireEnv } from "../lib/env.js";
import { createOrg, createProject, createUser } from "./seed.js";

export const DEV_PASSWORD = "sprezza-dev-2026";

const pool = new pg.Pool({ connectionString: requireEnv("DATABASE_OWNER_URL") });
try {
  const existing = await pool.query("select 1 from organization limit 1");
  if (existing.rowCount) {
    console.log("Banco já tem dados; seed ignorado.");
  } else {
    const alfa = await createOrg(pool, "Organização Alfa");
    const beta = await createOrg(pool, "Organização Beta");
    const mk = (org: string, username: string, name: string, role: Parameters<typeof createUser>[2]["role"]) =>
      createUser(pool, org, { username, name, email: `${username}@exemplo.test`, password: DEV_PASSWORD, role });

    await mk(alfa, "admin", "Ana Admin", "admin");
    await mk(alfa, "pmo", "Paulo PMO", "pmo");
    const gestor = await mk(alfa, "gestor", "Gabriela Gestora", "manager");
    const colab = await mk(alfa, "colab", "Carlos Colaborador", "contributor");
    await mk(alfa, "leitor", "Lia Leitora", "viewer");
    await mk(beta, "admin.beta", "Bruno Admin Beta", "admin");
    await mk(beta, "pmo.beta", "Beatriz PMO Beta", "pmo");

    await createProject(pool, alfa, {
      code: "ALF-001",
      name: "Implantação do ERP",
      type: "traditional",
      members: [
        { personId: gestor.personId, role: "project_manager" },
        { personId: colab.personId, role: "team_member" },
      ],
    });
    await createProject(pool, alfa, {
      code: "ALF-002",
      name: "Portal do cliente",
      type: "simple",
      members: [{ personId: gestor.personId, role: "responsible" }],
    });
    console.log(`Seed criado. Usuários: admin, pmo, gestor, colab, leitor, admin.beta, pmo.beta — senha ${DEV_PASSWORD}`);
  }
} finally {
  await pool.end();
}
