// Cenário de demonstração (11/12/2026): carrega numa organização limpa e
// confere que cada tipo de projeto ficou no estado esperado. Mantém o cenário
// funcionando quando as regras mudarem.
import { describe, expect, test } from "vitest";
import { inject } from "vitest";
import { createDb } from "../src/db/client.js";
import { DEMO_PASSWORD, loadDemo } from "../src/demo/demo-scenario.js";
import { setupSuite } from "./helpers.js";

const s = await setupSuite();

describe("Demonstração", () => {
  test("carrega um projeto de cada tipo pelas regras do sistema", async () => {
    const { orgId } = await s.newOrg(["admin"]);
    const { pool, db } = createDb(inject("dbAppUrl"));
    try {
      const r = await loadDemo({ app: s.app, db, owner: s.owner, orgId });
      expect(r.projects.map((p) => p.type)).toEqual(["Tradicional", "Scrum", "Híbrido", "Simples", "Scrum (concluído)"]);
    } finally {
      await pool.end();
    }
    const pmo = await s.login({ username: "marina.pmo", password: DEMO_PASSWORD });
    const list = (await s.call(pmo, "GET", "/api/projects")).json() as { code: string; id: string }[];
    expect(list.map((p) => p.code).sort()).toEqual(["DEMO-APP", "DEMO-B2B", "DEMO-ERP", "DEMO-EVT", "DEMO-QUOTE"]);
    // Scrum concluído: 5 sprints com velocity real e burndown dia a dia.
    const q = list.find((p) => p.code === "DEMO-QUOTE")! as { id: string; status?: string; company?: { shortName: string } };
    expect(q.status).toBe("closed");
    expect(q.company?.shortName).toBe("HORIZONTE");
    const sprints = (await s.call(pmo, "GET", `/api/projects/${q.id}/scrum/sprints`)).json() as { id: string; number: number }[];
    expect(sprints).toHaveLength(5);
    const velocities: number[] = [];
    for (const sp of [...sprints].sort((a, b) => a.number - b.number)) {
      const rep = (await s.call(pmo, "GET", `/api/projects/${q.id}/scrum/sprints/${sp.id}/report`)).json();
      velocities.push(rep.velocity);
      if (sp.number === 1) expect(rep.burndown.days.map((d: { remaining: number }) => d.remaining).slice(-1)[0]).toBe(0);
    }
    expect(velocities).toEqual([18, 16, 21, 24, 20]);
    // DEMO-APP: as sprints encerradas fecham coerentes (burndown no fim = compromisso não cumprido).
    const app = list.find((p) => p.code === "DEMO-APP")!;
    const appSprints = (await s.call(pmo, "GET", `/api/projects/${app.id}/scrum/sprints`)).json() as { id: string; number: number; state: string }[];
    for (const sp of appSprints.filter((x) => x.state === "closed")) {
      const rep = (await s.call(pmo, "GET", `/api/projects/${app.id}/scrum/sprints/${sp.id}/report`)).json();
      expect(rep.doneLate.value).toBe(0);
      expect(rep.remainingAtEnd).toBeCloseTo(rep.committed.value * (1 - rep.commitmentRate));
    }
    const erp = list.find((p) => p.code === "DEMO-ERP")!;
    const evm = (await s.call(pmo, "GET", `/api/projects/${erp.id}/evm`)).json();
    expect(Number(evm.ac ?? evm.current?.ac ?? 0)).toBeGreaterThan(0);
    // Painel de KPIs (15/12/2026): números do servidor, coerentes com o Relatório e os relatórios de sprint.
    const k = (await s.call(pmo, "GET", "/api/portfolio/kpis")).json();
    expect(k.health.total).toBe(4);
    expect(k.health.green + k.health.amber + k.health.red + k.health.n_a).toBe(4);
    expect(k.cost.projects).toBe(2);
    expect(k.cost.cpi).toBeGreaterThan(0);
    const appKpi = k.agile.projects.find((x: { code: string }) => x.code === "DEMO-APP");
    expect(appKpi.sprints.map((x: { velocity: number; commitmentRate: number }) => [x.velocity, x.commitmentRate])).toEqual([[16, 1], [8, 0.5]]);
    expect(k.operations.boards.map((b: { name: string }) => b.name)).toEqual(["Service Desk de TI"]);
    expect(k.operations.boards[0].wip).toBeGreaterThan(0);
    const colabKpi = await s.login({ username: "tiago.dev", password: DEMO_PASSWORD });
    expect((await s.call(colabKpi, "GET", "/api/portfolio/kpis")).statusCode).toBe(403);
    // carregar de novo é recusado
    const { pool: p2, db: d2 } = createDb(inject("dbAppUrl"));
    try {
      await expect(loadDemo({ app: s.app, db: d2, owner: s.owner, orgId })).rejects.toThrow(/já foi carregada/);
    } finally {
      await p2.end();
    }
  }, 120_000);

  test("completa uma demonstração carregada por versão anterior, sem duplicar nem trocar o modo", async () => {
    const { orgId } = await s.newOrg(["admin"]);
    await s.owner.query("update app_user set username = username || '.old' where username in ('marina.pmo','rafael.gestor','helena.diretora','lucas.po','bianca.sm','tiago.dev')");
    const { pool, db } = createDb(inject("dbAppUrl"));
    try {
      await loadDemo({ app: s.app, db, owner: s.owner, orgId, skipExtras: true });
      const first = await s.ownerQuery(orgId, "select count(*)::int as n from project where org_id = $1", [orgId]);
      expect(first.rows[0]!.n).toBe(4);
      await loadDemo({ app: s.app, db, owner: s.owner, orgId });
      const codes = await s.ownerQuery(orgId, "select code from project where org_id = $1 order by code", [orgId]);
      expect(codes.rows.map((r) => r.code)).toEqual(["DEMO-APP", "DEMO-B2B", "DEMO-ERP", "DEMO-EVT", "DEMO-QUOTE"]);
      const org = await s.ownerQuery(orgId, "select settings ->> 'mode' as mode, (select count(*)::int from company where org_id = $1) as companies from organization where id = $1", [orgId]);
      expect(org.rows[0]).toMatchObject({ mode: null, companies: 2 });
      await expect(loadDemo({ app: s.app, db, owner: s.owner, orgId })).rejects.toThrow(/já foi carregada/);
    } finally {
      await pool.end();
    }
  }, 180_000);
});
