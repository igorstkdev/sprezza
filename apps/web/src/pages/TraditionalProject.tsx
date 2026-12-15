import { isPmoRole } from "@sprezza/shared";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { PROJECT_PHASE_LABELS, type ProjectPhase, type RuleErrorBody } from "@sprezza/shared";
import { MembersPanel, ProjectHours } from "../components/ProjectPanels";
import { Stepper } from "../components/Stepper";
import { CharterTab } from "../components/trad/CharterTab";
import { CanvasTab } from "../components/trad/CanvasTab";
import { GatesPanel } from "../components/trad/GatesPanel";
import { WbsTab } from "../components/trad/WbsTab";
import { ScheduleTab } from "../components/trad/ScheduleTab";
import { TradGantt } from "../components/trad/TradGantt";
import { GovernanceTab } from "../components/governance/GovernanceTab";
import { ClosureTab } from "../components/trad/ClosureTab";
import { RaciTab } from "../components/trad/RaciTab";
import { BaselineTab } from "../components/trad/BaselineTab";
import { PackagesTab } from "../components/trad/PackagesTab";
import { EvmTab } from "../components/trad/EvmTab";
import { ExpensesPanel } from "../components/trad/ExpensesPanel";
import { AutomationsTab } from "../components/AutomationsTab";
import { BlockedPanel } from "../components/BlockedPanel";
import { Button } from "../components/Button";
import { useToast } from "../components/Toast";
import { RequiredRolesDialog } from "../components/trad/RequiredRolesDialog";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { useCanEditPlan, useRefreshTrad, useSchedule, useTradProject, useWbs } from "../lib/traditional";
import { asRuleError, fmtDate } from "../lib/format";
import { t } from "../i18n/pt-BR";

type Tab = "canvas" | "charter" | "wbs" | "schedule" | "gantt" | "packages" | "governance" | "raci" | "baseline" | "evm" | "closure" | "members" | "hours" | "automacoes";
const ALL_TABS: Tab[] = ["canvas", "charter", "wbs", "schedule", "gantt", "packages", "governance", "raci", "baseline", "evm", "closure", "members", "hours", "automacoes"];
const STEP_PHASES: ProjectPhase[] = ["initiation", "planning", "execution", "closing"];
const NEXT_PHASE: Partial<Record<ProjectPhase, ProjectPhase>> = { initiation: "planning", planning: "execution", execution: "closing", closing: "closed" };

/** Botão de avançar fase (gates G1, G2 e G3). O servidor decide e a recusa aparece no BlockedPanel. */
function AdvancePhase({ projectId, phase, onError }: { projectId: string; phase: ProjectPhase; onError: (e: RuleErrorBody | null) => void }) {
  const canPlan = useCanEditPlan(projectId);
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const next = NEXT_PHASE[phase];
  if (!next || !canPlan) return null;
  async function advance() {
    setBusy(true);
    try {
      await api("POST", `/api/projects/${projectId}/phase/advance`);
      onError(null);
      toast(t.trad.charter.advanced);
    } catch (e) {
      onError(asRuleError(e));
    } finally {
      setBusy(false);
    }
    refresh();
  }
  return (
    <Button variant="primary" disabled={busy} onClick={() => void advance()}>
      {next === "closed" ? t.trad.charter.closeProject : t.trad.charter.advanceTo(PROJECT_PHASE_LABELS[next])}
    </Button>
  );
}

/** Projeto Tradicional: fases no topo e abas TAP · EAP · Cronograma · Gantt · Governança · RACI · Baseline e CR · EVM · Membros · Horas. Só exibe e chama a API. */
export function TraditionalProject({ projectId, hybrid = false }: { projectId: string; hybrid?: boolean }) {
  const TABS = hybrid ? ALL_TABS : ALL_TABS.filter((k) => k !== "packages");
  const [presetNode, setPresetNode] = useState<string | null>(null);
  const [params] = useSearchParams();
  const aba = params.get("aba") as Tab | null;
  const [tab, setTab] = useState<Tab>(aba && TABS.includes(aba) ? aba : "charter");
  useEffect(() => {
    if (tab !== "baseline") setPresetNode(null);
  }, [tab]);
  const [roles, setRoles] = useState(false);
  const [advanceError, setAdvanceError] = useState<RuleErrorBody | null>(null);
  const { session } = useSession();
  const isPmo = isPmoRole(session?.user.globalRole ?? "viewer");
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
            <div className="ml-auto flex items-end gap-2.5">
              {isPmo && <Button onClick={() => setRoles(true)}>{t.requiredRoles.action}</Button>}
              <AdvancePhase projectId={projectId} phase={phase} onError={setAdvanceError} />
            </div>
          </dl>
          {advanceError && <BlockedPanel error={advanceError} />}
        </div>
      )}
      {p && <GatesPanel projectId={projectId} />}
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
        {tab === "canvas" && <CanvasTab projectId={projectId} />}
        {tab === "charter" && <CharterTab projectId={projectId} />}
        {tab === "wbs" && <WbsTab projectId={projectId} phase={phase} hybrid={hybrid} />}
        {tab === "schedule" && <ScheduleTab projectId={projectId} phase={phase} onOpenBaseline={() => setTab("baseline")} />}
        {tab === "gantt" && (
          <>
            {schedule.error && <BlockedPanel error={asRuleError(schedule.error)} />}
            {schedule.data && <TradGantt schedule={schedule.data} nodes={wbs.data ?? []} />}
          </>
        )}
        {tab === "packages" && hybrid && (
          <PackagesTab
            projectId={projectId}
            onOpenBaseline={(nodeId) => {
              setPresetNode(nodeId);
              setTab("baseline");
            }}
          />
        )}
        {tab === "governance" && <GovernanceTab projectId={projectId} projectType={hybrid ? "hybrid" : "traditional"} />}
        {tab === "raci" && <RaciTab projectId={projectId} />}
        {tab === "baseline" && <BaselineTab key={presetNode ?? "none"} projectId={projectId} phase={phase} presetNodeId={presetNode} />}
        {tab === "evm" && <EvmTab projectId={projectId} />}
        {tab === "closure" && <ClosureTab projectId={projectId} />}
        {tab === "members" && <MembersPanel projectId={projectId} />}
        {tab === "hours" && (
          <>
            <ProjectHours projectId={projectId} />
            <ExpensesPanel projectId={projectId} />
          </>
        )}
        {tab === "automacoes" && <AutomationsTab projectId={projectId} projectType={hybrid ? "hybrid" : "traditional"} />}
      </div>
    </>
  );
}
