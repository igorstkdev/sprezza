import { isPmoRole } from "@sprezza/shared";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { MembersPanel, ProjectHours } from "../components/ProjectPanels";
import { BlockedPanel } from "../components/BlockedPanel";
import { Button } from "../components/Button";
import { CancelProjectDialog, CloseProjectDialog } from "../components/scrum/ProjectCloseDialogs";
import { WarningPanel } from "../components/WarningPanel";
import { GovernanceTab } from "../components/governance/GovernanceTab";
import { BacklogTab } from "../components/scrum/BacklogTab";
import { GoalDodTab } from "../components/scrum/GoalDodTab";
import { ImpedimentsTab } from "../components/scrum/ImpedimentsTab";
import { ScrumRolesDialog } from "../components/scrum/ScrumRolesDialog";
import { SprintTab } from "../components/scrum/SprintTab";
import { AutomationsTab } from "../components/AutomationsTab";
import { useSession } from "../lib/session";
import { useScrum } from "../lib/scrum";
import { asRuleError } from "../lib/format";
import { t } from "../i18n/pt-BR";

type Tab = "sprint" | "backlog" | "goal" | "impediments" | "governance" | "members" | "hours" | "automacoes";
const TABS: Tab[] = ["sprint", "backlog", "goal", "impediments", "governance", "members", "hours", "automacoes"];

/** Projeto Scrum: cabeçalho do time e abas Sprint · Product Backlog · Product Goal e DoD · Impedimentos · Membros · Horas. Só exibe e chama a API. */
export function ScrumProject({ projectId, status = "active" }: { projectId: string; status?: string }) {
  const [params] = useSearchParams();
  const aba = params.get("aba") as Tab | null;
  const [tab, setTab] = useState<Tab>(aba && TABS.includes(aba) ? aba : "sprint");
  const [roles, setRoles] = useState(false);
  const { session } = useSession();
  const isPmo = isPmoRole(session?.user.globalRole ?? "viewer");
  const [ending, setEnding] = useState<"close" | "cancel" | null>(null);
  const q = useScrum(projectId);
  const o = q.data;
  // Só mostra os botões; quem decide é o servidor.
  const canEnd = status === "active" && (isPmo || !!o?.myRoles.includes("po"));

  return (
    <>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {o && (
        <div className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3">
          <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2 text-label">
            <div className="flex flex-col">
              <dt className="text-caption text-text-muted">{t.scrum.productOwner}</dt>
              <dd className="m-0">{o.productOwner?.name}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-caption text-text-muted">{t.scrum.scrumMaster}</dt>
              <dd className="m-0">{o.scrumMaster?.name}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-caption text-text-muted">{t.scrum.developers}</dt>
              <dd className="m-0 num">{t.scrum.developersCount(o.developers.length)}</dd>
            </div>
            <div className="flex flex-col min-w-0 flex-1">
              <dt className="text-caption text-text-muted">{t.scrum.activeGoal}</dt>
              <dd className="m-0" data-testid="header-goal">
                {o.activeGoal?.text ?? <span className="text-text-muted">{t.scrum.noGoal}</span>}
              </dd>
            </div>
            {(isPmo || canEnd) && (
              <div className="ml-auto flex items-end gap-2">
                {isPmo && status === "active" && <Button onClick={() => setRoles(true)}>{t.scrum.changeRoles}</Button>}
                {canEnd && <Button onClick={() => setEnding("close")}>{t.scrumClose.close}</Button>}
                {canEnd && (
                  <Button variant="danger" onClick={() => setEnding("cancel")}>
                    {t.scrumClose.cancel}
                  </Button>
                )}
              </div>
            )}
          </dl>
          <WarningPanel messages={o.warnings.map((w) => w.message)} />
        </div>
      )}
      {ending === "close" && <CloseProjectDialog projectId={projectId} hasGoal={!!o?.activeGoal} onClose={() => setEnding(null)} />}
      {ending === "cancel" && <CancelProjectDialog projectId={projectId} onClose={() => setEnding(null)} />}
      {roles && o && <ScrumRolesDialog projectId={projectId} overview={o} onClose={() => setRoles(false)} />}
      <div role="tablist" aria-label={t.scrum.tabsLabel} className="flex gap-1 border-b border-border">
        {TABS.map((k, i) => (
          <button
            key={k}
            id={`stab-${k}`}
            type="button"
            role="tab"
            aria-selected={tab === k}
            aria-controls={`spanel-${k}`}
            tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!d) return;
              const next = TABS[(i + d + TABS.length) % TABS.length]!;
              setTab(next);
              document.getElementById(`stab-${next}`)?.focus();
            }}
            className="h-10 px-4 -mb-px bg-transparent border-0 border-b-2 border-transparent text-body text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:text-text aria-selected:text-accent aria-selected:border-accent aria-selected:font-medium"
          >
            {t.scrum.tabs[k]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`spanel-${tab}`} aria-labelledby={`stab-${tab}`} className="flex flex-col gap-6">
        {o && tab === "sprint" && <SprintTab projectId={projectId} overview={o} goImpediments={() => setTab("impediments")} projectActive={status === "active"} />}
        {o && tab === "backlog" && <BacklogTab projectId={projectId} overview={o} />}
        {o && tab === "goal" && <GoalDodTab projectId={projectId} overview={o} />}
        {o && tab === "impediments" && <ImpedimentsTab projectId={projectId} overview={o} />}
        {tab === "governance" && <GovernanceTab projectId={projectId} projectType="scrum" />}
        {tab === "members" && <MembersPanel projectId={projectId} roles={["developer"]} />}
        {tab === "hours" && <ProjectHours projectId={projectId} />}
        {tab === "automacoes" && <AutomationsTab projectId={projectId} projectType="scrum" />}
      </div>
    </>
  );
}
