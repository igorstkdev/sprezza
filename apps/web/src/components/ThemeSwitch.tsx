import { Monitor, Moon, Sun } from "lucide-react";
import type { Theme } from "@sprezza/shared";
import { t } from "../i18n/pt-BR";

const options: { value: Theme; Icon: typeof Sun }[] = [
  { value: "light", Icon: Sun },
  { value: "dark", Icon: Moon },
  { value: "system", Icon: Monitor },
];

/** Tema por ícone (sol, lua, monitor); o nome aparece na dica e para leitores de tela. */
export function ThemeSwitch({ value, onChange }: { value: Theme; onChange: (t: Theme) => void }) {
  return (
    <div role="group" aria-label={t.theme.label} className="inline-flex p-1 gap-0.5 bg-surface-muted rounded-pill">
      {options.map(({ value: o, Icon }) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          aria-label={t.theme[o]}
          title={t.ui.themeTitle(t.theme[o])}
          onClick={() => onChange(o)}
          className="grid place-items-center size-8 rounded-full cursor-pointer text-text-muted transition-colors duration-150 ease-out hover:text-text aria-pressed:bg-surface aria-pressed:text-text aria-pressed:shadow-[0_1px_3px_rgba(22,26,54,0.16)]"
        >
          <Icon size={16} strokeWidth={1.75} aria-hidden />
        </button>
      ))}
    </div>
  );
}
