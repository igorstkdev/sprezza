// Valor agregado (EVM), puro: sem banco. docs/spec/04-projeto-tradicional.md §4.5.
// Conferido pelo gabarito G3 (docs/spec/14-gabaritos-de-teste.md).
//
// Decisões do Igor (05/12/2026):
// - PV linear por dia útil da tarefa, somado por semana; marco tem PV 0;
// - BAC = soma do custo planejado das tarefas da baseline;
// - semana de segunda a domingo.
// Cálculo em precisão total; arredondar só na exibição.

import { addDays, isWorkday, type WorkCalendar } from "./workdays.js";

export interface PvTask {
  id: string;
  /** Custo planejado da baseline. */
  cost: number;
  start: string;
  finish: string;
  milestone?: boolean;
}

export interface EvItem {
  /** Custo planejado da baseline. */
  budget: number;
  /** 0–100. */
  percent: number;
}

export interface EvmInput {
  bac: number;
  pv: number;
  ac: number;
  items: readonly EvItem[];
}

export interface EvmResult {
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  sv: number;
  cv: number;
  spi: number | null;
  cpi: number | null;
  eacCpi: number | null;
  eacAdditive: number;
  eacComposite: number | null;
  etc: number | null;
  vac: number | null;
  tcpi: number | null;
}

/** Segunda-feira da semana de `iso`. */
export function weekStartOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() || 7;
  return addDays(iso, 1 - dow);
}

export function bacOf(tasks: readonly PvTask[]): number {
  return tasks.reduce((sum, t) => sum + (t.milestone ? 0 : t.cost), 0);
}

/** PV por dia útil: o custo de cada tarefa dividido igualmente pelos seus dias úteis. */
export function dailyPv(tasks: readonly PvTask[], cal: WorkCalendar): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of tasks) {
    if (t.milestone || !t.cost) continue;
    const days: string[] = [];
    for (let d = t.start; d <= t.finish; d = addDays(d, 1)) if (isWorkday(d, cal)) days.push(d);
    // Tarefa sem dia útil no intervalo: o custo cai no início.
    if (!days.length) days.push(t.start);
    const per = t.cost / days.length;
    for (const d of days) out.set(d, (out.get(d) ?? 0) + per);
  }
  return out;
}

/** PV acumulado até `date`, inclusive. */
export function pvCumulativeAt(tasks: readonly PvTask[], cal: WorkCalendar, date: string): number {
  let sum = 0;
  for (const [d, v] of dailyPv(tasks, cal)) if (d <= date) sum += v;
  return sum;
}

/** Curva S planejada: PV acumulado no fim de cada semana, da primeira à última. */
export function pvCurve(tasks: readonly PvTask[], cal: WorkCalendar): { weekStart: string; pvCumulative: number }[] {
  const daily = dailyPv(tasks, cal);
  if (!daily.size) return [];
  const byWeek = new Map<string, number>();
  for (const [d, v] of daily) {
    const w = weekStartOf(d);
    byWeek.set(w, (byWeek.get(w) ?? 0) + v);
  }
  const weeks = [...byWeek.keys()].sort();
  const out: { weekStart: string; pvCumulative: number }[] = [];
  let acc = 0;
  for (let w = weeks[0]!; w <= weeks[weeks.length - 1]!; w = addDays(w, 7)) {
    acc += byWeek.get(w) ?? 0;
    out.push({ weekStart: w, pvCumulative: acc });
  }
  return out;
}

/** EV = Σ (PV da tarefa × % concluído), ponderado; nunca média simples (G3). */
export function earnedValue(items: readonly EvItem[]): number {
  return items.reduce((sum, i) => sum + i.budget * (i.percent / 100), 0);
}

const div = (a: number, b: number): number | null => (b === 0 ? null : a / b);

export function computeEvm(input: EvmInput): EvmResult {
  const { bac, pv, ac } = input;
  const ev = earnedValue(input.items);
  const spi = div(ev, pv);
  const cpi = div(ev, ac);
  const eacCpi = cpi === null || cpi === 0 ? null : bac / cpi;
  const eacAdditive = ac + bac - ev;
  const eacComposite = cpi === null || spi === null || cpi * spi === 0 ? null : ac + (bac - ev) / (cpi * spi);
  return {
    bac,
    pv,
    ev,
    ac,
    sv: ev - pv,
    cv: ev - ac,
    spi,
    cpi,
    eacCpi,
    eacAdditive,
    eacComposite,
    etc: eacCpi === null ? null : eacCpi - ac,
    vac: eacCpi === null ? null : bac - eacCpi,
    tcpi: div(bac - ev, bac - ac),
  };
}
