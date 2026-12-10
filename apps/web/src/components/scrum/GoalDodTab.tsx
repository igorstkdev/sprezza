import { useState, type FormEvent } from "react";
import { ESTIMATION_MODES, PRODUCT_GOAL_STATUS_LABELS, SPRINT_LENGTH_MAX_DAYS, SPRINT_LENGTH_MIN_DAYS, type EstimationMode } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtDate, fmtNum } from "../../lib/format";
import { useScrumForecast, type ForecastBand } from "../../lib/portfolio";
import { scrumUrl, useDod, useGoals, useScrumAction, type ScrumOverview } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";

const card = "bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3";

/** Product Goal, Definition of Done e práticas do projeto. Só coleta e exibe. */
export function GoalDodTab({ projectId, overview }: { projectId: string; overview: ScrumOverview }) {
  return (
    <>
      <GoalSection projectId={projectId} overview={overview} />
      <ForecastSection projectId={projectId} />
      <DodSection projectId={projectId} />
      <PracticesSection projectId={projectId} overview={overview} />
    </>
  );
}

function GoalSection({ projectId, overview }: { projectId: string; overview: ScrumOverview }) {
  const goals = useGoals(projectId);
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [text, setText] = useState("");
  const active = overview.activeGoal;
  const past = (goals.data ?? []).filter((g) => g.status !== "active");

  async function create(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/product-goals`, { text }));
    if (r.ok) {
      setText("");
      toast(t.scrum.goalSet);
    }
  }
  async function close(outcome: "achieved" | "abandoned") {
    if (!active) return;
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/product-goals/${active.id}/close`, { outcome }));
    if (r.ok) toast(t.scrum.goalClosed);
  }

  return (
    <section className={card} aria-label={t.scrum.goalTitle}>
      <h2 className="m-0 text-subtitle">{t.scrum.goalTitle}</h2>
      <p className="m-0 text-caption text-text-muted">{t.scrum.goalHint}</p>
      {act.error && <BlockedPanel error={act.error} />}
      {active ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-card-title" data-testid="active-goal">
            {active.text}
          </p>
          <div className="flex gap-2">
            <Button size="sm" disabled={act.busy} onClick={() => void close("achieved")}>
              {t.scrum.goalAchieved}
            </Button>
            <Button size="sm" variant="danger" disabled={act.busy} onClick={() => void close("abandoned")}>
              {t.scrum.goalAbandoned}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={create} className="flex flex-col gap-3">
          <TextAreaField label={t.scrum.goalText} value={text} onChange={(e) => setText(e.target.value)} required />
          <div>
            <Button variant="primary" type="submit" disabled={act.busy}>
              {t.scrum.setGoal}
            </Button>
          </div>
        </form>
      )}
      <div className="flex flex-col gap-1.5">
        <h3 className="m-0 text-label text-text-muted">{t.scrum.goalHistory}</h3>
        {past.length === 0 && <span className="text-caption text-text-muted">{t.scrum.noGoalsHistory}</span>}
        <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
          {past.map((g) => (
            <li key={g.id} className="flex items-center gap-2">
              <StatusPill tone={g.status === "achieved" ? "good" : "neutral"}>{PRODUCT_GOAL_STATUS_LABELS[g.status]}</StatusPill>
              <span>{g.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ForecastBandLine({ label, band }: { label: string; band: ForecastBand | null }) {
  const f = t.scrumForecast;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-caption text-text-muted">{label}</span>
      {band && band.sprints !== null && band.finish ? (
        <span className="text-card-title num">
          {fmtDate(band.finish)} <span className="text-label text-text-muted">· {f.sprints(band.sprints)}</span>
        </span>
      ) : (
        <span className="text-label text-text-muted">{f.noForecast}</span>
      )}
      {band && <span className="text-caption text-text-muted num">{f.velocity(fmtNum(band.velocity, 1))}</span>}
    </div>
  );
}

/** Previsão de entrega (P50/P85) calculada pelo servidor; a tela só exibe. */
function ForecastSection({ projectId }: { projectId: string }) {
  const f = t.scrumForecast;
  const q = useScrumForecast(scrumUrl(projectId));
  const d = q.data;
  return (
    <section className={card} aria-label={f.title}>
      <h2 className="m-0 text-subtitle">{f.title}</h2>
      <p className="m-0 text-caption text-text-muted">{f.hint}</p>
      {q.isLoading && <span className="text-text-muted">{t.common.loading}</span>}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {d?.status === "estimation_off" && <p className="m-0 text-text-muted">{f.off}</p>}
      {d?.status === "not_enough_sprints" && <p className="m-0 text-text-muted">{f.notEnough(d.needed, d.closedSprints)}</p>}
      {d?.status === "done" && <p className="m-0 text-text-muted">{f.done}</p>}
      {d?.status === "ok" && (
        <>
          <div className="flex flex-wrap gap-x-10 gap-y-3">
            <ForecastBandLine label={f.p50} band={d.p50} />
            <ForecastBandLine label={f.p85} band={d.p85} />
          </div>
          <p className="m-0 text-label num">{f.remaining(fmtNum(d.remaining, 1), f.units[d.unit] ?? d.unit)}</p>
          {d.unestimated > 0 && <p className="m-0 text-label text-warn">{f.unestimated(d.unestimated)}</p>}
        </>
      )}
      {d && d.status !== "estimation_off" && d.velocities.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-label text-text-muted">{f.history}</h3>
          <ul className="m-0 p-0 list-none flex flex-wrap gap-x-4 gap-y-1 text-caption">
            {d.velocities.map((v) => (
              <li key={v.sprintId} className="num">
                <span className="text-text-muted">{f.sprintValue(v.number)}:</span> {fmtNum(v.value, 1)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function DodSection({ projectId }: { projectId: string }) {
  const dod = useDod(projectId);
  const act = useScrumAction(projectId);
  const toast = useToast();
  const current = dod.data?.current ?? null;
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (current ? current.criteria.map((c) => c.text).join("\n") : "");

  async function publish(e: FormEvent) {
    e.preventDefault();
    const criteria = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/dod`, { criteria }));
    if (r.ok) {
      setDraft(null);
      toast(t.scrum.dodPublished);
    }
  }

  return (
    <section className={card} aria-label={t.scrum.dodSectionTitle}>
      <h2 className="m-0 text-subtitle">{t.scrum.dodSectionTitle}</h2>
      <p className="m-0 text-caption text-text-muted">{t.scrum.dodHint}</p>
      <p className="m-0 text-label" data-testid="dod-version">
        {t.scrum.dodCurrent(current?.version ?? null)}
      </p>
      {act.error && <BlockedPanel error={act.error} />}
      <form onSubmit={publish} className="flex flex-col gap-3">
        <TextAreaField label={t.scrum.dodCriteria} rows={6} value={text} onChange={(e) => setDraft(e.target.value)} required />
        <div>
          <Button variant="primary" type="submit" disabled={act.busy}>
            {t.scrum.dodPublish}
          </Button>
        </div>
      </form>
      {(dod.data?.versions.length ?? 0) > 1 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="m-0 text-label text-text-muted">{t.scrum.dodHistory}</h3>
          <ul className="m-0 pl-5 flex flex-col gap-0.5 text-caption text-text-muted">
            {dod.data!.versions.slice(1).map((v) => (
              <li key={v.id}>{t.scrum.dodVersionLine(v.version, v.criteria.length, fmtDate(v.activeFrom))}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function PracticesSection({ projectId, overview }: { projectId: string; overview: ScrumOverview }) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [days, setDays] = useState(String(overview.sprintLengthDays));
  const [mode, setMode] = useState<EstimationMode>(overview.practices.estimation);
  const [seq, setSeq] = useState(overview.practices.pointsSequence.join(", "));

  async function save(e: FormEvent) {
    e.preventDefault();
    const pointsSequence = seq.split(/[,\s;]+/).filter(Boolean).map(Number);
    const r = await act.run(() =>
      api("PATCH", `${scrumUrl(projectId)}/practices`, {
        sprintLengthDays: Number(days),
        estimation: mode,
        ...(mode === "points" && pointsSequence.length >= 2 && pointsSequence.every((n) => n > 0) ? { pointsSequence } : {}),
      }),
    );
    if (r.ok) toast(t.scrum.practicesSaved);
  }

  return (
    <section className={card} aria-label={t.scrum.practicesTitle}>
      <h2 className="m-0 text-subtitle">{t.scrum.practicesTitle}</h2>
      <p className="m-0 text-caption text-text-muted">{t.scrum.practicesHint}</p>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <TextField
            label={t.scrum.sprintLength}
            type="number"
            min={SPRINT_LENGTH_MIN_DAYS}
            max={SPRINT_LENGTH_MAX_DAYS}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
          <SelectField
            label={t.scrum.estimation}
            value={mode}
            onChange={(e) => setMode(e.target.value as EstimationMode)}
            options={ESTIMATION_MODES.map((m) => ({ value: m, label: t.scrum.estimationModes[m]! }))}
          />
          {mode === "points" && <TextField label={t.scrum.pointsSequence} hint={t.scrum.pointsSequenceHint} value={seq} onChange={(e) => setSeq(e.target.value)} />}
        </div>
        {act.error && <BlockedPanel error={act.error} />}
        <div>
          <Button type="submit" disabled={act.busy}>
            {t.scrum.savePractices}
          </Button>
        </div>
      </form>
    </section>
  );
}
