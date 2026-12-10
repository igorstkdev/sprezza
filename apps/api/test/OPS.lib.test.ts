// Fatia 11 — métricas do Quadro Operacional (§6.2), resposta conhecida.
// Decisões do Igor (10/12/2026): lead = criação → entrada em coluna de conclusão;
// cycle = primeira saída da primeira coluna → conclusão; idade = hoje − início do
// cycle para cartão em andamento; vazão por semana seg–dom no fuso da org;
// cartão reaberto conta pela última entrada em conclusão.
import { describe, expect, test } from "vitest";
import { boardMetrics, cardTimes, localDate, weekStart, type MetricsColumn } from "../src/lib/ops-metrics.js";

const COLS: MetricsColumn[] = [
  { id: "todo", rank: 0, isDone: false },
  { id: "doing", rank: 1, isDone: false },
  { id: "review", rank: 2, isDone: false },
  { id: "done", rank: 3, isDone: true },
];
const TZ = "America/Sao_Paulo";

function card(id: string, moves: [string, string][], extra: { convertedProjectId?: string | null } = {}) {
  return {
    id,
    title: `Cartão ${id}`,
    columnId: moves[moves.length - 1]![0],
    convertedProjectId: extra.convertedProjectId ?? null,
    createdAt: moves[0]![1],
    moves: moves.map(([toColumnId, movedAt]) => ({ toColumnId, movedAt })),
  };
}

describe("OPS-03 lead time e cycle time", () => {
  test("OPS-03 lead e cycle de um cartão concluído, em dias corridos", () => {
    const c = card("a", [
      ["todo", "2027-03-01T12:00:00Z"],
      ["doing", "2027-03-03T12:00:00Z"],
      ["review", "2027-03-05T00:00:00Z"],
      ["done", "2027-03-06T00:00:00Z"],
    ]);
    const t = cardTimes(c, COLS, "2027-03-10T00:00:00Z");
    expect(t.doneAt).toBe("2027-03-06T00:00:00Z");
    expect(t.cycleStart).toBe("2027-03-03T12:00:00Z");
    expect(t.leadDays).toBe(4.5);
    expect(t.cycleDays).toBe(2.5);
    expect(t.ageDays).toBeNull();
  });

  test("OPS-03 cartão reaberto conta pela última entrada em conclusão; o cycle começa na primeira saída", () => {
    const c = card("b", [
      ["todo", "2027-03-01T00:00:00Z"],
      ["doing", "2027-03-02T00:00:00Z"],
      ["done", "2027-03-04T00:00:00Z"],
      ["doing", "2027-03-05T00:00:00Z"],
      ["done", "2027-03-08T00:00:00Z"],
    ]);
    const t = cardTimes(c, COLS, "2027-03-10T00:00:00Z");
    expect(t.doneAt).toBe("2027-03-08T00:00:00Z");
    expect(t.leadDays).toBe(7);
    expect(t.cycleDays).toBe(6);
  });

  test("OPS-03 idade só para cartão em andamento (fora da primeira coluna e fora da conclusão)", () => {
    const parado = card("c", [["todo", "2027-03-01T00:00:00Z"]]);
    const andando = card("d", [
      ["todo", "2027-03-01T00:00:00Z"],
      ["doing", "2027-03-07T06:00:00Z"],
    ]);
    const reaberto = card("e", [
      ["todo", "2027-03-01T00:00:00Z"],
      ["doing", "2027-03-02T00:00:00Z"],
      ["done", "2027-03-03T00:00:00Z"],
      ["review", "2027-03-04T00:00:00Z"],
    ]);
    const now = "2027-03-10T00:00:00Z";
    expect(cardTimes(parado, COLS, now)).toMatchObject({ ageDays: null, leadDays: null, cycleStart: null });
    expect(cardTimes(andando, COLS, now)).toMatchObject({ ageDays: 2.8, leadDays: null, cycleDays: null });
    expect(cardTimes(reaberto, COLS, now)).toMatchObject({ ageDays: 8, doneAt: null });
  });

  test("OPS-03 cartão que volta para a primeira coluna continua com o cycle iniciado na primeira saída", () => {
    const c = card("f", [
      ["todo", "2027-03-01T00:00:00Z"],
      ["doing", "2027-03-02T00:00:00Z"],
      ["todo", "2027-03-03T00:00:00Z"],
      ["done", "2027-03-05T00:00:00Z"],
    ]);
    expect(cardTimes(c, COLS, "2027-03-10T00:00:00Z")).toMatchObject({ cycleStart: "2027-03-02T00:00:00Z", cycleDays: 3 });
  });

  test("OPS-03 cartão criado direto na conclusão tem lead e cycle zero", () => {
    const c = card("g", [["done", "2027-03-01T00:00:00Z"]]);
    expect(cardTimes(c, COLS, "2027-03-10T00:00:00Z")).toMatchObject({ leadDays: 0, cycleDays: 0 });
  });
});

describe("OPS-03 semana e fuso da organização", () => {
  test("OPS-03 data local e segunda-feira da semana no fuso da org", () => {
    // 02h UTC de segunda 08/03 ainda é domingo 07/03 em São Paulo (UTC−3).
    expect(localDate("2027-03-08T02:00:00Z", TZ)).toBe("2027-03-07");
    expect(weekStart("2027-03-07")).toBe("2027-03-01");
    expect(weekStart("2027-03-08")).toBe("2027-03-08");
    expect(weekStart("2027-03-14")).toBe("2027-03-08");
  });
});

describe("OPS-03 métricas do quadro", () => {
  const now = "2027-03-17T15:00:00Z"; // quarta 17/03 em São Paulo; semana atual começa em 15/03
  const cards = [
    // concluído na semana de 01/03 (lead 4, cycle 2)
    card("a", [["todo", "2027-03-01T12:00:00Z"], ["doing", "2027-03-03T12:00:00Z"], ["done", "2027-03-05T12:00:00Z"]]),
    // concluído na semana de 08/03 (lead 2, cycle 1)
    card("b", [["todo", "2027-03-08T12:00:00Z"], ["doing", "2027-03-09T12:00:00Z"], ["done", "2027-03-10T12:00:00Z"]]),
    // concluído na semana de 08/03 (domingo 14/03 23h local = 15/03 02h UTC) (lead 6, cycle 3)
    card("c", [["todo", "2027-03-09T02:00:00Z"], ["doing", "2027-03-12T02:00:00Z"], ["done", "2027-03-15T02:00:00Z"]]),
    // em andamento há 2 dias
    card("d", [["todo", "2027-03-10T15:00:00Z"], ["review", "2027-03-15T15:00:00Z"]]),
    // convertido em projeto: fora das métricas (OPS-05)
    card("e", [["todo", "2027-03-01T12:00:00Z"], ["doing", "2027-03-02T12:00:00Z"], ["done", "2027-03-03T12:00:00Z"]], {
      convertedProjectId: "p1",
    }),
  ];
  const m = boardMetrics(cards, COLS, now, TZ, 3);

  test("OPS-03 média, P50 e P85 de lead e cycle", () => {
    expect(m.lead).toEqual({ count: 3, average: 4, p50: 4, p85: 5.4 });
    expect(m.cycle).toEqual({ count: 3, average: 2, p50: 2, p85: 2.7 });
  });

  test("OPS-03 vazão semanal no fuso da org, com semana vazia e a semana atual", () => {
    expect(m.throughput).toEqual([
      { weekStart: "2027-03-01", count: 1 },
      { weekStart: "2027-03-08", count: 2 },
      { weekStart: "2027-03-15", count: 0 },
    ]);
  });

  test("OPS-03 idade dos cartões em andamento, mais velho primeiro", () => {
    expect(m.aging).toEqual([{ cardId: "d", title: "Cartão d", columnId: "review", ageDays: 2 }]);
  });

  test("OPS-05 cartão convertido não entra em lead, cycle, vazão nem idade", () => {
    const only = boardMetrics([cards[4]!], COLS, now, TZ, 3);
    expect(only.lead).toEqual({ count: 0, average: null, p50: null, p85: null });
    expect(only.throughput.every((w) => w.count === 0)).toBe(true);
    expect(only.aging).toEqual([]);
  });

  test("OPS-03 lead e cycle consideram só os cartões concluídos na janela da vazão", () => {
    const short = boardMetrics(cards, COLS, now, TZ, 2);
    expect(short.lead.count).toBe(2);
    expect(short.throughput.map((w) => w.weekStart)).toEqual(["2027-03-08", "2027-03-15"]);
  });
});
