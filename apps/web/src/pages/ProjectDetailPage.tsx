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
import { HealthHeader } from "../components/HealthHeader";
import { PromoteDialog } from "../components/PromoteDialog";
import { useSimpleStatuses, useTasks } from "../lib/tasks";
import { t } from "../i18n/pt-BR";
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
      <Link to="/projetos" className="text-label text-text-muted hover:text-text w-fit">
        {t.projects2.back}
      </Link>
      <PageHeader
        title={p ? p.name : t.common.loading}
        subtitle={p ? `${p.code} · ${t.projects.types[p.type] ?? p.type}` : undefined}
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
      {p && <HealthHeader projectId={id} projectType={p.type} />}
      {project.error && <BlockedPanel error={asRuleError(project.error)} />}
      {p &&
        (p.type === "simple" ? (
          <SimpleProject projectId={id} />
        ) : p.type === "traditional" || p.type === "hybrid" ? (
          <TraditionalProject projectId={id} hybrid={p.type === "hybrid"} />
        ) : p.type === "scrum" ? (
          <ScrumProject projectId={id} />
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

type Tab = "grid" | "gantt" | "canvas" | "governance" | "members" | "hours";
const TABS: Tab[] = ["grid", "gantt", "canvas", "governance", "members", "hours"];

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
  const labels: Record<Tab, string> = { grid: t.simpleTabs.grid, gantt: t.simpleTabs.gantt, canvas: t.simpleTabs.canvas, governance: t.simpleTabs.governance, members: t.simpleTabs.members, hours: t.simpleTabs.hours };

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

