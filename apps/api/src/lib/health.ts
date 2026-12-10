// Faixas da saúde calculada (§8.1) e conta do Índice de Aderência (§8.4).
// Funções puras; o serviço junta os dados do banco. Decisões do Igor de 09/12/2026:
//   - Sprint: burndown × linha ideal no dia; até 20% do total acima é âmbar;
//     impedimento crítico aberto há mais de 2 dias deixa vermelho.
//   - Aderência: 100 menos o peso de cada ocorrência na janela, mínimo 0.
import type { AdherenceItem, AdherenceWeights, HealthLevel } from "@sprezza/shared";

/** Limites padrão do §8.1 (a política pode endurecer; ainda sem tela). */
export const HEALTH_THRESHOLDS = {
  indexGreen: 0.95,
  indexRed: 0.9,
  /** Atraso previsto acima disto (fração da duração da baseline) é vermelho. */
  delayRed: 0.1,
  /** Restante acima do ideal até esta fração do total da sprint é âmbar. */
  sprintAmber: 0.2,
  /** Impedimento crítico aberto há mais destes dias corridos deixa a sprint vermelha. */
  impedimentDays: 2,
} as const;
const T = HEALTH_THRESHOLDS;

const ORDER: HealthLevel[] = ["green", "amber", "red"];

/** Saúde geral = a pior das dimensões aplicáveis (n_a fica de fora). */
export function worstLevel(levels: readonly HealthLevel[]): HealthLevel {
  const applicable = levels.filter((l) => l !== "n_a");
  if (!applicable.length) return "n_a";
  return applicable.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a));
}

/**
 * Prazo do Tradicional/Híbrido. `delayRatio` = atraso previsto (término
 * previsto − término da baseline, em dias úteis) ÷ duração da baseline;
 * ≤ 0 quando o previsto não passa da baseline.
 */
export function scheduleLevelEvm(x: { spi: number | null; delayRatio: number | null }): HealthLevel {
  const { spi, delayRatio } = x;
  if (spi === null && delayRatio === null) return "n_a";
  if ((spi !== null && spi < T.indexRed) || (delayRatio !== null && delayRatio > T.delayRed)) return "red";
  const spiOk = spi === null || spi >= T.indexGreen;
  const onTime = delayRatio === null || delayRatio <= 0;
  return spiOk && onTime ? "green" : "amber";
}

export function costLevel(cpi: number | null): HealthLevel {
  if (cpi === null) return "n_a";
  if (cpi >= T.indexGreen) return "green";
  return cpi >= T.indexRed ? "amber" : "red";
}

/** Sprint em andamento: restante × ideal do burndown no dia (mesma unidade). */
export function sprintLevel(x: { total: number; ideal: number; remaining: number; criticalImpedimentOverdue: boolean }): HealthLevel {
  if (x.criticalImpedimentOverdue) return "red";
  const excess = x.remaining - x.ideal;
  if (excess <= 1e-9) return "green";
  if (x.total <= 0) return "red";
  return excess / x.total <= T.sprintAmber + 1e-9 ? "amber" : "red";
}

/** Riscos críticos abertos: plano = plano de resposta; vencido = prazo da ação antes de hoje. */
export function risksLevel(critical: readonly { hasPlan: boolean; overdue: boolean }[]): HealthLevel {
  if (!critical.length) return "green";
  if (critical.some((r) => !r.hasPlan || r.overdue)) return "red";
  // Plano aprovado da 9a: um ou mais críticos, todos com plano em dia, ficam âmbar.
  return "amber";
}

/** Issues críticas não resolvidas: vencida = prazo antes de hoje. */
export function issuesLevel(critical: readonly { overdue: boolean }[]): HealthLevel {
  if (!critical.length) return "green";
  return critical.some((i) => i.overdue) ? "red" : "amber";
}

export type AdherenceCounts = {
  corrections: number;
  ignoredAlerts: number;
  staleTasks: number;
  timeboxOverruns: number;
  repeatedBlocks: number;
};

export type AdherenceBreakdown = Record<AdherenceItem, { count: number; weight: number; points: number }>;

/** §8.4: 100 menos o peso de cada ocorrência; nunca abaixo de 0. */
export function adherenceScore(c: AdherenceCounts, w: AdherenceWeights): { score: number; breakdown: AdherenceBreakdown } {
  const counts: Record<AdherenceItem, number> = {
    correction: c.corrections,
    ignoredAlert: c.ignoredAlerts,
    staleTask: c.staleTasks,
    timeboxOverrun: c.timeboxOverruns,
    repeatedBlock: c.repeatedBlocks,
  };
  const breakdown = {} as AdherenceBreakdown;
  let lost = 0;
  for (const k of Object.keys(counts) as AdherenceItem[]) {
    const points = counts[k] * w[k];
    breakdown[k] = { count: counts[k], weight: w[k], points };
    lost += points;
  }
  return { score: Math.max(0, 100 - lost), breakdown };
}
