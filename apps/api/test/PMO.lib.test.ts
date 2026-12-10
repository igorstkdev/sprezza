// Fatia 9b — funções puras do painel do PMO (§8.3) e da previsão Scrum (§8.5).
// Decisões do Igor de 09/12/2026 em docs/progresso.md.
import { describe, expect, test } from "vitest";
import { capacityWeek, percentile, velocityForecast } from "../src/lib/portfolio.js";
import type { WorkCalendar } from "../src/lib/workdays.js";

const CAL: WorkCalendar = { workdays: [1, 2, 3, 4, 5], holidays: new Set() };
// Semana de segunda 05/04/2027 a domingo 11/04/2027.
const WEEK = "2027-04-05";

describe("§8.5 previsão Scrum P50/P85 por velocity", () => {
  test("§8.5 percentil com interpolação linear (mediana e percentil 15)", () => {
    expect(percentile([10, 20, 30], 0.5)).toBe(20);
    expect(percentile([30, 10, 20], 0.15)).toBeCloseTo(13, 10);
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(25);
    expect(percentile([7], 0.15)).toBe(7);
  });

  test("§8.5 P50 = restante ÷ mediana; P85 = restante ÷ velocity no percentil 15; datas pela duração da última sprint", () => {
    const f = velocityForecast({
      velocities: [30, 10, 20],
      remaining: 40,
      lastSprint: { startDate: "2027-03-22", endDate: "2027-04-04" },
    });
    expect(f.status).toBe("ok");
    if (f.status !== "ok") return;
    // 40 ÷ 20 = 2 sprints; 40 ÷ 13 = 3,08 → 4 sprints. Sprint de 14 dias corridos.
    expect(f.p50).toEqual({ velocity: 20, sprints: 2, finish: "2027-05-02" });
    expect(f.p85!.velocity).toBeCloseTo(13, 10);
    expect(f.p85).toMatchObject({ sprints: 4, finish: "2027-05-30" });
  });

  test("§8.5 só as últimas 6 sprints entram (a mais recente primeiro)", () => {
    const f = velocityForecast({
      velocities: [10, 10, 10, 10, 10, 10, 1000],
      remaining: 20,
      lastSprint: { startDate: "2027-03-22", endDate: "2027-04-04" },
    });
    expect(f.status).toBe("ok");
    if (f.status === "ok") expect(f.p50.velocity).toBe(10);
  });

  test("§8.5 menos de 3 sprints encerradas: sem previsão", () => {
    const f = velocityForecast({ velocities: [10, 20], remaining: 40, lastSprint: { startDate: "2027-03-22", endDate: "2027-04-04" } });
    expect(f).toEqual({ status: "not_enough_sprints", closedSprints: 2, needed: 3 });
  });

  test("§8.5 nada restante: concluído; velocity zero no percentil 15: sem P85", () => {
    const last = { startDate: "2027-03-22", endDate: "2027-04-04" };
    expect(velocityForecast({ velocities: [10, 20, 30], remaining: 0, lastSprint: last })).toEqual({ status: "done" });
    const f = velocityForecast({ velocities: [0, 0, 30], remaining: 30, lastSprint: last });
    expect(f.status).toBe("ok");
    if (f.status === "ok") {
      expect(f.p50.velocity).toBe(0);
      expect(f.p50.sprints).toBeNull();
      expect(f.p85).toBeNull();
    }
  });
});

describe("§8.3 mapa de capacidade por semana", () => {
  test("§8.3 sem ausência: soma das alocações nos dias úteis do vínculo", () => {
    const w = capacityWeek(WEEK, [{ pct: 60, start: null, end: null }, { pct: 50, start: null, end: null }], [], CAL);
    expect(w).toMatchObject({ workdays: 5, absentDays: 0, pct: 110, absent: false, overloaded: true });
    // Vínculo que termina na quarta conta 3 dos 5 dias.
    const half = capacityWeek(WEEK, [{ pct: 100, start: null, end: "2027-04-07" }], [], CAL);
    expect(half.pct).toBe(60);
    expect(half.overloaded).toBe(false);
  });

  test("§8.3 ausência reduz a capacidade: 100% com um dia de férias = 125%", () => {
    const w = capacityWeek(WEEK, [{ pct: 100, start: null, end: null }], [{ start: "2027-04-09", end: "2027-04-20" }], CAL);
    expect(w).toMatchObject({ workdays: 5, absentDays: 1, pct: 125, overloaded: true });
    // Exatamente 100% não é sobrecarga.
    const ok = capacityWeek(WEEK, [{ pct: 80, start: null, end: null }], [{ start: "2027-04-09", end: "2027-04-09" }], CAL);
    expect(ok.pct).toBe(100);
    expect(ok.overloaded).toBe(false);
  });

  test("§8.3 semana toda ausente: Ausente, e sobrecarregado se houver alocação", () => {
    const off = { start: "2027-04-01", end: "2027-04-30" };
    expect(capacityWeek(WEEK, [{ pct: 20, start: null, end: null }], [off], CAL)).toMatchObject({
      pct: null, absent: true, overloaded: true,
    });
    expect(capacityWeek(WEEK, [], [off], CAL)).toMatchObject({ pct: null, absent: true, overloaded: false });
  });

  test("§8.3 feriado também tira o dia da capacidade e do vínculo", () => {
    const cal: WorkCalendar = { workdays: [1, 2, 3, 4, 5], holidays: new Set(["2027-04-05"]) };
    const w = capacityWeek(WEEK, [{ pct: 100, start: null, end: null }], [], cal);
    expect(w).toMatchObject({ workdays: 4, pct: 100, overloaded: false });
  });
});
