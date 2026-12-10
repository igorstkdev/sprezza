// Fatia 9b — contas puras do painel do PMO (§8.3) e da previsão Scrum (§8.5).
// Decisões do Igor de 09/12/2026 (docs/progresso.md):
//   - previsão: últimas até 6 sprints encerradas (mínimo 3); P50 = restante ÷
//     mediana da velocity; P85 = restante ÷ velocity no percentil 15; sprints →
//     data pela duração da última sprint;
//   - capacidade: carga = Σ alocação% × dias úteis do vínculo na semana;
//     capacidade = dias úteis − dias de ausência; acima de 100% em destaque.
import { VELOCITY_MIN_SPRINTS, VELOCITY_WINDOW } from "@sprezza/shared";
import { addDays, countWorkdays, isWorkday, type WorkCalendar } from "./workdays.js";

/** Percentil `p` (0–1) com interpolação linear entre os vizinhos (inclusivo). */
export function percentile(values: readonly number[], p: number): number {
  if (!values.length) throw new Error("Sem valores");
  const v = [...values].sort((a, b) => a - b);
  const pos = (v.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return v[lo]! + (v[hi]! - v[lo]!) * (pos - lo);
}

export interface ForecastBand {
  velocity: number;
  /** Sprints necessárias; null com velocity zero. */
  sprints: number | null;
  finish: string | null;
}

export type VelocityForecast =
  | { status: "not_enough_sprints"; closedSprints: number; needed: number }
  | { status: "done" }
  | { status: "ok"; p50: ForecastBand; p85: ForecastBand | null };

export function velocityForecast(input: {
  /** Velocity das sprints encerradas, da mais recente para a mais antiga. */
  velocities: readonly number[];
  remaining: number;
  lastSprint: { startDate: string; endDate: string } | null;
}): VelocityForecast {
  const window = input.velocities.slice(0, VELOCITY_WINDOW);
  if (window.length < VELOCITY_MIN_SPRINTS || !input.lastSprint) {
    return { status: "not_enough_sprints", closedSprints: window.length, needed: VELOCITY_MIN_SPRINTS };
  }
  if (input.remaining <= 0) return { status: "done" };
  const { startDate, endDate } = input.lastSprint;
  const length = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1;
  const band = (velocity: number): ForecastBand => {
    if (velocity <= 0) return { velocity, sprints: null, finish: null };
    // Tolerância de ponto flutuante: 40 ÷ 13,000000001 não vira 4 sprints.
    const sprints = Math.ceil(input.remaining / velocity - 1e-9);
    return { velocity, sprints, finish: addDays(endDate, sprints * length) };
  };
  const p50 = band(percentile(window, 0.5));
  const p85 = band(percentile(window, 0.15));
  return { status: "ok", p50, p85: p85.sprints === null ? null : p85 };
}

export interface CapacityAllocation {
  /** Alocação em % (0–100+). */
  pct: number;
  start: string | null;
  end: string | null;
}

export interface CapacityCell {
  weekStart: string;
  /** Dias úteis da semana (calendário da organização). */
  workdays: number;
  /** Dias úteis de ausência na semana. */
  absentDays: number;
  /** Carga ÷ capacidade em %; null quando não há capacidade na semana. */
  pct: number | null;
  /** A semana inteira é ausência. */
  absent: boolean;
  overloaded: boolean;
}

/** Uma semana (segunda a domingo, a partir de `weekStart`) de uma pessoa. */
export function capacityWeek(
  weekStart: string,
  allocations: readonly CapacityAllocation[],
  absences: readonly { start: string; end: string }[],
  cal: WorkCalendar,
): CapacityCell {
  const weekEnd = addDays(weekStart, 6);
  const workdays = countWorkdays(weekStart, weekEnd, cal);
  let absentDays = 0;
  for (let d = weekStart; d <= weekEnd; d = addDays(d, 1)) {
    if (isWorkday(d, cal) && absences.some((a) => a.start <= d && d <= a.end)) absentDays++;
  }
  let load = 0;
  for (const a of allocations) {
    const from = a.start && a.start > weekStart ? a.start : weekStart;
    const to = a.end && a.end < weekEnd ? a.end : weekEnd;
    if (from > to) continue;
    load += a.pct * countWorkdays(from, to, cal);
  }
  const available = workdays - absentDays;
  if (available <= 0) {
    const absent = workdays > 0;
    return { weekStart, workdays, absentDays, pct: null, absent, overloaded: absent && load > 0 };
  }
  const pct = load / available;
  return { weekStart, workdays, absentDays, pct, absent: false, overloaded: pct > 100 };
}

/** Dias úteis de desvio entre o término de referência e o previsto (positivo = atraso). */
export function deviationWorkdays(reference: string, forecast: string, cal: WorkCalendar): number {
  if (forecast > reference) return countWorkdays(addDays(reference, 1), forecast, cal);
  if (forecast < reference) return -countWorkdays(addDays(forecast, 1), reference, cal);
  return 0;
}
