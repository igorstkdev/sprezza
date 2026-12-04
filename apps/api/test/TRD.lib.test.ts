// CPM puro contra os gabaritos G1, G1.1, G1.2 e G2 (docs/spec/fixtures).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { computeCpm, type CpmDependency, type CpmTask, type DependencyType } from "../src/lib/cpm.js";
import { cpmDates, workdaySeries, type WorkCalendar } from "../src/lib/workdays.js";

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
