// CPM de previsão (fatia 5a, §4.5 "o término previsto vem do CPM com as datas
// reais e o avanço atual"). Puro: sem banco.
//
// Escolhas de implementação (para revisão, docs/progresso.md):
//   - concluída: fica nas datas reais;
//   - em andamento: começa no início real; o restante, ceil(duração × (1 − %))
//     dias úteis, conta a partir de hoje (ou do início real, se for depois);
//   - não iniciada: segue as dependências, mas nunca começa antes de hoje;
//   - cancelada: fora, e as dependências que a citam não empurram ninguém.
import { computeCpm, type CpmDependency } from "./cpm.js";
import { cpmDates, workdayOnOrAfter, workdaySeries, type WorkCalendar } from "./workdays.js";

export interface ForecastTask {
  id: string;
  duration: number;
  status: "not_started" | "in_progress" | "completed" | "cancelled";
  actualStart: string | null;
  actualFinish: string | null;
  /** 0–100. */
  percent: number;
}

export interface ForecastDates {
  start: string;
  finish: string;
}

export function forecastSchedule(
  tasks: readonly ForecastTask[],
  deps: readonly CpmDependency[],
  opts: { projectStart: string; today: string; cal: WorkCalendar },
): Map<string, ForecastDates> {
  const out = new Map<string, ForecastDates>();
  const live = tasks.filter((t) => t.status !== "cancelled");
  if (!live.length) return out;
  const cpm = computeCpm(live.map((t) => ({ id: t.id, duration: Math.round(t.duration) })), deps);
  if (!cpm.ok) return out;

  // Âncora: o menor entre o início do projeto, hoje e as datas reais. Índice 0 = âncora.
  let anchor = opts.projectStart < opts.today ? opts.projectStart : opts.today;
  for (const t of live) {
    for (const d of [t.actualStart, t.actualFinish]) if (d && d < anchor) anchor = d;
  }
  anchor = workdayOnOrAfter(anchor, opts.cal);
  // Série longa o bastante: cresce sob demanda.
  let series = workdaySeries(anchor, 64, opts.cal);
  const grow = (n: number) => {
    if (n >= series.length) series = workdaySeries(anchor, Math.max(n + 1, series.length * 2), opts.cal);
  };
  const idxOf = (iso: string): number => {
    const d = workdayOnOrAfter(iso, opts.cal);
    while (series[series.length - 1]! < d) grow(series.length);
    return series.indexOf(d);
  };

  const today = idxOf(opts.today);
  const byId = new Map(live.map((t) => [t.id, t]));
  const preds = new Map<string, CpmDependency[]>();
  for (const d of deps) {
    if (!byId.has(d.predecessor) || !byId.has(d.successor)) continue;
    const list = preds.get(d.successor) ?? [];
    list.push(d);
    preds.set(d.successor, list);
  }
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const id of cpm.order) {
    const t = byId.get(id)!;
    const dur = Math.round(t.duration);
    let s: number;
    let f: number;
    if (t.status === "completed" && t.actualFinish) {
      f = idxOf(t.actualFinish) + 1;
      s = t.actualStart ? idxOf(t.actualStart) : f - Math.max(dur, 1);
      out.set(id, { start: t.actualStart ?? t.actualFinish, finish: t.actualFinish });
    } else if (t.status === "in_progress" && t.actualStart) {
      s = idxOf(t.actualStart);
      const remaining = Math.ceil(dur * (1 - t.percent / 100));
      f = Math.max(today, s) + remaining;
      if (f <= s) f = s + (dur > 0 ? 1 : 0);
    } else {
      s = today;
      for (const d of preds.get(id) ?? []) {
        const pEs = es.get(d.predecessor);
        const pEf = ef.get(d.predecessor);
        if (pEs === undefined || pEf === undefined) continue;
        let c: number;
        switch (d.type) {
          case "fs": c = pEf + d.lag; break;
          case "ss": c = pEs + d.lag; break;
          case "ff": c = pEf + d.lag - dur; break;
          case "sf": c = pEs + d.lag - dur; break;
        }
        if (c > s) s = c;
      }
      f = s + dur;
    }
    es.set(id, s);
    ef.set(id, f);
    if (!out.has(id)) {
      grow(Math.max(s, f) + 1);
      const dates = cpmDates(s, f, series);
      // Em andamento: o início é o real.
      out.set(id, t.status === "in_progress" && t.actualStart ? { start: t.actualStart, finish: dates.finish < t.actualStart ? t.actualStart : dates.finish } : dates);
    }
  }
  return out;
}

/** Maior término previsto. */
export function forecastFinish(dates: Map<string, ForecastDates>): string | null {
  let max: string | null = null;
  for (const d of dates.values()) if (!max || d.finish > max) max = d.finish;
  return max;
}
