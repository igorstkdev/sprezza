import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Bell } from "lucide-react";
import { notificationPath, useMarkAllRead, useMarkRead, useNotifications, useUnreadCount, type NotificationDto } from "../lib/notifications";
import { fmtDateTime } from "../lib/format";
import { NOTIFICATION_KIND_LABELS } from "@sprezza/shared";
import { t } from "../i18n/pt-BR";

/** Sino do cabeçalho: contagem de não lidas e painel com as 8 mais recentes. Só exibe e navega. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const count = useUnreadCount().data ?? 0;
  const list = useNotifications(false);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const items = (list.data ?? []).slice(0, 8);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function openItem(n: NotificationDto) {
    if (!n.readAt) markRead.mutate(n.id);
    setOpen(false);
    const path = notificationPath(n);
    if (path) navigate(path);
  }

  return (
    <div ref={wrap} className="relative">
      <button
        ref={btn}
        type="button"
        aria-label={t.notif.bell(count)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex items-center justify-center size-9 rounded-md border border-transparent bg-transparent text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:bg-surface-muted hover:text-text"
      >
        <Bell size={18} strokeWidth={1.5} aria-hidden />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 min-w-4.5 h-4.5 px-1 rounded-pill bg-accent text-on-accent text-caption font-medium num inline-flex items-center justify-center"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t.notif.popoverTitle}
          className="absolute right-0 top-11 z-40 w-[380px] bg-surface text-text border border-border rounded-lg shadow-float flex flex-col"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <span className="font-semibold">{t.notif.popoverTitle}</span>
            <button
              type="button"
              disabled={count === 0 || markAll.isPending}
              onClick={() => markAll.mutate()}
              className="text-label text-accent bg-transparent border-0 p-0 cursor-pointer hover:underline disabled:opacity-45 disabled:cursor-not-allowed disabled:no-underline"
            >
              {t.notif.markAll}
            </button>
          </div>
          {items.length === 0 ? (
            <p className="m-0 px-4 py-6 text-center text-text-muted">{t.notif.empty}</p>
          ) : (
            <ul className="m-0 p-0 list-none max-h-[420px] overflow-y-auto">
              {items.map((n) => (
                <li key={n.id} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => openItem(n)}
                    className="w-full text-left flex gap-3 items-start px-4 py-3 bg-transparent border-0 cursor-pointer text-text transition-colors duration-150 ease-out hover:bg-surface-muted"
                  >
                    <span
                      className={`size-2 rounded-full mt-1.5 shrink-0 ${n.readAt ? "bg-transparent" : "bg-accent"}`}
                      role="img"
                      aria-label={n.readAt ? t.notif.read : t.notif.unread}
                    />
                    <span className="flex flex-col gap-0.5 min-w-0">
                      <span className={n.readAt ? "" : "font-semibold"}>{n.title}</span>
                      <span className="text-caption text-text-muted">
                        {NOTIFICATION_KIND_LABELS[n.kind]}
                        {n.projectCode && <> · <span className="num">{n.projectCode}</span></>} · <span className="num">{fmtDateTime(n.createdAt)}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="px-4 py-3 border-t border-border">
            <Link to="/notificacoes" onClick={() => setOpen(false)} className="text-label text-accent hover:underline">
              {t.notif.seeAll}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
