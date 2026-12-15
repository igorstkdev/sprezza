// Painel de projeto (pedido do Igor, 14/12/2026): o cartão que representa um projeto nas
// telas Início e Projetos. Só exibe o que o servidor devolve; a linha do tempo mostra
// onde "hoje" cai entre início e término (datas, não indicador).
import { Link } from "react-router";
import { CalendarRange, UserRound } from "lucide-react";
import { fmtDate, todayIso } from "../lib/format";
import { t } from "../i18n/pt-BR";
import { asKind, kindStyle, TypeChip } from "./brand";
import { CompanyChip } from "./CompanyChips";
import { HealthPill, type Project } from "../pages/ProjectsPage";

const u = t.ui.projects;

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000;
}

/** Fração do intervalo [início, término] já percorrida hoje, de 0 a 1; null sem as duas datas. */
export function elapsedShare(start: string | null | undefined, end: string | null | undefined, today = todayIso()): number | null {
  if (!start || !end) return null;
  const a = dayNumber(start);
  const b = dayNumber(end);
  if (b <= a) return dayNumber(today) >= b ? 1 : 0;
  return Math.min(1, Math.max(0, (dayNumber(today) - a) / (b - a)));
}

/** A barra em pílula da logo, usada como linha do tempo do projeto. */
export function TimelineBar({ type, start, end, muted }: { type: string; start?: string | null; end?: string | null; muted?: boolean }) {
  const share = elapsedShare(start, end);
  const s = kindStyle[asKind(type)];
  if (share === null) {
    return (
      <div className="flex items-center gap-2 text-caption text-text-muted">
        <CalendarRange size={14} aria-hidden />
        {start ? u.starts(fmtDate(start)) : u.noDates}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative h-2.5 rounded-pill bg-surface-muted" aria-hidden>
        <div
          className={`absolute inset-y-0 left-0 rounded-pill ${muted ? "bg-text-muted/40" : s.fill}`}
          style={{ width: `max(10px, ${share * 100}%)` }}
        />
        {!muted && share > 0 && share < 1 && (
          <span
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-text"
            style={{ left: `${share * 100}%` }}
          />
        )}
      </div>
      <div className="flex justify-between text-caption text-text-muted num">
        <span>{fmtDate(start)}</span>
        <span>{fmtDate(end)}</span>
      </div>
    </div>
  );
}

export function ProjectPanel({ project: p }: { project: Project }) {
  const kind = asKind(p.type);
  const active = p.status === "active";
  return (
    <Link
      to={`/projetos/${p.id}`}
      className={`group relative flex flex-col gap-4 h-full bg-surface border border-border rounded-lg p-5 text-text no-underline transition-[border-color,box-shadow,transform] duration-200 ease-standard hover:shadow-lift hover:-translate-y-0.5 ${kindStyle[kind].border} focus-visible:outline-2 focus-visible:outline-accent`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 min-w-0">
          <TypeChip type={kind} />
          {p.company && <CompanyChip company={p.company} lead />}
          {(p.participants?.length ?? 0) > 0 && <span className="text-caption text-text-muted" title={p.participants!.map((c) => c.name).join(", ")}>+{p.participants!.length}</span>}
        </span>
        <span className="text-caption text-text-muted num">{p.code}</span>
      </div>
      <div className="flex flex-col gap-1 min-w-0">
        <h3 className="m-0 text-[17px] leading-[22px] font-semibold tracking-[-0.01em] line-clamp-2">{p.name}</h3>
        <span className="flex items-center gap-1.5 text-caption text-text-muted min-w-0">
          <UserRound size={13} aria-hidden className="shrink-0" />
          <span className="truncate">{p.managerName ? `${u.manager}: ${p.managerName}` : u.noManager}</span>
        </span>
      </div>
      <TimelineBar type={kind} start={p.startDate} end={p.endDate} muted={!active} />
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {active ? <HealthPill level={p.health?.overall} /> : null}
        {!active && <span className="text-caption font-medium text-text-muted">{t.projects.statuses[p.status]}</span>}
        {p.programName && <span className="text-caption text-text-muted truncate">{p.programName}</span>}
      </div>
    </Link>
  );
}

const levelOf = (p: Project) => {
  const l = p.health?.overall ?? "n_a";
  return l === "green" || l === "amber" || l === "red" ? l : "n_a";
};

/** Faixa única com a distribuição da saúde (verde, âmbar, vermelho, sem dados) dos projetos ativos. */
export function HealthStrip({ projects }: { projects: Project[] }) {
  const active = projects.filter((p) => p.status === "active");
  const groups = [
    { key: "green", fill: "bg-good" },
    { key: "amber", fill: "bg-warn" },
    { key: "red", fill: "bg-critical" },
    { key: "n_a", fill: "bg-border-strong" },
  ].map((g) => ({
    ...g,
    count: active.filter((p) => levelOf(p) === g.key).length,
  }));
  if (active.length === 0) return <p className="m-0 text-text-muted">{t.ui.home.healthEmpty}</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-4 gap-1" role="img" aria-label={groups.map((g) => `${t.projects3.healthLevels[g.key]}: ${g.count}`).join(", ")}>
        {groups
          .filter((g) => g.count > 0)
          .map((g) => (
            <div key={g.key} className={`h-full rounded-pill ${g.fill}`} style={{ flexGrow: g.count }} />
          ))}
      </div>
      <ul className="m-0 p-0 list-none flex flex-wrap gap-x-6 gap-y-2">
        {groups.map((g) => (
          <li key={g.key} className="flex items-baseline gap-2">
            <span className={`size-2.5 rounded-full self-center ${g.fill}`} aria-hidden />
            <span className="text-[22px] leading-7 font-semibold num">{g.count}</span>
            <span className="text-label text-text-muted">{t.projects3.healthLevels[g.key]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
