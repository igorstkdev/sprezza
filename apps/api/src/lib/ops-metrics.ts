// Fatia 11 — métricas do Quadro Operacional (§6.2, OPS-03), calculadas só a
// partir dos movimentos gravados pelo banco (ops_card_move). Funções puras.
// Decisões do Igor (10/12/2026):
//   lead  = criação do cartão → entrada numa coluna de conclusão;
//   cycle = primeira saída da primeira coluna (menor rank) → conclusão;
//   idade = agora − início do cycle, para cartão fora da primeira coluna e fora da conclusão;
//   vazão = cartões que entraram em conclusão por semana (seg–dom, fuso da org);
//   cartão reaberto conta pela última entrada em conclusão; convertido sai de tudo (OPS-05).
import { percentile } from "./portfolio.js";

const DAY_MS = 86_400_000;

export interface MetricsColumn {
  id: string;
  rank: number;
  isDone: boolean;
}
export interface MetricsCard {
  id: string;
  title: string;
  columnId: string;
  convertedProjectId: string | null;
  createdAt: string;
  /** Em ordem cronológica, incluindo a entrada na criação. */
  moves: { toColumnId: string; movedAt: string }[];
}
export interface CardTimes {
  doneAt: string | null;
  cycleStart: string | null;
  leadDays: number | null;
  cycleDays: number | null;
  ageDays: number | null;
}
export interface Stats {
  count: number;
  average: number | null;
  p50: number | null;
  p85: number | null;
}
export interface BoardMetrics {
  lead: Stats;
  cycle: Stats;
  throughput: { weekStart: string; count: number }[];
  aging: { cardId: string; title: string; columnId: string; ageDays: number }[];
}

/** Dias corridos com uma casa. */
function days(from: string, to: string): number {
  return Math.round(((Date.parse(to) - Date.parse(from)) / DAY_MS) * 10) / 10;
}
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function firstColumnId(columns: readonly MetricsColumn[]): string | null {
  let first: MetricsColumn | null = null;
  for (const c of columns) if (!first || c.rank < first.rank) first = c;
  return first?.id ?? null;
}

export function cardTimes(card: MetricsCard, columns: readonly MetricsColumn[], now: string): CardTimes {
  const done = new Set(columns.filter((c) => c.isDone).map((c) => c.id));
  const first = firstColumnId(columns);
  const current = card.moves.length ? card.moves[card.moves.length - 1]!.toColumnId : card.columnId;
  const cycleStart = card.moves.find((m) => m.toColumnId !== first)?.movedAt ?? null;
  let doneAt: string | null = null;
  if (done.has(current)) {
    for (const m of card.moves) if (done.has(m.toColumnId)) doneAt = m.movedAt;
  }
  const inProgress = !done.has(current) && current !== first && cycleStart !== null;
  return {
    doneAt,
    cycleStart,
    leadDays: doneAt ? days(card.createdAt, doneAt) : null,
    cycleDays: doneAt && cycleStart ? days(cycleStart, doneAt) : null,
    ageDays: inProgress ? days(cycleStart!, now) : null,
  };
}

/** Data local (AAAA-MM-DD) de um instante no fuso dado. */
export function localDate(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(instant),
  );
}

/** Segunda-feira da semana de uma data. */
export function weekStart(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - (dow - 1));
  return d.toISOString().slice(0, 10);
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function stats(values: number[]): Stats {
  if (!values.length) return { count: 0, average: null, p50: null, p85: null };
  return {
    count: values.length,
    average: round1(values.reduce((a, b) => a + b, 0) / values.length),
    p50: round1(percentile(values, 0.5)),
    p85: round1(percentile(values, 0.85)),
  };
}

/**
 * Métricas do quadro. Lead e cycle usam os cartões concluídos dentro da janela
 * da vazão (as `weeks` semanas que terminam na semana atual).
 */
export function boardMetrics(
  cards: readonly MetricsCard[],
  columns: readonly MetricsColumn[],
  now: string,
  timeZone: string,
  weeks: number,
): BoardMetrics {
  const current = weekStart(localDate(now, timeZone));
  const weekList = Array.from({ length: weeks }, (_, i) => addDays(current, -7 * (weeks - 1 - i)));
  const counts = new Map(weekList.map((w) => [w, 0]));
  const lead: number[] = [];
  const cycle: number[] = [];
  const aging: BoardMetrics["aging"] = [];
  for (const c of cards) {
    if (c.convertedProjectId) continue;
    const t = cardTimes(c, columns, now);
    if (t.doneAt) {
      const w = weekStart(localDate(t.doneAt, timeZone));
      if (counts.has(w)) {
        counts.set(w, counts.get(w)! + 1);
        if (t.leadDays !== null) lead.push(t.leadDays);
        if (t.cycleDays !== null) cycle.push(t.cycleDays);
      }
    } else if (t.ageDays !== null) {
      aging.push({ cardId: c.id, title: c.title, columnId: c.columnId, ageDays: t.ageDays });
    }
  }
  aging.sort((a, b) => b.ageDays - a.ageDays);
  return {
    lead: stats(lead),
    cycle: stats(cycle),
    throughput: weekList.map((w) => ({ weekStart: w, count: counts.get(w)! })),
    aging,
  };
}
