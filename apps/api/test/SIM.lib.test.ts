// Unidade das funções puras da fatia 3: dias úteis (SIM-02) e ordenação da grade.
import { describe, expect, test } from "vitest";
import { countWorkdays, finishAfter, isWorkday, nextWorkday, type WorkCalendar } from "../src/lib/workdays.js";
import { rankAfter, rankBetween } from "../src/lib/rank.js";

const cal: WorkCalendar = { workdays: [1, 2, 3, 4, 5], holidays: new Set(["2027-03-08"]) };

describe("SIM-02 dias úteis", () => {
  test("SIM-02 fim de semana e feriado não são dias úteis", () => {
    expect(isWorkday("2027-03-05", cal)).toBe(true); // sexta
    expect(isWorkday("2027-03-06", cal)).toBe(false); // sábado
    expect(isWorkday("2027-03-07", cal)).toBe(false); // domingo
    expect(isWorkday("2027-03-08", cal)).toBe(false); // feriado
  });

  test("SIM-02 próximo dia útil pula sábado, domingo e feriado", () => {
    expect(nextWorkday("2027-03-05", cal)).toBe("2027-03-09");
    expect(nextWorkday("2027-03-01", cal)).toBe("2027-03-02");
  });

  test("SIM-02 duração em dias úteis é preservada", () => {
    expect(countWorkdays("2027-03-04", "2027-03-05", cal)).toBe(2);
    expect(countWorkdays("2027-03-05", "2027-03-09", cal)).toBe(2);
    expect(finishAfter("2027-03-09", 2, cal)).toBe("2027-03-10");
    expect(finishAfter("2027-03-05", 2, cal)).toBe("2027-03-09");
    expect(finishAfter("2027-03-05", 1, cal)).toBe("2027-03-05");
  });

  test("SIM-02 calendário com sábado útil", () => {
    const sat: WorkCalendar = { workdays: [1, 2, 3, 4, 5, 6], holidays: new Set() };
    expect(nextWorkday("2027-03-05", sat)).toBe("2027-03-06");
  });
});

describe("Ordenação da grade (rank)", () => {
  test("rank entre dois valores fica entre eles e nunca termina em 0", () => {
    const pairs: [string | null, string | null][] = [
      [null, null], ["a", "b"], ["a", "a1"], ["az", "b"], [null, "1"], ["i", null], ["z", null], ["a0001", "a0002"],
    ];
    for (const [a, b] of pairs) {
      const r = rankBetween(a, b);
      if (a !== null) expect(r > a).toBe(true);
      if (b !== null) expect(r < b).toBe(true);
      expect(r.endsWith("0")).toBe(false);
    }
  });

  test("inserir sempre no fim mantém a ordem e cresce devagar", () => {
    let r: string | null = null;
    const all: string[] = [];
    for (let i = 0; i < 2000; i++) {
      const next = rankAfter(r);
      if (r !== null) expect(next > r).toBe(true);
      all.push(next);
      r = next;
    }
    expect(r!.length).toBeLessThan(80);
    expect([...all].sort()).toEqual(all);
  });

  test("inserir repetidamente no mesmo ponto continua possível", () => {
    let lo = "i";
    const hi = "j";
    for (let i = 0; i < 200; i++) {
      const r = rankBetween(lo, hi);
      expect(r > lo && r < hi).toBe(true);
      lo = r;
    }
  });
});
