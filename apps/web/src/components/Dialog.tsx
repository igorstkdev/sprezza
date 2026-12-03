import { useEffect, useRef, type ReactNode } from "react";

/** Modal nativo (<dialog>): foco, Esc e camada superior de graça. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  width = 440,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      style={{ width }}
      className="m-auto max-w-[calc(100vw-32px)] p-6 bg-surface text-text border border-border rounded-lg shadow-float backdrop:bg-[rgba(14,23,38,0.32)] open:flex flex-col gap-4"
    >
      <h2 className="m-0 text-subtitle">{title}</h2>
      {description && <p className="m-0 text-text-muted">{description}</p>}
      {children}
    </dialog>
  );
}
