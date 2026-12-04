import { Check } from "lucide-react";

export interface Step {
  key: string;
  label: string;
}

/** Fases em sequência: concluídas, a atual (acento) e as futuras. Só exibe; avançar é ação do servidor. */
export function Stepper({ steps, current, label }: { steps: Step[]; current: number; label: string }) {
  return (
    <ol aria-label={label} className="m-0 p-0 list-none flex items-center gap-2 flex-wrap">
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={s.key} aria-current={active ? "step" : undefined} className="flex items-center gap-2">
            <span
              className={
                "inline-flex items-center justify-center size-6 rounded-pill border text-caption font-medium num " +
                (done
                  ? "bg-accent-soft text-accent border-accent"
                  : active
                    ? "bg-accent text-on-accent border-accent"
                    : "bg-surface text-text-muted border-border-strong")
              }
            >
              {done ? <Check size={14} strokeWidth={1.5} aria-hidden /> : i + 1}
            </span>
            <span className={active ? "font-medium text-text" : done ? "text-text" : "text-text-muted"}>{s.label}</span>
            {i < steps.length - 1 && <span aria-hidden className="w-8 h-px bg-border-strong" />}
          </li>
        );
      })}
    </ol>
  );
}
