import { useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { PROJECT_ROLES, type RuleErrorBody } from "@sprezza/shared";
import { api, ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { asRuleError, fmtBRL, fmtDate, fmtNum } from "../lib/format";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { WarningPanel } from "../components/WarningPanel";
import { StatusPill } from "../components/StatusPill";
import { TaskGrid } from "../components/TaskGrid";
import { GanttChart } from "../components/GanttChart";
import { ImportDialog } from "../components/ImportDialog";
import { useSimpleStatuses, useTasks } from "../lib/tasks";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";
import type { Project } from "./ProjectsPage";

interface Member {
  id: string;
  projectId: string;
  personId: string;
  personName: string;
  role: string;
  allocationPct: string | null;
  startDate: string | null;
  endDate: string | null;
}
interface Warning {
  code: string;
  message: string;
}
export interface TimeEntry {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  personId: string;
  personName: string;
  workDate: string;
  hours: string;
  description: string | null;
  taskId?: string | null;
  taskName?: string | null;
  hourlyRateApplied?: string | null;
  cost?: string | null;
}

export function ProjectDetailPage() {
  const { id = "" } = useParams();
  const project = useQuery({ queryKey: ["projects", id], queryFn: () => api<Project>("GET", `/api/projects/${id}`) });

  const p = project.data;
  return (
    <>
      <Link to="/projetos" className="text-label text-text-muted hover:text-text w-fit">
        {t.projects2.back}
      </Link>
      <PageHeader
        title={p ? p.name : t.common.loading}
        subtitle={p ? `${p.code} · ${t.projects.types[p.type] ?? p.type}` : undefined}
        actions={p ? <StatusPill tone={p.status === "active" ? "accent" : "neutral"}>{t.projects.statuses[p.status]}</StatusPill> : undefined}
      />
      {project.error && <BlockedPanel error={asRuleError(project.error)} />}
      {p &&
        (p.type === "simple" ? (
          <SimpleProject projectId={id} />
        ) : (
          <>
            <MembersPanel projectId={id} />
            <ProjectHours projectId={id} />
          </>
        ))}
    </>
  );
}

type Tab = "grid" | "gantt" | "members" | "hours";
const TABS: Tab[] = ["grid", "gantt", "members", "hours"];

/** Projeto Simples: Grade · Gantt · Membros · Horas. Só exibe e chama a API. */
function SimpleProject({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<Tab>("grid");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const tasks = useTasks(projectId);
  const statuses = useSimpleStatuses();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const labels: Record<Tab, string> = { grid: t.simpleTabs.grid, gantt: t.simpleTabs.gantt, members: t.simpleTabs.members, hours: t.simpleTabs.hours };

  return (
    <>
      <div role="tablist" aria-label={t.simpleTabs.label} className="flex gap-1 border-b border-border">
        {TABS.map((k, i) => (
          <button
            key={k}
            id={`tab-${k}`}
            type="button"
            role="tab"
            aria-selected={tab === k}
            aria-controls={`panel-${k}`}
            tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!d) return;
              const next = TABS[(i + d + TABS.length) % TABS.length]!;
              setTab(next);
              document.getElementById(`tab-${next}`)?.focus();
            }}
            className="h-10 px-4 -mb-px bg-transparent border-0 border-b-2 border-transparent text-body text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:text-text aria-selected:text-accent aria-selected:border-accent aria-selected:font-medium"
          >
            {labels[k]}
          </button>
        ))}
      </div>
      <WarningPanel messages={warnings} />
      {error && <BlockedPanel error={error} />}
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="flex flex-col gap-6">
        {(tab === "grid" || tab === "gantt") && tasks.error && <BlockedPanel error={asRuleError(tasks.error)} />}
        {tab === "grid" && tasks.data && statuses.data && (
          <TaskGrid
            projectId={projectId}
            tasks={tasks.data}
            statuses={statuses.data}
            persons={persons.data ?? []}
            onError={setError}
            onWarning={setWarnings}
            onImport={() => setImporting(true)}
          />
        )}
        {tab === "gantt" && tasks.data && <GanttChart tasks={tasks.data} />}
        {tab === "members" && <MembersPanel projectId={projectId} />}
        {tab === "hours" && <ProjectHours projectId={projectId} />}
      </div>
      {importing && (
        <ImportDialog
          projectId={projectId}
          onClose={() => setImporting(false)}
          onImported={(adjusted) => {
            setError(null);
            setWarnings(adjusted > 0 ? [t.simple.adjustedCount(adjusted)] : []);
          }}
        />
      )}
    </>
  );
}

function MembersPanel({ projectId: id }: { projectId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [editing, setEditing] = useState<Member | "new" | null>(null);

  const members = useQuery({ queryKey: ["members", id], queryFn: () => api<Member[]>("GET", `/api/projects/${id}/members`) });

  const remove = useMutation({
    mutationFn: (m: Member) => api<{ warnings: Warning[] }>("DELETE", `/api/projects/${id}/members/${m.id}`),
    onSuccess: (r) => {
      setError(null);
      setWarnings(r.warnings?.map((w) => w.message) ?? []);
      toast(t.common.archived);
      void qc.invalidateQueries({ queryKey: ["members", id] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
    },
    onError: (e) => setError(asRuleError(e)),
  });

  const canManage = can("manageAllocations");
  const columns = useMemo<ColumnDef<Member, unknown>[]>(
    () => [
      { header: t.projects2.person, accessorKey: "personName" },
      { header: t.projects2.role, accessorKey: "role", cell: (c) => t.projectRoles[String(c.getValue())] ?? String(c.getValue()) },
      {
        header: () => <span className="block text-right">{t.projects2.allocation}</span>,
        accessorKey: "allocationPct",
        cell: (c) => <span className="num block text-right">{c.getValue() == null ? "—" : `${fmtNum(String(c.getValue()), 0)}%`}</span>,
      },
      {
        header: t.projects2.start,
        accessorKey: "startDate",
        cell: (c) => <span className="num">{c.getValue() ? fmtDate(String(c.getValue())) : "—"}</span>,
      },
      {
        header: t.projects2.end,
        accessorKey: "endDate",
        cell: (c) => <span className="num">{c.getValue() ? fmtDate(String(c.getValue())) : "—"}</span>,
      },
      ...(canManage
        ? [
            {
              header: () => <span className="sr-only">{t.common.actions}</span>,
              id: "actions",
              cell: (c) => (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)}>
                    {t.common.edit}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => remove.mutate(c.row.original)}>
                    {t.common.archive}
                  </Button>
                </div>
              ),
            } satisfies ColumnDef<Member, unknown>,
          ]
        : []),
    ],
    [canManage, remove],
  );

  return (
    <>
      <div className="flex items-end justify-between">
        <h2 className="m-0 text-subtitle">{t.projects2.members}</h2>
        {canManage && (
          <Button variant="primary" onClick={() => setEditing("new")}>
            {t.projects2.allocate}
          </Button>
        )}
      </div>
      <WarningPanel messages={warnings} />
      {error && <BlockedPanel error={error} />}
      {members.error && <BlockedPanel error={asRuleError(members.error)} />}
      {members.data && <DataGrid data={members.data} columns={columns} empty={t.projects2.noMembers} />}

      {editing && (
        <MemberDialog
          projectId={id}
          member={editing === "new" ? null : editing}
          taken={new Set((members.data ?? []).map((m) => m.personId))}
          onDone={(w) => setWarnings(w)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function MemberDialog({
  projectId,
  member,
  taken,
  onDone,
  onClose,
}: {
  projectId: string;
  member: Member | null;
  taken: Set<string>;
  onDone: (warnings: string[]) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), enabled: !member });
  const [personId, setPersonId] = useState("");
  const [role, setRole] = useState<string>("team_member");
  const [pct, setPct] = useState(member?.allocationPct ? String(Number(member.allocationPct)) : "");
  const [start, setStart] = useState(member?.startDate ?? "");
  const [end, setEnd] = useState(member?.endDate ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    // Na edição, campo vazio limpa o valor (null); na criação, é omitido.
    const empty = member ? null : undefined;
    const common = {
      allocationPct: pct !== "" ? Number(pct) : empty,
      startDate: start || empty,
      endDate: end || empty,
    };
    try {
      const r = member
        ? await api<{ warnings: Warning[] }>("PATCH", `/api/projects/${projectId}/members/${member.id}`, common)
        : await api<{ warnings: Warning[] }>("POST", `/api/projects/${projectId}/members`, { personId, role, ...common });
      onDone(r.warnings?.map((w) => w.message) ?? []);
      toast(t.common.saved);
      void qc.invalidateQueries({ queryKey: ["members", projectId] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={member ? t.projects2.editAllocation : t.projects2.allocate} description={member?.personName}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {!member && (
          <>
            <SelectField
              label={t.projects2.person}
              value={personId}
              onChange={(e) => setPersonId(e.target.value)}
              required
              options={[{ value: "", label: t.projects2.choosePerson }, ...(persons.data ?? []).filter((p) => !taken.has(p.id)).map((p) => ({ value: p.id, label: p.name }))]}
            />
            <SelectField label={t.projects2.role} value={role} onChange={(e) => setRole(e.target.value)} options={PROJECT_ROLES.map((r) => ({ value: r, label: t.projectRoles[r] ?? r }))} />
          </>
        )}
        <TextField label={t.projects2.allocation} type="number" min="0" step="1" value={pct} onChange={(e) => setPct(e.target.value)} />
        <TextField label={t.projects2.start} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        <TextField label={t.projects2.end} type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.common.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Horas do projeto: some se o servidor responder 403 (só PMO ou Gerente/Responsável). */
function ProjectHours({ projectId }: { projectId: string }) {
  const q = useQuery({
    queryKey: ["time-entries", "project", projectId],
    queryFn: () => api<TimeEntry[]>("GET", `/api/time-entries?projectId=${projectId}`),
    retry: false,
  });
  const withCost = (q.data ?? []).some((e) => e.cost != null);
  const columns = useMemo<ColumnDef<TimeEntry, unknown>[]>(
    () => [
      { header: t.hours.date, accessorKey: "workDate", cell: (c) => <span className="num">{fmtDate(String(c.getValue()))}</span> },
      { header: t.hours.person, accessorKey: "personName" },
      { header: t.hours.task, accessorKey: "taskName", cell: (c) => String(c.getValue() ?? "") },
      { header: t.hours.description, accessorKey: "description", cell: (c) => <span className="text-text-muted">{String(c.getValue() ?? "")}</span> },
      { header: () => <span className="block text-right">{t.hours.hours}</span>, accessorKey: "hours", cell: (c) => <span className="num block text-right">{fmtNum(String(c.getValue()))}</span> },
      ...(withCost
        ? [
            {
              header: () => <span className="block text-right">{t.hours.rate}</span>,
              accessorKey: "hourlyRateApplied",
              cell: (c) => <span className="num block text-right">{c.getValue() == null ? "—" : fmtBRL(String(c.getValue()))}</span>,
            } satisfies ColumnDef<TimeEntry, unknown>,
            {
              header: () => <span className="block text-right">{t.hours.cost}</span>,
              accessorKey: "cost",
              cell: (c) => <span className="num block text-right">{c.getValue() == null ? "—" : fmtBRL(String(c.getValue()))}</span>,
            } satisfies ColumnDef<TimeEntry, unknown>,
          ]
        : []),
    ],
    [withCost],
  );

  if (q.error instanceof ApiError && q.error.status === 403) return null;
  const totalHours = (q.data ?? []).reduce((s, e) => s + Number(e.hours), 0);
  const totalCost = (q.data ?? []).reduce((s, e) => s + Number(e.cost ?? 0), 0);
  return (
    <>
      <div className="flex items-end justify-between">
        <h2 className="m-0 text-subtitle">{t.projects2.hours}</h2>
        {q.data && q.data.length > 0 && (
          <span className="text-label text-text-muted">
            {t.projects2.totalHours}: <span className="num text-text">{fmtNum(totalHours)}</span>
            {withCost && (
              <>
                {" · "}
                {t.projects2.totalCost}: <span className="num text-text">{fmtBRL(totalCost)}</span>
              </>
            )}
          </span>
        )}
      </div>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.projects2.noHours} />}
    </>
  );
}
