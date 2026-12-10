// Saúde calculada (§8.1) e Índice de Aderência (§8.4): funções puras, contra o
// gabarito G4 e as bordas de cada faixa. Decisões do Igor de 09/12/2026.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { ADHERENCE_DEFAULT_WEIGHTS } from "@sprezza/shared";
import {
  adherenceScore,
  costLevel,
  issuesLevel,
  risksLevel,
  scheduleLevelEvm,
  sprintLevel,
  worstLevel,
} from "../src/lib/health.js";

function fixture<T>(name: string): T {
  const url = new URL(`../../../docs/spec/fixtures/${name}`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as T;
}

describe("§8.1 G4 saúde calculada a partir do G3", () => {
  test("G4 prazo vermelho (SPI 0,78), custo âmbar (CPI 0,90), geral vermelho", () => {
    const g3 = fixture<{ expected: { spi: number; cpi: number } }>("g3-evm.json");
    const g4 = fixture<{ expected: { schedule: string; cost: string; overall: string } }>("g4-saude.json");
    // Índices em precisão total, como o servidor calcula (EV 47.000, PV 60.000, AC 52.000).
    const spi = 47000 / 60000;
    const cpi = 47000 / 52000;
    expect(Math.round(spi * 10000) / 10000).toBe(g3.expected.spi);
    expect(Math.round(cpi * 10000) / 10000).toBe(g3.expected.cpi);
    const schedule = scheduleLevelEvm({ spi, delayRatio: null });
    const cost = costLevel(cpi);
    expect(schedule).toBe(g4.expected.schedule);
    expect(cost).toBe(g4.expected.cost);
    expect(worstLevel([schedule, cost])).toBe(g4.expected.overall);
  });
});

describe("§8.1 faixas de prazo e custo", () => {
  test("§8.1 prazo: verde só com SPI ≥ 0,95 e término previsto ≤ baseline", () => {
    expect(scheduleLevelEvm({ spi: 0.95, delayRatio: 0 })).toBe("green");
    expect(scheduleLevelEvm({ spi: 1.2, delayRatio: -0.05 })).toBe("green");
    // SPI bom, mas um dia de atraso previsto: âmbar.
    expect(scheduleLevelEvm({ spi: 1, delayRatio: 0.01 })).toBe("amber");
    expect(scheduleLevelEvm({ spi: 0.9499, delayRatio: 0 })).toBe("amber");
    expect(scheduleLevelEvm({ spi: 0.9, delayRatio: 0 })).toBe("amber");
    expect(scheduleLevelEvm({ spi: 1, delayRatio: 0.1 })).toBe("amber");
  });

  test("§8.1 prazo: vermelho com SPI < 0,90 ou atraso previsto > 10%", () => {
    expect(scheduleLevelEvm({ spi: 0.8999, delayRatio: 0 })).toBe("red");
    expect(scheduleLevelEvm({ spi: 1, delayRatio: 0.1001 })).toBe("red");
  });

  test("§8.1 prazo: sem SPI usa só a previsão; sem nenhum dos dois, não se aplica", () => {
    expect(scheduleLevelEvm({ spi: null, delayRatio: 0 })).toBe("green");
    expect(scheduleLevelEvm({ spi: null, delayRatio: 0.05 })).toBe("amber");
    expect(scheduleLevelEvm({ spi: null, delayRatio: 0.2 })).toBe("red");
    expect(scheduleLevelEvm({ spi: null, delayRatio: null })).toBe("n_a");
  });

  test("§8.1 custo: CPI ≥ 0,95 verde, 0,90–0,95 âmbar, < 0,90 vermelho", () => {
    expect(costLevel(0.95)).toBe("green");
    expect(costLevel(0.9499)).toBe("amber");
    expect(costLevel(0.9)).toBe("amber");
    expect(costLevel(0.8999)).toBe("red");
    expect(costLevel(null)).toBe("n_a");
  });
});

describe("§8.1 sprint, riscos e issues", () => {
  test("§8.1 sprint: restante ≤ ideal verde; até 20% do total acima âmbar; mais, vermelho", () => {
    const base = { total: 20, criticalImpedimentOverdue: false };
    expect(sprintLevel({ ...base, ideal: 10, remaining: 10 })).toBe("green");
    expect(sprintLevel({ ...base, ideal: 10, remaining: 14 })).toBe("amber"); // 4 / 20 = 20%
    expect(sprintLevel({ ...base, ideal: 10, remaining: 14.5 })).toBe("red");
  });

  test("§8.1 sprint: impedimento crítico aberto há mais de 2 dias deixa vermelho", () => {
    expect(sprintLevel({ total: 20, ideal: 10, remaining: 5, criticalImpedimentOverdue: true })).toBe("red");
  });

  test("§8.1 sprint: sem nada para queimar fica verde (sem impedimento crítico)", () => {
    expect(sprintLevel({ total: 0, ideal: 0, remaining: 0, criticalImpedimentOverdue: false })).toBe("green");
  });

  test("§8.1 riscos: nenhum crítico verde; com plano em dia âmbar; sem plano ou vencido vermelho", () => {
    expect(risksLevel([])).toBe("green");
    expect(risksLevel([{ hasPlan: true, overdue: false }])).toBe("amber");
    // Decisão do plano da 9a: dois críticos com plano em dia continuam âmbar.
    expect(risksLevel([{ hasPlan: true, overdue: false }, { hasPlan: true, overdue: false }])).toBe("amber");
    expect(risksLevel([{ hasPlan: false, overdue: false }])).toBe("red");
    expect(risksLevel([{ hasPlan: true, overdue: false }, { hasPlan: true, overdue: true }])).toBe("red");
  });

  test("§8.1 issues: nenhuma crítica verde; no prazo âmbar; vencida vermelho", () => {
    expect(issuesLevel([])).toBe("green");
    expect(issuesLevel([{ overdue: false }])).toBe("amber");
    expect(issuesLevel([{ overdue: false }, { overdue: true }])).toBe("red");
  });

  test("§8.1 saúde geral é a pior das dimensões aplicáveis", () => {
    expect(worstLevel(["green", "n_a", "amber"])).toBe("amber");
    expect(worstLevel(["n_a", "n_a"])).toBe("n_a");
    expect(worstLevel(["green", "red", "amber"])).toBe("red");
  });
});

describe("§8.4 Índice de Aderência", () => {
  const none = { corrections: 0, ignoredAlerts: 0, staleTasks: 0, timeboxOverruns: 0, repeatedBlocks: 0 };

  test("§8.4 sem ocorrências o índice é 100", () => {
    expect(adherenceScore(none, ADHERENCE_DEFAULT_WEIGHTS).score).toBe(100);
  });

  test("§8.4 cada ocorrência desconta o peso padrão", () => {
    const w = ADHERENCE_DEFAULT_WEIGHTS;
    expect(w).toEqual({ correction: 5, ignoredAlert: 3, staleTask: 2, timeboxOverrun: 3, repeatedBlock: 2 });
    const r = adherenceScore({ corrections: 1, ignoredAlerts: 1, staleTasks: 1, timeboxOverruns: 1, repeatedBlocks: 1 }, w);
    expect(r.score).toBe(100 - 5 - 3 - 2 - 3 - 2);
    expect(r.breakdown).toMatchObject({
      correction: { count: 1, weight: 5, points: 5 },
      repeatedBlock: { count: 1, weight: 2, points: 2 },
    });
  });

  test("§8.4 o índice não fica abaixo de 0", () => {
    expect(adherenceScore({ ...none, corrections: 40 }, ADHERENCE_DEFAULT_WEIGHTS).score).toBe(0);
  });

  test("§8.4 pesos do PMO substituem o padrão", () => {
    const r = adherenceScore({ ...none, corrections: 2 }, { ...ADHERENCE_DEFAULT_WEIGHTS, correction: 10 });
    expect(r.score).toBe(80);
  });
});
