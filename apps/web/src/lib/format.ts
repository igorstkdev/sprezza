import { ApiError } from "./api";
import type { RuleErrorBody } from "@sprezza/shared";
import { t } from "../i18n/pt-BR";

/** "2026-12-03" -> "03/12/2026" (sem passar por Date, evita fuso). */
export function fmtDate(d: string | null | undefined): string {
  if (!d) return "";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const fmtBRL = (v: string | number) => brl.format(Number(v));
export const fmtNum = (v: string | number, digits = 2) =>
  Number(v).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function asRuleError(e: unknown): RuleErrorBody {
  return e instanceof ApiError ? e.body : { code: "VALIDATION", message: t.common.error, missing: [] };
}

export const todayIso = () => new Date().toLocaleDateString("sv-SE");
