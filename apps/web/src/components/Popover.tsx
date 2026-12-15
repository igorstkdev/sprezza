import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Menu suspenso: abre abaixo do gatilho, fecha com Esc, clique fora ou ao escolher.
 * `side` decide o canto de alinhamento; `up` abre para cima (rodapé do menu lateral).
 */
export function Popover({
  trigger,
  children,
  label,
  align = "end",
  up = false,
  width = 220,
}: {
  trigger: (p: { open: boolean; toggle: () => void; id: string }) => ReactNode;
  children: (close: () => void) => ReactNode;
  label: string;
  align?: "start" | "end";
  up?: boolean;
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const close = () => setOpen(false);
  return (
    <div ref={box} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o), id })}
      {open && (
        <div
          id={id}
          role="menu"
          aria-label={label}
          style={{ width, transformOrigin: `${up ? "bottom" : "top"} ${align === "end" ? "right" : "left"}` }}
          className={`sz-pop absolute z-50 ${up ? "bottom-full mb-2" : "top-full mt-2"} ${align === "end" ? "right-0" : "left-0"} p-1.5 bg-surface text-text border border-border rounded-md shadow-float`}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

/** Opção do menu suspenso. `selected` marca a escolha atual (tema, por exemplo). */
export function MenuItem({
  icon,
  children,
  onSelect,
  selected,
  hint,
  danger,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  selected?: boolean;
  hint?: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role={selected === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={selected}
      onClick={onSelect}
      className={`group w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[8px] text-left cursor-pointer transition-colors duration-150 hover:bg-surface-muted focus-visible:bg-surface-muted ${danger ? "text-critical" : "text-text"} aria-checked:font-medium`}
    >
      {icon && <span className="grid place-items-center size-5 text-text-muted group-aria-checked:text-accent">{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {hint}
    </button>
  );
}
