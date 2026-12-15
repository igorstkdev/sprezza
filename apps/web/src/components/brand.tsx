// Identidade visual v2 (pedido do Igor, 14/12/2026): cada tipo de trabalho tem a sua cor,
// usada em chip, ponto e barra. As cores vêm dos tokens type-* (docs/design/tokens.json).
import { t } from "../i18n/pt-BR";

export type WorkKind = "simple" | "traditional" | "hybrid" | "scrum" | "ops";

/** Classes literais (o Tailwind só gera o que aparece escrito no código). */
export const kindStyle: Record<WorkKind, { fill: string; text: string; soft: string; border: string }> = {
  simple: { fill: "bg-type-simple", text: "text-type-simple", soft: "bg-type-simple-soft", border: "hover:border-type-simple" },
  traditional: { fill: "bg-type-traditional", text: "text-type-traditional", soft: "bg-type-traditional-soft", border: "hover:border-type-traditional" },
  hybrid: { fill: "bg-type-hybrid", text: "text-type-hybrid", soft: "bg-type-hybrid-soft", border: "hover:border-type-hybrid" },
  scrum: { fill: "bg-type-scrum", text: "text-type-scrum", soft: "bg-type-scrum-soft", border: "hover:border-type-scrum" },
  ops: { fill: "bg-type-ops", text: "text-type-ops", soft: "bg-type-ops-soft", border: "hover:border-type-ops" },
};

export function asKind(type: string): WorkKind {
  return type in kindStyle ? (type as WorkKind) : "simple";
}

export function kindLabel(kind: WorkKind): string {
  return kind === "ops" ? t.ui.boards.kind : (t.projects.types[kind] ?? kind);
}

/** Chip do tipo: ponto colorido + nome, sobre o tom suave do tipo. */
export function TypeChip({ type, className = "" }: { type: string; className?: string }) {
  const k = asKind(type);
  const s = kindStyle[k];
  return (
    <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-pill text-caption font-semibold whitespace-nowrap ${s.soft} ${s.text} ${className}`}>
      <span className={`size-2 rounded-full ${s.fill}`} aria-hidden />
      {kindLabel(k)}
    </span>
  );
}

/** O símbolo da marca em SVG (as três barras da logo), em qualquer tamanho. */
export function BrandMark({ size = 28, ink = "currentColor" }: { size?: number; ink?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden focusable="false">
      <path d="M24 15 C12 15 9 32 18 32" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      <path d="M46 32 C57 32 55 49 40 49" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      <rect x="24" y="10" width="30" height="10" rx="5" fill={ink} />
      <rect x="18" y="27" width="28" height="10" rx="5" fill="var(--brand)" />
      <rect x="10" y="44" width="30" height="10" rx="5" fill={ink} />
    </svg>
  );
}

/** Iniciais para o avatar (duas letras no máximo). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}
