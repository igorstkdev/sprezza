import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import type { DashboardFilter } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { useDashboard, usePrograms, usePortfolios, type CapacityCell, type CostRow, type Dashboard, type ScheduleRow, type ThreatRow } from "../lib/portfolio";
import { asRuleError, fmtBRL, fmtDate } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { DataGrid } from "../components/DataGrid";
import { KpiCard } from "../components/KpiCard";
import { SelectField } from "../components/TextField";
import { StatusPill } from "../components/StatusPill";
import { t } from "../i18n/pt-BR";

const d = t.dashboard;
const TYPES = ["scrum", "traditional", "hybrid", "simple"] as const;
const HEALTHS = ["green", "amber", "red", "n_a"] as const;

const section = "flex flex-col gap-3";
const sectionTitle = "m-0 text-subtitle";

function ProjectLink({ id, code, name }: { id: string; code: string; name: string }) {
  return (
    <Link to={`/projetos/${id}`} className="text-accent hover:underline">
      {code} · {name}
    </Link>
  );
}

export function DashboardPage() {
  const [filter, setFilter] = useState<DashboardFilter>({});
  const dash = useDashboard(filter);
  const base = useDashboard({});
  const portfolios = usePortfolios();
  const programs = usePrograms();

  const set = (k: keyof DashboardFilter, v: string) =>
    setFilter((f) => {
      const next = { ...f, [k]: v || undefined } as DashboardFilter;
      if (k === "portfolioId") delete next.programId;
      return next;
    });

  const departments = useMemo(
    () => [...new Set((base.data?.projects ?? []).map((p) => p.department).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [base.data],
  );
  const managers = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of base.data?.projects ?? []) if (p.managerId && p.managerName) m.set(p.managerId, p.managerName);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  }, [base.data]);
  const programOptions = (programs.data ?? []).filter((p) => !filter.portfolioId || p.portfolioId === filter.portfolioId);
  const hasFilter = Object.values(filter).some(Boolean);

  const opts = (items: { value: string; label: string }[]) => [{ value: "", label: d.all }, ...items];

  return (
    <>
      <PageHeader title={d.title} subtitle={d.subtitle} />
      <div role="group" aria-label={d.filtersLabel} className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-wrap items-end gap-4">
        <SelectField
          label={d.fPortfolio}
          value={filter.portfolioId ?? ""}
          onChange={(e) => set("portfolioId", e.target.value)}
          options={opts((portfolios.data ?? []).map((p) => ({ value: p.id, label: p.name })))}
        />
        <SelectField
          label={d.fProgram}
          value={filter.programId ?? ""}
          onChange={(e) => set("programId", e.target.value)}
          options={opts(programOptions.map((p) => ({ value: p.id, label: p.name })))}
        />
        <SelectField
          label={d.fDepartment}
          value={filter.department ?? ""}
          onChange={(e) => set("department", e.target.value)}
          options={opts(departments.map((x) => ({ value: x, label: x })))}
        />
        <SelectField
          label={d.fType}
          value={filter.type ?? ""}
          onChange={(e) => set("type", e.target.value)}
          options={opts(TYPES.map((k) => ({ value: k, label: d.types[k]! })))}
        />
        <SelectField
          label={d.fManager}
          value={filter.managerId ?? ""}
          onChange={(e) => set("managerId", e.target.value)}
          options={opts(managers.map(([id, name]) => ({ value: id, label: name })))}
        />
        <SelectField
          label={d.fHealth}
          value={filter.health ?? ""}
          onChange={(e) => set("health", e.target.value)}
          options={opts(HEALTHS.map((k) => ({ value: k, label: d.health[k]! })))}
        />
        <Button variant="ghost" onClick={() => setFilter({})} disabled={!hasFilter}>
          {d.clear}
        </Button>
      </div>

      {dash.error && <BlockedPanel error={asRuleError(dash.error)} />}
      {dash.isLoading && <p className="m-0 text-text-muted">{d.loading}</p>}
      {dash.data && (
        <>
          <ScheduleSection rows={dash.data.schedule} adherence={new Map(dash.data.projects.map((p) => [p.id, p.adherence]))} />
          <CostSection cost={dash.data.cost} />
          <ThreatsSection rows={dash.data.threats} />
          <CapacitySection capacity={dash.data.capacity} />
          <RankingSection ranking={dash.data.ranking} />
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Quando termina?

function DeviationPill({ days }: { days: number | null }) {
  if (days === null) return <span className="text-text-muted">{d.noForecast}</span>;
  if (days <= 0) return <StatusPill tone="good">{d.onTime}</StatusPill>;
  return <StatusPill tone={days <= 5 ? "warn" : "critical"}>{d.late(days)}</StatusPill>;
}

function ScheduleSection({ rows, adherence }: { rows: ScheduleRow[]; adherence: Map<string, number | null> }) {
  const columns: ColumnDef<ScheduleRow, unknown>[] = [
    { header: d.colProject, cell: ({ row: { original: r } }) => <ProjectLink id={r.projectId} code={r.code} name={r.name} /> },
    { header: d.colType, cell: ({ row }) => d.types[row.original.type] ?? row.original.type },
    { header: d.colBasis, cell: ({ row }) => d.basis[row.original.basis] ?? row.original.basis },
    { header: d.colForecast, cell: ({ row }) => <span className="num">{row.original.forecastFinish ? fmtDate(row.original.forecastFinish) : "—"}</span> },
    { header: d.colReference, cell: ({ row }) => <span className="num">{row.original.referenceFinish ? fmtDate(row.original.referenceFinish) : "—"}</span> },
    { header: d.colDeviation, cell: ({ row }) => <DeviationPill days={row.original.deviationDays} /> },
    {
      header: d.colAdherence,
      cell: ({ row }) => {
        const v = adherence.get(row.original.projectId);
        return <span className="num">{v === null || v === undefined ? "—" : `${Math.round(v)}%`}</span>;
      },
    },
  ];
  return (
    <section className={section} aria-label={d.scheduleTitle}>
      <h2 className={sectionTitle}>{d.scheduleTitle}</h2>
      <DataGrid data={rows} columns={columns} empty={d.scheduleEmpty} />
    </section>
  );
}

// ---------------------------------------------------------------- Quanto vai custar?

const money = (v: number | null) => (v === null ? "—" : fmtBRL(v));
const range = (min: number | null, max: number | null) => (min === null || max === null ? "—" : `${fmtBRL(min)} – ${fmtBRL(max)}`);

function CostSection({ cost }: { cost: Dashboard["cost"] }) {
  const tot = cost.totals;
  const columns: ColumnDef<CostRow, unknown>[] = [
    { header: d.colProject, cell: ({ row: { original: r } }) => <ProjectLink id={r.projectId} code={r.code} name={r.name} /> },
    { header: d.colType, cell: ({ row }) => d.types[row.original.type] ?? row.original.type },
    { header: d.colBac, cell: ({ row }) => <span className="num">{row.original.kind === "evm" ? money(row.original.bac) : "—"}</span> },
    {
      header: d.colEac,
      cell: ({ row }) => (row.original.kind === "evm" ? <span className="num">{money(row.original.eac)}</span> : <span className="text-text-muted">{d.noEac}</span>),
    },
    { header: d.colRange, cell: ({ row }) => <span className="num">{row.original.kind === "evm" ? range(row.original.eacMin, row.original.eacMax) : "—"}</span> },
    {
      header: d.colActual,
      cell: ({ row: { original: r } }) =>
        r.kind === "evm" ? (
          <span className="num">{money(r.actualCost)}</span>
        ) : (
          <span className="num">{r.budget === null ? `${money(r.actualCost)} · ${d.noBudget}` : d.actualVsBudget(money(r.actualCost), fmtBRL(r.budget))}</span>
        ),
    },
  ];
  return (
    <section className={section} aria-label={d.costTitle}>
      <h2 className={sectionTitle}>{d.costTitle}</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        <KpiCard label={d.kpiBac} value={fmtBRL(tot.bac)} />
        <KpiCard label={d.kpiEac} value={money(tot.eac)} />
        <KpiCard label={d.kpiRange} value={<span className="text-subtitle">{range(tot.eacMin, tot.eacMax)}</span>} />
        <KpiCard label={d.kpiEvm} value={tot.projects} note={d.kpiEvmNote(tot.projects)} />
      </div>
      <DataGrid data={cost.projects} columns={columns} empty={d.costEmpty} />
    </section>
  );
}

// ---------------------------------------------------------------- O que ameaça?

function ThreatsSection({ rows }: { rows: ThreatRow[] }) {
  const columns: ColumnDef<ThreatRow, unknown>[] = [
    { header: d.colKind, cell: ({ row }) => (row.original.kind === "risk" ? d.kindRisk : d.kindIssue) },
    { header: d.colProject, cell: ({ row: { original: r } }) => <Link to={`/projetos/${r.projectId}`} className="text-accent hover:underline">{r.projectCode}</Link> },
    { header: d.colCode, cell: ({ row }) => <span className="num">{row.original.code}</span> },
    { header: d.colTitle, accessorKey: "title" },
    {
      header: d.colScore,
      cell: ({ row: { original: r } }) =>
        r.kind === "risk" ? <span className="num">{r.score ?? "—"}</span> : r.priority ? (d.priorities[r.priority] ?? r.priority) : "—",
    },
    { header: d.colOwner, cell: ({ row }) => row.original.ownerName ?? "—" },
    {
      header: d.colDue,
      cell: ({ row: { original: r } }) =>
        r.dueDate ? (
          <span className="inline-flex items-center gap-2">
            <span className="num">{fmtDate(r.dueDate)}</span>
            {r.overdue && <StatusPill tone="critical">{d.overdue}</StatusPill>}
          </span>
        ) : (
          "—"
        ),
    },
  ];
  return (
    <section className={section} aria-label={d.threatsTitle}>
      <h2 className={sectionTitle}>{d.threatsTitle}</h2>
      <DataGrid data={rows} columns={columns} empty={d.threatsEmpty} />
    </section>
  );
}

// ---------------------------------------------------------------- Quem está sobrecarregado?

const shortDate = (iso: string) => {
  const [, m, day] = iso.slice(0, 10).split("-");
  return `${day}/${m}`;
};

function CapacityCellView({ cell }: { cell: CapacityCell }) {
  const over = cell.overloaded;
  const base = "px-2 py-1.5 text-center border-b border-border whitespace-nowrap ";
  if (cell.absent) {
    return (
      <td className={`${base} ${over ? "bg-critical-soft text-critical font-medium" : "text-text-muted"}`} title={d.legendAbsent}>
        {d.absent}
      </td>
    );
  }
  if (cell.pct === null) {
    return (
      <td className={`${base} text-text-muted`} title={d.legendNone}>
        {d.noCapacity}
      </td>
    );
  }
  return <td className={`${base} num ${over ? "bg-critical-soft text-critical font-medium" : ""}`}>{Math.round(cell.pct)}%</td>;
}

function CapacitySection({ capacity }: { capacity: Dashboard["capacity"] }) {
  return (
    <section className={section} aria-label={d.capacityTitle}>
      <h2 className={sectionTitle}>{d.capacityTitle}</h2>
      <ul className="m-0 p-0 list-none flex flex-wrap gap-x-5 gap-y-1 text-caption text-text-muted">
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-critical-soft border border-critical" aria-hidden />
          {d.legendOver}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-surface border border-border-strong" aria-hidden />
          {d.legendNormal}
        </li>
        <li>
          <span className="font-medium">{d.absent}</span>: {d.legendAbsent}
        </li>
        <li>
          <span className="font-medium">—</span>: {d.legendNone}
        </li>
      </ul>
      {capacity.people.length === 0 ? (
        <div className="bg-surface border border-border rounded-lg px-3 py-6 text-center text-text-muted">{d.capacityEmpty}</div>
      ) : (
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-label" aria-label={d.capacityLabel}>
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 z-10 text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border">
                  {d.colPerson}
                </th>
                {capacity.weeks.map((w) => (
                  <th
                    key={w}
                    scope="col"
                    title={d.weekStart(fmtDate(w))}
                    className="text-center text-caption font-medium text-text-muted bg-surface-muted px-2 py-2 border-b border-border num whitespace-nowrap"
                  >
                    {shortDate(w)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {capacity.people.map((p) => (
                <tr key={p.personId}>
                  <th scope="row" className="sticky left-0 z-10 text-left font-normal bg-surface px-3 py-1.5 border-b border-border whitespace-nowrap">
                    {p.name}
                    {p.department && <span className="text-caption text-text-muted"> · {p.department}</span>}
                  </th>
                  {p.weeks.map((c) => (
                    <CapacityCellView key={c.weekStart} cell={c} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Aderência por gerente

function RankingSection({ ranking }: { ranking: Dashboard["ranking"] }) {
  const columns: ColumnDef<Dashboard["ranking"][number], unknown>[] = [
    { header: d.colManager, accessorKey: "managerName" },
    { header: d.colProjects, cell: ({ row }) => <span className="num">{row.original.projects}</span> },
    { header: d.colAverage, cell: ({ row }) => <span className="num">{Math.round(row.original.average)}%</span> },
  ];
  return (
    <section className={section} aria-label={d.rankingTitle}>
      <h2 className={sectionTitle}>{d.rankingTitle}</h2>
      <DataGrid data={ranking} columns={columns} empty={d.rankingEmpty} />
    </section>
  );
}
