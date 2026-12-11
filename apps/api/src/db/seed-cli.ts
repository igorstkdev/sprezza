// Seed de desenvolvimento: duas organizações para provar o isolamento (NUC-03).
// Senhas de TESTE, só para ambiente local. Nunca use em produção.
import pg from "pg";
import { requireEnv } from "../lib/env.js";
import { createAlert, createOrg, createProject, createRateCard, createUser } from "./seed.js";
import { installDevLicense } from "./dev-license.js";

export const DEV_PASSWORD = "sprezza-dev-2026";

const pool = new pg.Pool({ connectionString: requireEnv("DATABASE_OWNER_URL") });
try {
  const existing = await pool.query("select 1 from organization limit 1");
  if (existing.rowCount) {
    // Fatia 12: banco de antes da licença (INS-02) ficaria somente leitura.
    const orgs = await pool.query<{ id: string; name: string }>(
      "select o.id, o.name from organization o where not exists (select 1 from license l where l.org_id = o.id)",
    );
    for (const o of orgs.rows) await installDevLicense(pool, o.id, o.name);
    console.log(`Banco já tem dados; seed ignorado.${orgs.rowCount ? ` Licença de desenvolvimento instalada em ${orgs.rowCount} org(s).` : ""}`);
  } else {
    const alfa = await createOrg(pool, "Organização Alfa");
    const beta = await createOrg(pool, "Organização Beta");
    await installDevLicense(pool, alfa, "Organização Alfa");
    await installDevLicense(pool, beta, "Organização Beta");
    const mk = (
      org: string,
      username: string,
      name: string,
      role: Parameters<typeof createUser>[2]["role"],
      jobTitle?: string,
    ) =>
      createUser(pool, org, {
        username,
        name,
        email: `${username}@exemplo.test`,
        password: DEV_PASSWORD,
        role,
        ...(jobTitle ? { jobTitle } : {}),
      });

    await mk(alfa, "admin", "Ana Admin", "admin");
    await mk(alfa, "pmo", "Paulo PMO", "pmo", "Analista de PMO");
    const gestor = await mk(alfa, "gestor", "Gabriela Gestora", "manager", "Gerente de Projetos");
    const colab = await mk(alfa, "colab", "Carlos Colaborador", "contributor", "Analista");
    const leitor = await mk(alfa, "leitor", "Lia Leitora", "viewer");
    await mk(beta, "admin.beta", "Bruno Admin Beta", "admin");
    await mk(beta, "pmo.beta", "Beatriz PMO Beta", "pmo");

    // Fatia 2: valores/hora por cargo e por pessoa (a pessoa vence o cargo).
    await createRateCard(pool, alfa, { jobTitle: "Analista", hourlyRate: 95, validFrom: "2026-01-01" });
    await createRateCard(pool, alfa, { jobTitle: "Gerente de Projetos", hourlyRate: 180, validFrom: "2026-01-01" });
    await createRateCard(pool, alfa, { personId: colab.personId, hourlyRate: 110, validFrom: "2026-01-01", validTo: "2026-12-31" });
    await createRateCard(pool, alfa, { personId: colab.personId, hourlyRate: 120, validFrom: "2027-01-01" });

    await createProject(pool, alfa, {
      code: "ALF-001",
      name: "Implantação do ERP",
      type: "traditional",
      members: [
        { personId: gestor.personId, role: "project_manager", allocationPct: 50 },
        { personId: leitor.personId, role: "sponsor" },
        { personId: colab.personId, role: "team_member", allocationPct: 60, startDate: "2026-12-01", endDate: "2027-06-30" },
      ],
    });
    await createProject(pool, alfa, {
      code: "ALF-002",
      name: "Portal do cliente",
      type: "simple",
      members: [
        { personId: gestor.personId, role: "responsible", allocationPct: 30 },
        { personId: colab.personId, role: "member", allocationPct: 50, startDate: "2027-01-04", endDate: "2027-03-31" },
      ],
    });
    // Caso de sobrecarga (NUC-06): 60% + 50% a partir de 04/01/2027.
    await createAlert(pool, alfa, {
      ruleCode: "NUC-06",
      title: "Sobrecarga de Carlos Colaborador: 110% de alocação somada a partir de 04/01/2027.",
      entityType: "person",
      entityId: colab.personId,
    });
    console.log(`Seed criado. Usuários: admin, pmo, gestor, colab, leitor, admin.beta, pmo.beta — senha ${DEV_PASSWORD}`);
  }
} finally {
  await pool.end();
}
