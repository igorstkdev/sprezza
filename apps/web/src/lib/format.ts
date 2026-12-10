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

/** Instante ISO -> "03/12 14:05" (horário local do navegador). */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Quem fez a escrita na auditoria; por automação: "automação X, configurada por Fulano" (AUT-03). */
export function auditActor(e: { actorName: string | null; automationName?: string | null }): string {
  if (e.automationName) return `automação ${e.automationName}, configurada por ${e.actorName ?? "—"}`;
  return e.actorName ?? "—";
}
