import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { NOTIFICATION_KIND_LABELS } from "@sprezza/shared";
import type { RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import {
  notificationPath,
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  type NotificationDto,
  type ReportLevel,
  type StatusReportPayload,
} from "../lib/notifications";
import { asRuleError, fmtDate, fmtDateTime, fmtNum } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

const levelTone = { green: "good", amber: "warn", red: "critical", n_a: "neutral" } as const;
const DIMS = ["schedule", "cost", "sprint", "risks", "issues"] as const;

function LevelPill({ level }: { level: ReportLevel }) {
  return <StatusPill tone={levelTone[level] ?? "neutral"}>{t.health.levels[level] ?? level}</StatusPill>;
}

const num = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "—" : fmtNum(v, d));

function StatusReport({ p }: { p: StatusReportPayload }) {
  return (
    <div className="flex flex-col gap-4 bg-surface-muted rounded-md px-4 py-4">
      <div className="text-caption text-text-muted num">{t.notif.reportWeek(fmtDate(p.week))}</div>
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-label font-semibold">{t.notif.reportHealth}</h3>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <span className="flex items-center gap-2 text-label">
            {t.notif.reportOverall} <LevelPill level={p.health.overall} />
          </span>
          {DIMS.map((d) => (
            <span key={d} className="flex items-center gap-2 text-label">
              {t.health.dims[d]} <LevelPill level={p.health[d]} />
            </span>
          ))}
          {p.declared && (
            <span className="flex items-center gap-2 text-label">
              {t.notif.reportDeclared} <LevelPill level={p.declared.level} />
            </span>
          )}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-label font-semibold">{t.notif.reportProgress}</h3>
        <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2">
          {(
            [
              ["SPI", num(p.progress.spi)],
              ["CPI", num(p.progress.cpi)],
              [t.notif.reportPercent, p.progress.percentEarned === null ? "—" : `${num(p.progress.percentEarned, 1)}%`],
              [t.notif.reportPlanned, p.progress.plannedFinish ? fmtDate(p.progress.plannedFinish) : "—"],
              [t.notif.reportForecast, p.progress.forecastFinish ? fmtDate(p.progress.forecastFinish) : "—"],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex flex-col">
              <dt className="text-caption text-text-muted">{k}</dt>
              <dd className="m-0 num">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-label font-semibold">{t.notif.reportMilestones}</h3>
        {p.milestones.length === 0 ? (
          <p className="m-0 text-text-muted">{t.notif.reportNoMilestones}</p>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-label">
            <thead>
              <tr>
                {[t.notif.reportMsCode, t.notif.reportMsName, t.notif.reportMsPlanned, t.notif.reportMsForecast, t.notif.reportMsStatus].map((h) => (
                  <th key={h} className="text-left text-caption font-medium text-text-muted px-2 py-1.5 border-b border-border">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.milestones.map((m) => (
                <tr key={m.code}>
                  <td className="px-2 py-1.5 border-b border-border num">{m.code}</td>
                  <td className="px-2 py-1.5 border-b border-border">{m.name}</td>
                  <td className="px-2 py-1.5 border-b border-border num">{m.plannedFinish ? fmtDate(m.plannedFinish) : "—"}</td>
                  <td className="px-2 py-1.5 border-b border-border num">{m.forecastFinish ? fmtDate(m.forecastFinish) : "—"}</td>
                  <td className="px-2 py-1.5 border-b border-border">{m.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="flex flex-wrap gap-x-10 gap-y-3">
        <dl className="m-0 flex flex-col gap-1">
          <dt className="text-label font-semibold">{t.notif.reportRisks}</dt>
          <dd className="m-0 text-label">
            {t.notif.reportOpen}: <span className="num">{p.risks.open}</span> · {t.notif.reportCritical}: <span className="num">{p.risks.critical}</span>
          </dd>
        </dl>
        <dl className="m-0 flex flex-col gap-1">
          <dt className="text-label font-semibold">{t.notif.reportIssues}</dt>
          <dd className="m-0 text-label">
            {t.notif.reportOpen}: <span className="num">{p.issues.open}</span> · {t.notif.reportCritical}: <span className="num">{p.issues.critical}</span> ·{" "}
            {t.notif.reportCriticalOverdue}: <span className="num">{p.issues.criticalOverdue}</span>
          </dd>
        </dl>
      </section>
    </div>
  );
}

function Row({ n, onError }: { n: NotificationDto; onError: (e: RuleErrorBody) => void }) {
  const [open, setOpen] = useState(false);
  const mark = useMarkRead();
  const navigate = useNavigate();
  const path = notificationPath(n);
  const isReport = n.kind === "status_report";
  const unread = !n.readAt;

  async function read() {
    try {
      await mark.mutateAsync(n.id);
    } catch (e) {
      onError(asRuleError(e));
    }
  }
  function go() {
    if (unread) mark.mutate(n.id);
    if (path) navigate(path);
  }

  return (
    <li className="bg-surface border border-border rounded-lg px-4 py-3 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <span
          className={`size-2 rounded-full mt-2 shrink-0 ${unread ? "bg-accent" : "bg-border-strong"}`}
          role="img"
          aria-label={unread ? t.notif.unread : t.notif.read}
        />
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={unread ? "accent" : "neutral"}>{NOTIFICATION_KIND_LABELS[n.kind]}</StatusPill>
            <span className="text-caption text-text-muted num">{fmtDateTime(n.createdAt)}</span>
          </div>
          {path && !isReport ? (
            <button type="button" onClick={go} className={`text-left bg-transparent border-0 p-0 cursor-pointer text-text hover:underline ${unread ? "font-semibold" : ""}`}>
              {n.title}
            </button>
          ) : (
            <span className={unread ? "font-semibold" : ""}>{n.title}</span>
          )}
          {n.projectId && (
            <Link to={`/projetos/${n.projectId}`} className="text-label text-accent hover:underline w-fit">
              <span className="num">{n.projectCode}</span> · {n.projectName}
            </Link>
          )}
        </div>
        <div className="flex gap-2 shrink-0">
          {isReport && (
            <Button size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? t.notif.collapse : t.notif.expand}
            </Button>
          )}
          {unread && (
            <Button size="sm" disabled={mark.isPending} onClick={() => void read()}>
              {t.notif.markRead}
            </Button>
          )}
        </div>
      </div>
      {isReport && open && <StatusReport p={n.payload as unknown as StatusReportPayload} />}
    </li>
  );
}

export function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState(true);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const list = useNotifications(unreadOnly);
  const markAll = useMarkAllRead();
  const toast = useToast();
  const items = list.data ?? [];

  async function all() {
    setError(null);
    try {
      await markAll.mutateAsync();
      toast(t.notif.allMarked);
    } catch (e) {
      setError(asRuleError(e));
    }
  }

  const filters = [
    { v: true, label: t.notif.filterUnread },
    { v: false, label: t.notif.filterAll },
  ];

  return (
    <>
      <PageHeader
        title={t.notif.title}
        subtitle={t.notif.subtitle}
        actions={
          <div className="flex items-center gap-3">
            <Link
              to="/notificacoes/preferencias"
              className="inline-flex items-center h-10 px-4 rounded-md border border-border-strong bg-surface text-text transition-colors duration-150 hover:bg-surface-muted"
            >
              {t.notif.prefsLink}
            </Link>
            <Button disabled={markAll.isPending} onClick={() => void all()}>
              {t.notif.markAll}
            </Button>
          </div>
        }
      />
      <div role="group" aria-label={t.notif.filterLabel} className="inline-flex p-[3px] gap-0.5 bg-surface-muted rounded-md w-fit">
        {filters.map((f) => (
          <button
            key={String(f.v)}
            type="button"
            aria-pressed={unreadOnly === f.v}
            onClick={() => setUnreadOnly(f.v)}
            className="h-[30px] px-3 rounded-[7px] text-label cursor-pointer transition-colors duration-150 ease-out text-text-muted aria-pressed:bg-surface aria-pressed:text-text"
          >
            {f.label}
          </button>
        ))}
      </div>
      {list.error && <BlockedPanel error={asRuleError(list.error)} />}
      {error && <BlockedPanel error={error} />}
      {items.length === 0 && !list.isLoading ? (
        <p className="m-0 text-text-muted">{unreadOnly ? t.notif.emptyUnread : t.notif.empty}</p>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {items.map((n) => (
            <Row key={n.id} n={n} onError={setError} />
          ))}
        </ul>
      )}
    </>
  );
}
