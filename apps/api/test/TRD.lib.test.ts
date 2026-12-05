// CPM puro contra os gabaritos G1, G1.1, G1.2 e G2 (docs/spec/fixtures).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { computeCpm, type CpmDependency, type CpmTask, type DependencyType } from "../src/lib/cpm.js";
import {
  bacOf,
  computeEvm,
  dailyPv,
  earnedValue,
  pvCumulativeAt,
  pvCurve,
  weekStartOf,
  type PvTask,
} from "../src/lib/evm.js";
import { addDays, cpmDates, workdaySeries, type WorkCalendar } from "../src/lib/workdays.js";

function fixture<T>(name: string): T {
  const url = new URL(`../../../docs/spec/fixtures/${name}`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as T;
}

interface G1 {
  tasks: { id: string; duration: number }[];
  dependencies: [string, string, string, number][];
  expected: { projectDuration: number; criticalPath: string[]; tasks: Record<string, number[]> };
  variations: { id: string; change: Record<string, unknown>; expected: Record<string, unknown> }[];
}
interface G2 {
  projectStart: string;
  workdays: number[];
  holidays: { date: string }[];
  expected: Record<string, [string, string]>;
}

const g1 = fixture<G1>("g1-cpm.json");
const g2 = fixture<G2>("g2-calendario.json");

const tasks = (): CpmTask[] => g1.tasks.map((t) => ({ id: t.id, duration: t.duration }));
const deps = (): CpmDependency[] =>
  g1.dependencies.map(([p, s, type, lag]) => ({
    predecessor: p,
    successor: s,
    type: type.toLowerCase() as DependencyType,
    lag,
  }));

describe("TRD-07 CPM (gabarito G1)", () => {
  test("TRD-07 G1 passagens de ida e de volta e folga total", () => {
    const r = computeCpm(tasks(), deps());
    if (!r.ok) throw new Error("ciclo inesperado");
    expect(r.projectDuration).toBe(g1.expected.projectDuration);
    for (const [id, [es, ef, ls, lf, tf]] of Object.entries(g1.expected.tasks)) {
      const t = r.results.get(id)!;
      expect([t.earlyStart, t.earlyFinish, t.lateStart, t.lateFinish, t.totalFloat], id).toEqual([es, ef, ls, lf, tf]);
      expect(t.critical, id).toBe(tf === 0);
    }
    expect(r.criticalPath).toEqual(g1.expected.criticalPath);
  });

  test("TRD-07 G1.1 aumentar B para 6 dias recalcula o projeto", () => {
    const v = g1.variations.find((x) => x.id === "G1.1")!;
    const change = v.change as { task: string; duration: number };
    const exp = v.expected as { projectDuration: number; totalFloat: Record<string, number>; criticalPath: string[] };
    const r = computeCpm(
      tasks().map((t) => (t.id === change.task ? { ...t, duration: change.duration } : t)),
      deps(),
    );
    if (!r.ok) throw new Error("ciclo inesperado");
    expect(r.projectDuration).toBe(exp.projectDuration);
    for (const [id, tf] of Object.entries(exp.totalFloat)) expect(r.results.get(id)!.totalFloat, id).toBe(tf);
    expect(r.criticalPath).toEqual(exp.criticalPath);
  });

  test("TRD-07 lag negativo não começa antes do dia 0", () => {
    const r = computeCpm(
      [
        { id: "X", duration: 3 },
        { id: "Y", duration: 2 },
      ],
      [{ predecessor: "X", successor: "Y", type: "ss", lag: -2 }],
    );
    if (!r.ok) throw new Error("ciclo inesperado");
    expect(r.results.get("Y")!.earlyStart).toBe(0);
    const r2 = computeCpm(
      [
        { id: "X", duration: 3 },
        { id: "Y", duration: 2 },
      ],
      [{ predecessor: "X", successor: "Y", type: "fs", lag: -1 }],
    );
    if (!r2.ok) throw new Error("ciclo inesperado");
    expect(r2.results.get("Y")!.earlyStart).toBe(2);
    expect(r2.projectDuration).toBe(4);
  });

  test("TRD-07 dependência IT (início-término)", () => {
    const r = computeCpm(
      [
        { id: "X", duration: 3 },
        { id: "Y", duration: 2 },
      ],
      [{ predecessor: "X", successor: "Y", type: "sf", lag: 4 }],
    );
    if (!r.ok) throw new Error("ciclo inesperado");
    // Y termina 4 dias depois do início de X: EF = 4, ES = 2.
    expect(r.results.get("Y")).toMatchObject({ earlyStart: 2, earlyFinish: 4 });
  });
});

describe("TRD-08 ciclo (gabarito G1.2)", () => {
  test("TRD-08 G1.2 H→A forma ciclo e é recusado", () => {
    const v = g1.variations.find((x) => x.id === "G1.2")!;
    const [p, s, type, lag] = (v.change as { addDependency: [string, string, string, number] }).addDependency;
    const r = computeCpm(tasks(), [
      ...deps(),
      { predecessor: p, successor: s, type: type.toLowerCase() as DependencyType, lag },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.cycle).toContain("A");
    expect(r.cycle).toContain("H");
  });
});

describe("TRD-07 calendário (gabarito G2)", () => {
  test("TRD-07 G2 datas com fim de semana e feriado", () => {
    const cal: WorkCalendar = { workdays: g2.workdays, holidays: new Set(g2.holidays.map((h) => h.date)) };
    const r = computeCpm(tasks(), deps());
    if (!r.ok) throw new Error("ciclo inesperado");
    const series = workdaySeries(g2.projectStart, r.projectDuration + 1, cal);
    for (const [id, [start, finish]] of Object.entries(g2.expected)) {
      const t = r.results.get(id)!;
      expect(cpmDates(t.earlyStart, t.earlyFinish, series), id).toEqual({ start, finish });
    }
    // Decisão do Igor: o marco aparece no dia do término da antecessora.
    const m = r.results.get("M")!;
    expect(cpmDates(m.earlyStart, m.earlyFinish, series)).toEqual({ start: "2027-05-04", finish: "2027-05-04" });
  });

  test("TRD-07 projeto que começa no sábado ancora no primeiro dia útil", () => {
    const cal: WorkCalendar = { workdays: [1, 2, 3, 4, 5], holidays: new Set() };
    expect(workdaySeries("2027-04-10", 2, cal)).toEqual(["2027-04-12", "2027-04-13"]);
  });
});

// ------------------------------------------------------------ EVM (G3)

interface G3 {
  bac: number;
  weeks: number;
  statusWeek: number;
  tasks: { id: string; budget: number; weeks: number[] }[];
  pvCumulativeByWeek: number[];
  status: { percentComplete: Record<string, number>; ac: number };
  expected: Record<string, number>;
  trap: { simpleAverageEv: number };
}
const g3 = fixture<G3>("g3-evm.json");
const MON_FRI: WorkCalendar = { workdays: [1, 2, 3, 4, 5], holidays: new Set() };
/** Semana 1 do G3 = segunda 04/01/2027. */
const WEEK1 = "2027-01-04";
const weekMonday = (w: number) => addDays(WEEK1, (w - 1) * 7);
const weekFriday = (w: number) => addDays(weekMonday(w), 4);
const g3Tasks = (): PvTask[] =>
  g3.tasks.map((t) => ({
    id: t.id,
    cost: t.budget,
    start: weekMonday(Math.min(...t.weeks)),
    finish: weekFriday(Math.max(...t.weeks)),
  }));

describe("TRD-16 EVM (gabarito G3)", () => {
  test("TRD-16 G3 curva S: PV acumulado semana a semana, linear por dia útil", () => {
    const curve = pvCurve(g3Tasks(), MON_FRI);
    expect(curve.map((c) => c.weekStart)).toEqual(Array.from({ length: g3.weeks }, (_, i) => weekMonday(i + 1)));
    curve.forEach((c, i) => expect(c.pvCumulative, `semana ${i + 1}`).toBeCloseTo(g3.pvCumulativeByWeek[i]!, 6));
  });

  test("TRD-16 G3 indicadores no fim da semana 4 conferem com o gabarito", () => {
    const statusDate = addDays(weekMonday(g3.statusWeek), 6); // domingo
    const pv = pvCumulativeAt(g3Tasks(), MON_FRI, statusDate);
    const r = computeEvm({
      bac: bacOf(g3Tasks()),
      pv,
      ac: g3.status.ac,
      items: g3.tasks.map((t) => ({ budget: t.budget, percent: g3.status.percentComplete[t.id]! })),
    });
    const e = g3.expected;
    expect(r.bac).toBe(g3.bac);
    expect(r.pv).toBeCloseTo(e.pv!, 6);
    expect(r.ev).toBeCloseTo(e.ev!, 6);
    expect(r.ac).toBeCloseTo(e.ac!, 6);
    expect(r.sv).toBeCloseTo(e.sv!, 6);
    expect(r.cv).toBeCloseTo(e.cv!, 6);
    // Índices com 4 casas; reais com 2 (o gabarito traz 1): arredonda só na comparação.
    expect(round(r.spi!, 4)).toBe(e.spi);
    expect(round(r.cpi!, 4)).toBe(e.cpi);
    expect(round(r.tcpi!, 4)).toBe(e.tcpi);
    expect(round(r.eacCpi!, 1)).toBe(e.eacCpi);
    expect(round(r.eacAdditive, 1)).toBe(e.eacAdditive);
    expect(round(r.eacComposite!, 1)).toBe(e.eacComposite);
    expect(round(r.etc!, 1)).toBe(e.etc);
    expect(round(r.vac!, 1)).toBe(e.vac);
  });

  test("TRD-16 G3 armadilha: EV ponderado pelo orçamento, nunca média simples", () => {
    const ev = earnedValue(g3.tasks.map((t) => ({ budget: t.budget, percent: g3.status.percentComplete[t.id]! })));
    expect(ev).toBeCloseTo(47000, 6);
    expect(ev).not.toBeCloseTo(g3.trap.simpleAverageEv, 0);
  });

  test("TRD-16 PV pula feriado e marco não tem PV", () => {
    const cal: WorkCalendar = { workdays: [1, 2, 3, 4, 5], holidays: new Set(["2027-04-21"]) };
    // 19/04 a 23/04 com feriado na quarta: 4 dias úteis de 1.000.
    const tasksPv: PvTask[] = [
      { id: "X", cost: 4000, start: "2027-04-19", finish: "2027-04-23" },
      { id: "M", cost: 9999, start: "2027-04-23", finish: "2027-04-23", milestone: true },
    ];
    const daily = dailyPv(tasksPv, cal);
    expect(daily.get("2027-04-21")).toBeUndefined();
    expect(daily.get("2027-04-22")).toBeCloseTo(1000, 6);
    expect(pvCumulativeAt(tasksPv, cal, "2027-04-20")).toBeCloseTo(2000, 6);
    expect(bacOf(tasksPv)).toBe(4000);
  });

  test("TRD-16 sem custo real os índices de custo ficam nulos", () => {
    const r = computeEvm({ bac: 1000, pv: 0, ac: 0, items: [{ budget: 1000, percent: 0 }] });
    expect(r.spi).toBeNull();
    expect(r.cpi).toBeNull();
    expect(r.eacCpi).toBeNull();
  });

  test("TRD-16 semana começa na segunda", () => {
    expect(weekStartOf("2027-01-10")).toBe("2027-01-04"); // domingo
    expect(weekStartOf("2027-01-04")).toBe("2027-01-04");
    expect(weekStartOf("2027-01-06")).toBe("2027-01-04");
  });
});

function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
