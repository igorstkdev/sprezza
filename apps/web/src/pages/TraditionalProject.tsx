import { useState } from "react";
import { PROJECT_PHASE_LABELS, type ProjectPhase } from "@sprezza/shared";
import { MembersPanel, ProjectHours } from "../components/ProjectPanels";
import { Stepper } from "../components/Stepper";
import { CharterTab } from "../components/trad/CharterTab";
import { WbsTab } from "../components/trad/WbsTab";
import { ScheduleTab } from "../components/trad/ScheduleTab";
import { TradGantt } from "../components/trad/TradGantt";
import { BlockedPanel } from "../components/BlockedPanel";
import { Button } from "../components/Button";
import { RequiredRolesDialog } from "../components/trad/RequiredRolesDialog";
import { useSession } from "../lib/session";
import { useSchedule, useTradProject, useWbs } from "../lib/traditional";
import { asRuleError, fmtDate } from "../lib/format";
import { t } from "../i18n/pt-BR";

type Tab = "charter" | "wbs" | "schedule" | "gantt" | "members" | "hours";
const TABS: Tab[] = ["charter", "wbs", "schedule", "gantt", "members", "hours"];
const STEP_PHASES: ProjectPhase[] = ["initiation", "planning", "execution", "closing"];

/** Projeto Tradicional: fases no topo e abas TAP · EAP · Cronograma · Gantt · Membros · Horas. Só exibe e chama a API. */
export function TraditionalProject({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<Tab>("charter");
  const [roles, setRoles] = useState(false);
  const { session } = useSession();
  const isPmo = session?.user.globalRole === "pmo";
  const project = useTradProject(projectId);
  const schedule = useSchedule(projectId);
  const wbs = useWbs(projectId);
  const p = project.data;
  const phase = p?.phase ?? "initiation";
  const current = phase === "closed" ? STEP_PHASES.length : Math.max(0, STEP_PHASES.indexOf(phase));

  return (
    <>
      {project.error && <BlockedPanel error={asRuleError(project.error)} />}
      {roles && p && (
        <RequiredRolesDialog
          projectId={projectId}
          sponsorPersonId={p.sponsorPersonId}
          managerPersonId={p.managerPersonId}
          onClose={() => setRoles(false)}
        />
      )}
      {p && (
        <div className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-4">
          <Stepper steps={STEP_PHASES.map((k) => ({ key: k, label: PROJECT_PHASE_LABELS[k] }))} current={current} label={t.trad.phasesLabel} />
          <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2 text-label">
            <div className="flex flex-col">
              <dt className="text-caption text-text-muted">{t.trad.sponsor}</dt>
              <dd className="m-0">{p.sponsorName ?? t.trad.notDefined}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-caption text-text-muted">{t.trad.manager}</dt>
              <dd className="m-0">{p.managerName ?? t.trad.notDefined}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-caption text-text-muted">{t.newProject.startDate}</dt>
              <dd className="m-0 num">{p.startDate ? fmtDate(p.startDate) : "—"}</dd>
            </div>
            {p.promotedFromSimpleAt && (
              <div className="flex flex-col justify-end text-text-muted">{t.trad.promotedAt(fmtDate(p.promotedFromSimpleAt))}</div>
            )}
            {isPmo && (
              <div className="ml-auto flex items-end">
                <Button onClick={() => setRoles(true)}>{t.requiredRoles.action}</Button>
              </div>
            )}
          </dl>
        </div>
      )}
      <div role="tablist" aria-label={t.trad.tabsLabel} className="flex gap-1 border-b border-border">
        {TABS.map((k, i) => (
          <button
            key={k}
            id={`ttab-${k}`}
            type="button"
            role="tab"
            aria-selected={tab === k}
            aria-controls={`tpanel-${k}`}
            tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!d) return;
              const next = TABS[(i + d + TABS.length) % TABS.length]!;
              setTab(next);
              document.getElementById(`ttab-${next}`)?.focus();
            }}
            className="h-10 px-4 -mb-px bg-transparent border-0 border-b-2 border-transparent text-body text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:text-text aria-selected:text-accent aria-selected:border-accent aria-selected:font-medium"
          >
            {t.trad.tabs[k]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`tpanel-${tab}`} aria-labelledby={`ttab-${tab}`} className="flex flex-col gap-6">
        {tab === "charter" && <CharterTab projectId={projectId} />}
        {tab === "wbs" && <WbsTab projectId={projectId} phase={phase} />}
        {tab === "schedule" && <ScheduleTab projectId={projectId} />}
        {tab === "gantt" && (
          <>
            {schedule.error && <BlockedPanel error={asRuleError(schedule.error)} />}
            {schedule.data && <TradGantt schedule={schedule.data} nodes={wbs.data ?? []} />}
          </>
        )}
        {tab === "members" && <MembersPanel projectId={projectId} />}
        {tab === "hours" && <ProjectHours projectId={projectId} />}
      </div>
    </>
  );
}
