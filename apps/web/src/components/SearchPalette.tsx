// Busca global (pedido do Igor, 14/12/2026, no estilo do Quote): Ctrl+K ou "/" abre;
// setas escolhem, Enter abre. O servidor só devolve o que a pessoa já vê.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  AlertTriangle, FileText, FolderKanban, Kanban, ListTodo, Search, ShieldAlert, SquareKanban, StickyNote, User, type LucideIcon,
} from "lucide-react";
import { useSearch, type SearchHit, type SearchKind } from "../lib/workspace";
import { asKind, kindStyle } from "./brand";
import { t } from "../i18n/pt-BR";

const KIND_ICON: Record<SearchKind, LucideIcon> = {
  project: FolderKanban,
  task: ListTodo,
  backlog: StickyNote,
  risk: ShieldAlert,
  issue: AlertTriangle,
  document: FileText,
  board: Kanban,
  card: SquareKanban,
  person: User,
};
const ORDER: SearchKind[] = ["project", "task", "backlog", "board", "card", "risk", "issue", "document", "person"];

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** Botão do cabeçalho que abre a busca, com o atalho visível. */
export function SearchButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex items-center gap-2.5 h-9 w-full max-w-[420px] pl-3 pr-2 rounded-pill border border-border bg-surface text-text-muted cursor-pointer transition-colors duration-150 hover:border-border-strong hover:text-text"
        aria-label={t.search.open}
      >
        <Search size={16} strokeWidth={1.75} className="sz-ico sz-ico-pop" aria-hidden />
        <span className="flex-1 text-left truncate">{t.search.placeholder}</span>
        <kbd className="hidden sm:inline-flex items-center h-6 px-1.5 rounded-[6px] border border-border bg-surface-muted text-caption num">
          {isMac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      {open && <SearchPalette onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const res = useSearch(q);
  const hits = useMemo(() => {
    const list = res.data ?? [];
    return ORDER.flatMap((k) => list.filter((h) => h.kind === k));
  }, [res.data]);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => setActive(0), [q]);

  function go(h: SearchHit | undefined) {
    if (!h) return;
    onClose();
    navigate(h.href);
  }

  const term = q.trim();
  let last: SearchKind | null = null;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={t.search.title}
      className="sz-pop mt-[12vh] mx-auto w-[640px] max-w-[calc(100vw-32px)] p-0 bg-surface text-text border border-border rounded-lg shadow-float backdrop:bg-[rgba(22,26,54,0.45)] backdrop:backdrop-blur-[2px] overflow-hidden"
    >
      <div className="flex items-center gap-3 h-14 px-4 border-b border-border">
        <Search size={18} strokeWidth={1.75} className="text-text-muted shrink-0" aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(hits[active]);
            }
          }}
          placeholder={t.search.placeholder}
          aria-label={t.search.title}
          aria-controls="sz-search-results"
          aria-activedescendant={hits[active] ? `sz-hit-${hits[active]!.kind}-${hits[active]!.id}` : undefined}
          className="flex-1 h-full bg-transparent text-body outline-none placeholder:text-text-muted"
        />
        <kbd className="h-6 px-1.5 rounded-[6px] border border-border bg-surface-muted text-caption text-text-muted">Esc</kbd>
      </div>
      <div id="sz-search-results" role="listbox" className="max-h-[56vh] overflow-y-auto p-2">
        {term.length < 2 && <p className="m-0 px-3 py-6 text-center text-text-muted">{t.search.hint}</p>}
        {term.length >= 2 && !res.isFetching && hits.length === 0 && (
          <p className="m-0 px-3 py-6 text-center text-text-muted">{t.search.none(term)}</p>
        )}
        {hits.map((h, i) => {
          const header = h.kind !== last ? t.search.kinds[h.kind] : null;
          last = h.kind;
          const Icon = KIND_ICON[h.kind];
          const tone = h.projectType ? kindStyle[asKind(h.projectType)] : null;
          return (
            <div key={`${h.kind}-${h.id}`}>
              {header && <p className="m-0 px-3 pt-3 pb-1 text-caption font-medium text-text-muted">{header}</p>}
              <button
                id={`sz-hit-${h.kind}-${h.id}`}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseMove={() => setActive(i)}
                onClick={() => go(h)}
                className="group w-full flex items-center gap-3 h-11 px-3 rounded-[10px] text-left cursor-pointer aria-selected:bg-selected aria-selected:text-on-selected"
              >
                <span className={`grid place-items-center size-7 shrink-0 rounded-[8px] ${tone ? `${tone.soft} ${tone.text}` : "bg-surface-muted text-text-muted"}`}>
                  <Icon size={15} strokeWidth={1.75} aria-hidden />
                </span>
                <span className="flex-1 min-w-0 truncate font-medium">{h.title}</span>
                {h.context && <span className="shrink-0 max-w-[45%] truncate text-caption opacity-70 num">{h.context}</span>}
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 h-10 px-4 border-t border-border text-caption text-text-muted">
        <span>{t.search.keys}</span>
      </div>
    </dialog>
  );
}
