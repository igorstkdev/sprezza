// Dias úteis pelo calendário da organização (work_calendar + holiday).
// Base do SIM-02 (empurrar sucessoras) e, na fatia 4, do CPM.
// Datas de negócio como "AAAA-MM-DD", sem fuso: a conta é feita em UTC.

export interface WorkCalendar {
  /** Dias da semana úteis, ISO: 1 = segunda … 7 = domingo. */
  workdays: readonly number[];
  /** Feriados "AAAA-MM-DD". */
  holidays: ReadonlySet<string>;
}

const DAY = 86_400_000;
/** Teto de segurança: um calendário sem dia útil não pode travar o laço. */
const MAX_STEPS = 3660;

function toTime(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

function fromTime(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return fromTime(toTime(iso) + n * DAY);
}

export function isWorkday(iso: string, cal: WorkCalendar): boolean {
  const dow = new Date(toTime(iso)).getUTCDay() || 7;
  return cal.workdays.includes(dow) && !cal.holidays.has(iso);
}

/** Primeiro dia útil depois de `iso` (exclusive). */
export function nextWorkday(iso: string, cal: WorkCalendar): string {
  let d = iso;
  for (let i = 0; i < MAX_STEPS; i++) {
    d = addDays(d, 1);
    if (isWorkday(d, cal)) return d;
  }
  throw new Error("Calendário sem dia útil");
}

/** Quantos dias úteis há entre início e término, inclusive. */
export function countWorkdays(start: string, finish: string, cal: WorkCalendar): number {
  let n = 0;
  for (let d = start, i = 0; d <= finish && i < MAX_STEPS; d = addDays(d, 1), i++) {
    if (isWorkday(d, cal)) n++;
  }
  return n;
}

/**
 * Término de uma tarefa que começa em `start` e dura `workdays` dias úteis
 * (o próprio início conta como o primeiro). Com 0 ou 1, termina no início.
 */
export function finishAfter(start: string, workdays: number, cal: WorkCalendar): string {
  let d = start;
  for (let left = workdays - 1; left > 0; left--) d = nextWorkday(d, cal);
  return d;
}
