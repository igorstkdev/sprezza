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
    const erp = list.find((p) => p.code === "DEMO-ERP")!;
    const evm = (await s.call(pmo, "GET", `/api/projects/${erp.id}/evm`)).json();
    expect(Number(evm.ac ?? evm.current?.ac ?? 0)).toBeGreaterThan(0);
    // carregar de novo é recusado
    const { pool: p2, db: d2 } = createDb(inject("dbAppUrl"));
    try {
      await expect(loadDemo({ app: s.app, db: d2, owner: s.owner, orgId })).rejects.toThrow(/já foi carregada/);
    } finally {
      await p2.end();
    }
  }, 120_000);
});
