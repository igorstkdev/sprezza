import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { t } from "../i18n/pt-BR";

/**
 * Botão voltar das telas de detalhe (pedido do Igor, 14/12/2026). Volta pelo histórico
 * quando a pessoa chegou navegando pelo app; aberto por link direto, vai para `fallback`.
 */
export function BackButton({ fallback, label }: { fallback: string; label: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  // O React Router marca com "default" a primeira entrada da sessão (link direto, recarga).
  const cameFromApp = location.key !== "default";
  return (
    <button
      type="button"
      onClick={() => (cameFromApp ? navigate(-1) : navigate(fallback))}
      aria-label={t.ui.backTo(label)}
      className="group inline-flex items-center gap-2 h-9 pl-1 pr-3.5 w-fit rounded-pill border border-border bg-surface text-label text-text cursor-pointer transition-colors duration-150 ease-out hover:border-border-strong hover:bg-surface-muted"
    >
      <span className="grid place-items-center size-7 rounded-full bg-selected text-on-selected transition-transform duration-150 ease-out group-hover:-translate-x-0.5">
        <ArrowLeft size={15} strokeWidth={2} aria-hidden />
      </span>
      {label}
    </button>
  );
}
