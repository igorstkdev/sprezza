import { Check, Monitor, Moon, Sun } from "lucide-react";
import type { Theme } from "@sprezza/shared";
import { Popover, MenuItem } from "./Popover";
import { t } from "../i18n/pt-BR";

const ICONS: Record<Theme, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };
const ORDER: Theme[] = ["light", "dark", "system"];

/**
 * Tema em menu suspenso (pedido do Igor, 14/12/2026): o botão mostra o ícone do tema
 * atual; o menu lista Claro, Escuro e Sistema. O ícone gira ao trocar.
 */
export function ThemeSwitch({ value, onChange }: { value: Theme; onChange: (t: Theme) => void }) {
  const Current = ICONS[value];
  return (
    <Popover
      label={t.theme.label}
      width={196}
      trigger={({ open, toggle, id }) => (
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-label={`${t.theme.label}: ${t.theme[value]}`}
          title={t.ui.themeTitle(t.theme[value])}
          className="group grid place-items-center size-9 rounded-full border border-border bg-surface text-text-muted cursor-pointer transition-colors duration-150 hover:text-text hover:border-border-strong aria-expanded:text-text aria-expanded:border-border-strong"
        >
          <Current key={value} size={17} strokeWidth={1.75} className="sz-swap" aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <>
          <p className="m-0 px-2.5 pt-1 pb-1.5 text-caption text-text-muted">{t.theme.label}</p>
          {ORDER.map((o) => {
            const Icon = ICONS[o];
            return (
              <MenuItem
                key={o}
                selected={o === value}
                icon={<Icon size={16} strokeWidth={1.75} className="sz-ico sz-ico-spin" aria-hidden />}
                hint={o === value ? <Check size={14} className="text-accent" aria-hidden /> : undefined}
                onSelect={() => {
                  onChange(o);
                  close();
                }}
              >
                {t.theme[o]}
              </MenuItem>
            );
          })}
        </>
      )}
    </Popover>
  );
}
