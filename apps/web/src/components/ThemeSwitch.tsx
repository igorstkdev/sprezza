import type { Theme } from "@sprezza/shared";
import { t } from "../i18n/pt-BR";

const options: Theme[] = ["light", "dark", "system"];

export function ThemeSwitch({ value, onChange }: { value: Theme; onChange: (t: Theme) => void }) {
  return (
    <div role="group" aria-label={t.theme.label} className="inline-flex p-[3px] gap-0.5 bg-surface-muted rounded-md">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className="h-[30px] px-3 rounded-[7px] text-label cursor-pointer transition-colors duration-150 ease-out text-text-muted aria-pressed:bg-surface aria-pressed:text-text"
        >
          {t.theme[o]}
        </button>
      ))}
    </div>
  );
}
