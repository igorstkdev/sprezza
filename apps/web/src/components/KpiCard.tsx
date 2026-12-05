import type { ReactNode } from "react";

type Tone = "neutral" | "good" | "warn" | "critical";
const noteTone: Record<Tone, string> = {
  neutral: "text-text-muted",
  good: "text-good",
  warn: "text-warn",
  critical: "text-critical",
};

/** Cartão de indicador (docs/design/componentes-referencia.css .sz-kpi): rótulo, valor em Geist Mono e nota de status. */
export function KpiCard({ label, value, note, tone = "neutral" }: { label: string; value: ReactNode; note?: ReactNode; tone?: Tone }) {
  return (
    <div className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-1.5 min-w-0" data-testid="kpi">
      <span className="text-label text-text-muted">{label}</span>
      <span className="text-kpi num">{value}</span>
      {note && <span className={`text-caption ${noteTone[tone]}`}>{note}</span>}
    </div>
  );
}
