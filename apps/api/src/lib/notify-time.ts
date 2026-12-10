// Relógio das notificações (§9.2): status report da segunda às 8h no fuso da
// organização, semana ISO e janela do "prazo em X dias". Datas em "AAAA-MM-DD".
import { STATUS_REPORT_HOUR, STATUS_REPORT_WEEKDAY } from "@sprezza/shared";

const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Dia da semana ISO (1 = segunda … 7 = domingo). */
export function isoWeekday(date: string): number {
  const w = utc(date).getUTCDay();
  return w === 0 ? 7 : w;
}

/** O status report da semana é devido nesta data e hora local? */
export function statusReportDue(localDate: string, localHour: number): boolean {
  return isoWeekday(localDate) === STATUS_REPORT_WEEKDAY && localHour >= STATUS_REPORT_HOUR;
}

/** Semana ISO 8601, como "2026-W51". */
export function isoWeekKey(date: string): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + 4 - isoWeekday(date)); // quinta-feira da mesma semana
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Último dia (inclusive) da janela "prazo em X dias corridos". */
export function dueSoonUntil(today: string, days: number): string {
  const d = utc(today);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}
