import { useState } from "react";
import { SPRINT_STATE_LABELS } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtDate } from "../../lib/format";
import { scrumUrl, useScrumAction, useSprintDetail, useSprints, type ScrumOverview } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { SelectField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { Stepper } from "../Stepper";
import { WarningPanel } from "../WarningPanel";
import { useToast } from "../Toast";
import { PlanningView } from "./SprintPlanning";
import { ActiveView } from "./SprintRun";
import { RetroView, ReviewView, SummaryView } from "./SprintClose";
import { cardCls, type SprintViewProps } from "./sprint-shared";
import { SprintReportPanel, VelocityTrend } from "./SprintReport";

const STEPS = ["planning", "active", "review", "retro", "closed"] as const;
const STEP_INDEX = { planning: 0, active: 1, review: 2, retro: 3, closed: 4 } as const;

/** Aba Sprint: seletor, eventos em sequência e a visão do estado em que a sprint está. */
export function SprintTab({ projectId, overview, goImpediments, projectActive = true }: { projectId: string; overview: ScrumOverview; goImpediments: () => void; projectActive?: boolean }) {
  const sprints = useSprints(projectId);
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [picked, setPicked] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const selectedId = picked ?? overview.openSprint?.id ?? sprints.data?.[0]?.id ?? null;
  const detail = useSprintDetail(projectId, selectedId);
  const d = detail.data;
  const sp = d?.sprint;

  async function openPlanning() {
    const r = await act.run(() => api<{ id: string }>("POST", `${scrumUrl(projectId)}/sprints`));
    if (r.ok) {
      setPicked(r.value.id);
      setWarnings([]);
      toast(t.scrum.planningOpened);
    }
  }
  const pick = (id: string) => {
    setPicked(id);
    setWarnings([]);
  };

  const props: SprintViewProps | null = d ? { projectId, overview, detail: d, setWarnings, goImpediments } : null;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.scrum.sprintLabel}</h2>
        <div className="flex flex-wrap items-end gap-3">
          {(sprints.data?.length ?? 0) > 0 && (
            <SelectField
              label={t.scrum.sprintLabel}
              value={selectedId ?? ""}
              onChange={(e) => pick(e.target.value)}
              options={(sprints.data ?? []).map((s) => ({ value: s.id, label: t.scrum.sprintOption(s.number, SPRINT_STATE_LABELS[s.state]) }))}
            />
          )}
          {!overview.openSprint && projectActive && (
            <Button variant="primary" disabled={act.busy} onClick={() => void openPlanning()}>
              {t.scrum.openPlanning}
            </Button>
          )}
        </div>
      </div>
      {act.error && <BlockedPanel error={act.error} />}
      {detail.error && <BlockedPanel error={asRuleError(detail.error)} />}
      <WarningPanel messages={warnings} />
      {sprints.data && sprints.data.length === 0 && (
        <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg">{t.scrum.noSprints}</p>
      )}
      {sp && d && props && (
        <>
          <section className={cardCls} aria-label={`${t.scrum.sprintLabel} ${sp.number}`}>
            {sp.state === "cancelled" ? (
              <div className="flex items-center gap-3">
                <StatusPill tone="critical">{t.scrum.cancelledPill}</StatusPill>
                <span className="text-text-muted">{t.scrum.stepsLabel}</span>
              </div>
            ) : (
              <Stepper
                steps={STEPS.map((k) => ({ key: k, label: t.scrum.steps[k]! }))}
                current={STEP_INDEX[sp.state as keyof typeof STEP_INDEX]}
                label={t.scrum.stepsLabel}
              />
            )}
            <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2 text-label">
              <div className="flex flex-col">
                <dt className="text-caption text-text-muted">{t.scrum.sprintLabel}</dt>
                <dd className="m-0 num">{sp.number}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-caption text-text-muted">{t.scrum.sprintGoal}</dt>
                <dd className="m-0">{sp.goal || t.scrum.noGoalYet}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-caption text-text-muted">{t.scrum.startDate}</dt>
                <dd className="m-0 num">{fmtDate(sp.startDate)}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-caption text-text-muted">{t.scrum.endDate}</dt>
                <dd className="m-0 num">{fmtDate(sp.endDate)}</dd>
              </div>
            </dl>
          </section>
          {sp.state === "planning" && <PlanningView key={sp.id} {...props} />}
          {sp.state === "active" && <ActiveView {...props} />}
          {sp.state === "review" && <ReviewView {...props} />}
          {sp.state === "retro" && <RetroView {...props} />}
          {/* Pedido do Igor (14/12/2026): o resultado continua visível depois de encerrada. */}
          {(sp.state === "closed" || sp.state === "review" || sp.state === "retro") && <SprintReportPanel projectId={projectId} sprintId={sp.id} />}
          {sp.state === "closed" && <VelocityTrend projectId={projectId} selected={sp.id} />}
          {(sp.state === "closed" || sp.state === "cancelled") && <SummaryView {...props} />}
        </>
      )}
    </>
  );
}
