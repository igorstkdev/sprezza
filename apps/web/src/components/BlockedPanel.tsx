import { OctagonAlert } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { t } from "../i18n/pt-BR";

const RULE = /^[A-Z]{3}-\d{2}$/;

/** Toda recusa do servidor: o que aconteceu e o que falta (§10.1, princípio 5). */
export function BlockedPanel({ error }: { error: RuleErrorBody }) {
  return (
    <div role="alert" className="bg-critical-soft border border-critical rounded-lg px-4.5 py-4 flex flex-col gap-2.5 text-text">
      <div className="flex items-center gap-2 font-semibold text-critical">
        <OctagonAlert size={16} strokeWidth={1.5} aria-hidden />
        {error.message || t.blocked.title}
      </div>
      {error.missing.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-label">{t.blocked.missing}</span>
          <ul className="m-0 pl-5 flex flex-col gap-1">
            {error.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {RULE.test(error.code) && <span className="text-caption text-text-muted">{t.blocked.rule(error.code)}</span>}
    </div>
  );
}
