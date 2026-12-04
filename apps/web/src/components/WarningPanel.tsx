import { TriangleAlert } from "lucide-react";
import { t } from "../i18n/pt-BR";

/** Aviso não bloqueante: o servidor gravou, mas há algo a observar (ex.: NUC-06). */
export function WarningPanel({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div role="status" className="bg-warn-soft border border-warn rounded-lg px-4.5 py-4 flex flex-col gap-2 text-text">
      <div className="flex items-center gap-2 font-semibold text-warn">
        <TriangleAlert size={16} strokeWidth={1.5} aria-hidden />
        {t.common.warningTitle}
      </div>
      <ul className="m-0 pl-5 flex flex-col gap-1">
        {messages.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </div>
  );
}
