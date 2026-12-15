import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { asRuleError } from "../lib/format";
import { PageHeader } from "../layout/AppLayout";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { WarningPanel } from "../components/WarningPanel";
import { StatusPill } from "../components/StatusPill";
import { TaskGrid } from "../components/TaskGrid";
import { GanttChart } from "../components/GanttChart";
import { CanvasTab } from "../components/trad/CanvasTab";
import { GovernanceTab } from "../components/governance/GovernanceTab";
import { ImportDialog } from "../components/ImportDialog";
import { MembersPanel, ProjectHours } from "../components/ProjectPanels";
import { AutomationsTab } from "../components/AutomationsTab";
import { HealthHeader } from "../components/HealthHeader";
import { PromoteDialog } from "../components/PromoteDialog";
import { Dialog } from "../components/Dialog";
import { SelectField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { usePrograms, useSetProjectProgram } from "../lib/portfolio";
import { useSimpleStatuses, useTasks } from "../lib/tasks";
import { t } from "../i18n/pt-BR";
import { Kanban, Plus } from "lucide-react";
import { BackButton } from "../components/BackButton";
import { ProjectCompanies } from "../components/CompanyChips";
import { TypeChip } from "../components/brand";
import { useOpsBoards } from "../lib/ops";
import type { Person } from "./PersonsPage";
import type { Project } from "./ProjectsPage";
import { TraditionalProject } from "./TraditionalProject";
import { ScrumProject } from "./ScrumProject";

export type { TimeEntry } from "../components/ProjectPanels";

export function ProjectDetailPage() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const [promoting, setPromoting] = useState(false);
  const project = useQuery({ queryKey: ["projects", id], queryFn: () => api<Project>("GET", `/api/projects/${id}`) });

  const p = project.data;
  return (
    <>
      <BackButton fallback="/projetos" label={t.projects2.back} />
      <PageHeader
        title={p ? p.name : t.common.loading}
        before={
          p ? (
            <div className="flex items-center gap-2">
              <TypeChip type={p.type} />
              <span className="text-label text-text-muted num">{p.code}</span>
            </div>
          ) : undefined
        }
        subtitle={p?.managerName ? `${t.ui.projects.manager}: ${p.managerName}` : undefined}
        actions={
          p ? (
            <div className="flex items-center gap-3">
              {p.type === "simple" && can("createProject") && (
                <Button onClick={() => setPromoting(true)}>{t.promote.action}</Button>
              )}
              <StatusPill tone={p.status === "active" ? "accent" : "neutral"}>{t.projects.statuses[p.status]}</StatusPill>
            </div>
          ) : undefined
        }
      />
      {p && <ProjectCompanies projectId={id} company={p.company ?? null} participants={p.participants ?? []} />}
      {p && <ProgramLine projectId={id} programId={p.programId ?? null} programName={p.programName ?? null} portfolioName={p.portfolioName ?? null} />}
      {p && <HealthHeader projectId={id} projectType={p.type} />}
      {p && <LinkedBoards projectId={id} />}
      {project.error && <BlockedPanel error={asRuleError(project.error)} />}
      {p &&
        (p.type === "simple" ? (
          <SimpleProject projectId={id} />
        ) : p.type === "traditional" || p.type === "hybrid" ? (
          <TraditionalProject projectId={id} hybrid={p.type === "hybrid"} />
        ) : p.type === "scrum" ? (
          <ScrumProject projectId={id} status={p.status} />
        ) : (
          <>
            <MembersPanel projectId={id} />
            <ProjectHours projectId={id} />
          </>
        ))}
      {promoting && p && <PromoteDialog projectId={id} startDate={p.startDate ?? null} onClose={() => setPromoting(false)} />}
    </>
  );
}

/** "Programa: X · Portfólio" e, para quem gerencia portfólios, troca do programa. O servidor decide. */
function ProgramLine({ projectId, programId, programName, portfolioName }: { projectId: string; programId: string | null; programName: string | null; portfolioName: string | null }) {
  const { can } = useSession();
  const manage = can("managePortfolio");
  const [open, setOpen] = useState(false);
  if (!programName && !manage) return null;
  return (
    <div className="flex items-center gap-3 text-label">
      <span className={programName ? "text-text" : "text-text-muted"}>
        {programName ? t.projectProgram.label(programName, portfolioName ?? "") : t.projectProgram.none}
      </span>
      {manage && (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
          {t.projectProgram.change}
        </Button>
      )}
      {open && <ProgramDialog projectId={projectId} current={programId} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ProgramDialog({ projectId, current, onClose }: { projectId: string; current: string | null; onClose: () => void }) {
  const programs = usePrograms();
  const set = useSetProjectProgram(projectId);
  const toast = useToast();
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await set.mutateAsync(value || null);
      toast(t.projectProgram.saved);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.projectProgram.dialogTitle} description={t.projectProgram.dialogDescription}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField
          label={t.projectProgram.select}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          options={[{ value: "", label: t.projectProgram.noProgramOption }, ...(programs.data ?? []).map((g) => ({ value: g.id, label: `${g.name} · ${g.portfolioName}` }))]}
        />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={set.isPending}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

type Tab = "grid" | "gantt" | "canvas" | "governance" | "members" | "hours" | "automacoes";
const TABS: Tab[] = ["grid", "gantt", "canvas", "governance", "members", "hours", "automacoes"];

/** Projeto Simples: Grade · Gantt · Membros · Horas. Só exibe e chama a API. */
function SimpleProject({ projectId }: { projectId: string }) {
  const [params] = useSearchParams();
  const aba = params.get("aba") as Tab | null;
  const [tab, setTab] = useState<Tab>(aba && TABS.includes(aba) ? aba : "grid");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const tasks = useTasks(projectId);
  const statuses = useSimpleStatuses();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const labels: Record<Tab, string> = { grid: t.simpleTabs.grid, gantt: t.simpleTabs.gantt, canvas: t.simpleTabs.canvas, governance: t.simpleTabs.governance, members: t.simpleTabs.members, hours: t.simpleTabs.hours, automacoes: t.simpleTabs.automacoes };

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
        {tab === "canvas" && <CanvasTab projectId={projectId} simple />}
        {tab === "governance" && <GovernanceTab projectId={projectId} projectType="simple" />}
        {tab === "members" && <MembersPanel projectId={projectId} />}
        {tab === "hours" && <ProjectHours projectId={projectId} />}
        {tab === "automacoes" && <AutomationsTab projectId={projectId} projectType="simple" />}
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


/** OPS-08: quadros operacionais vinculados ao projeto (só os que a pessoa vê, OPS-07). */
function LinkedBoards({ projectId }: { projectId: string }) {
  const { can } = useSession();
  const boards = useOpsBoards(projectId);
  const list = boards.data ?? [];
  const canCreate = can("createOpsBoard");
  if (!boards.isSuccess || (list.length === 0 && !canCreate)) return null;
  return (
    <section className="flex flex-wrap items-center gap-2" aria-label={t.ui.boards.projectBoards}>
      <span className="text-label text-text-muted mr-1">{t.ui.boards.projectBoards}</span>
      {list.map((b) => (
        <Link
          key={b.id}
          to={`/quadros/${b.id}`}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-pill bg-type-ops-soft text-type-ops text-label font-medium no-underline hover:underline"
        >
          <Kanban size={14} aria-hidden />
          {b.name}
          <span className="num text-caption opacity-80">{b.cardCount}</span>
        </Link>
      ))}
      {list.length === 0 && <span className="text-caption text-text-muted">{t.ui.boards.projectBoardsEmpty}</span>}
      {canCreate && (
        <Link
          to={`/quadros?novo=1&projeto=${projectId}`}
          className="inline-flex items-center gap-1 h-8 px-3 rounded-pill border border-dashed border-border-strong text-label text-text-muted no-underline hover:text-text hover:border-text-muted"
        >
          <Plus size={14} aria-hidden />
          {t.ui.boards.newForProject}
        </Link>
      )}
    </section>
  );
}
