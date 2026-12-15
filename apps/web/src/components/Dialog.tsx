import { useEffect, useId, useRef, type ReactNode } from "react";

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
  const titleId = useId();
  const descId = useId();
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
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      style={{ width }}
      className="m-auto max-w-[calc(100vw-32px)] max-h-[calc(100vh-32px)] overflow-y-auto p-6 bg-surface text-text border border-border rounded-lg shadow-float backdrop:bg-[rgba(22,26,54,0.45)] backdrop:backdrop-blur-[2px] open:flex flex-col gap-4"
    >
      <h2 id={titleId} className="m-0 text-subtitle">
        {title}
      </h2>
      {description && (
        <p id={descId} className="m-0 text-text-muted">
          {description}
        </p>
      )}
      {children}
    </dialog>
  );
}
