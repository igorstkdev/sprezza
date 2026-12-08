import { useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { scrumUrl, useBacklog, useScrumAction, type RetroAction } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { WarningPanel } from "../WarningPanel";
import { useToast } from "../Toast";
import { fmtEstimate } from "./BacklogTab";
import { EventFields, cardCls, eventBody, newEventForm, type SprintViewProps } from "./sprint-shared";

interface Plan {
  goal: string;
  plan: string;
  startDate: string;
  endDate: string;
}

/** Planning: Sprint Goal, plano, datas, itens Refinados e ações da Retro anterior. */
export function PlanningView({ projectId, overview, detail, setWarnings }: SprintViewProps) {
  const sp = detail.sprint;
  const act = useScrumAction(projectId);
  const toast = useToast();
  const backlog = useBacklog(projectId);
  const [f, setF] = useState<Plan>({ goal: sp.goal ?? "", plan: sp.plan ?? "", startDate: sp.startDate, endDate: sp.endDate });
  const [starting, setStarting] = useState(false);
  const set = (k: keyof Plan) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const noEstimate = overview.practices.estimation === "none";

  const inSprint = new Set(detail.items.map((i) => i.id));
  const refined = (backlog.data ?? []).filter((i) => i.status === "refined" && !inSprint.has(i.id));
  const selectable = [...detail.items.map((i) => ({ item: i, checked: true })), ...refined.map((i) => ({ item: i, checked: false }))];
  const linkable = (backlog.data ?? []).filter((i) => ["new", "refined", "todo", "in_progress"].includes(i.status));

  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api("PATCH", `${scrumUrl(projectId)}/sprints/${sp.id}`, f));
    if (r.ok) toast(t.scrum.planningSaved);
  }
  async function toggle(id: string, checked: boolean) {
    await act.run(() =>
      checked
        ? api("DELETE", `${scrumUrl(projectId)}/sprints/${sp.id}/items/${id}`)
        : api("POST", `${scrumUrl(projectId)}/sprints/${sp.id}/items`, { backlogItemId: id }),
    );
  }
  async function link(a: RetroAction, itemId: string) {
    await act.run(() => api("POST", `${scrumUrl(projectId)}/retro-actions/${a.id}/link`, { backlogItemId: itemId || null }));
  }
  async function actionStatus(a: RetroAction) {
    await act.run(() => api("POST", `${scrumUrl(projectId)}/retro-actions/${a.id}/status`, { status: a.status === "done" ? "open" : "done" }));
  }

  return (
    <>
      <WarningPanel messages={[...detail.warnings.map((w) => w.message), ...act.warnings]} />
      {act.error && <BlockedPanel error={act.error} />}
      <form onSubmit={save} className={cardCls} aria-label={t.scrum.steps.planning}>
        <TextField label={t.scrum.sprintGoal} value={f.goal} onChange={set("goal")} />
        <TextAreaField label={t.scrum.sprintPlan} value={f.plan} onChange={set("plan")} />
        <div className="grid grid-cols-2 gap-4">
          <TextField label={t.scrum.startDate} type="date" value={f.startDate} onChange={set("startDate")} />
          <TextField label={t.scrum.endDate} type="date" value={f.endDate} onChange={set("endDate")} />
        </div>
        <div className="flex justify-end">
          <Button type="submit" disabled={act.busy}>
            {t.scrum.savePlanning}
          </Button>
        </div>
      </form>

      <section className={cardCls} aria-label={t.scrum.selectItems}>
        <h3 className="m-0 text-card-title">{t.scrum.selectItems}</h3>
        <p className="m-0 text-caption text-text-muted">{t.scrum.selectItemsHint}</p>
        {selectable.length === 0 && <p className="m-0 text-text-muted">{t.scrum.noRefined}</p>}
        <ul className="m-0 p-0 list-none flex flex-col gap-1">
          {selectable.map(({ item, checked }) => (
            <li key={item.id}>
              <label className="flex items-center gap-3 px-2 py-1.5 rounded-md cursor-pointer hover:bg-surface-muted transition-colors duration-150 ease-out has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={act.busy}
                  onChange={() => void toggle(item.id, checked)}
                  className="size-4 accent-[var(--accent)]"
                />
                <span className="num text-text-muted">{item.code}</span>
                <span className="flex-1">{item.title}</span>
                {!noEstimate && <span className="num text-text-muted">{fmtEstimate(item.estimate)}</span>}
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className={cardCls} aria-label={t.scrum.previousActions(detail.previousSprintNumber)}>
        <h3 className="m-0 text-card-title">{t.scrum.previousActions(detail.previousSprintNumber)}</h3>
        <p className="m-0 text-caption text-text-muted">{t.scrum.previousActionsHint}</p>
        {detail.previousRetroActions.length === 0 && <p className="m-0 text-text-muted">{t.scrum.noPreviousActions}</p>}
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {detail.previousRetroActions.map((a) => (
            <li key={a.id} className="flex flex-wrap items-end gap-3 border-t border-border pt-2 first:border-t-0 first:pt-0">
              <div className="flex flex-col flex-1 min-w-48">
                <span>{a.description}</span>
                <span className="text-caption text-text-muted">
                  {t.scrum.actionOwner}: {a.ownerName ?? "—"}
                </span>
              </div>
              <StatusPill tone={a.status === "done" ? "good" : "neutral"}>{t.scrum.actionStatuses[a.status]}</StatusPill>
              <SelectField
                label={t.scrum.linkedItem}
                value={a.backlogItemId ?? ""}
                onChange={(e) => void link(a, e.target.value)}
                options={[
                  { value: "", label: t.scrum.notLinked },
                  ...linkable.map((i) => ({ value: i.id, label: `${i.code} · ${i.title}` })),
                  ...(a.backlogItemId && !linkable.some((i) => i.id === a.backlogItemId)
                    ? [{ value: a.backlogItemId, label: a.backlogItemCode ?? a.backlogItemId }]
                    : []),
                ]}
              />
              <Button size="sm" onClick={() => void actionStatus(a)}>
                {a.status === "done" ? t.scrum.actionReopen : t.scrum.actionDone}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex justify-end">
        <Button variant="primary" onClick={() => setStarting(true)}>
          {t.scrum.startSprint}
        </Button>
      </div>
      {starting && (
        <StartDialog
          projectId={projectId}
          sprintId={sp.id}
          plan={f}
          onWarnings={setWarnings}
          onClose={() => setStarting(false)}
        />
      )}
      <p className="m-0 text-caption text-text-muted num">
        {fmtDate(sp.startDate)} – {fmtDate(sp.endDate)}
      </p>
    </>
  );
}

/** Registra a Planning (data e duração) e inicia. Grava o planejamento antes, para o servidor conferir o que está na tela. */
function StartDialog({
  projectId,
  sprintId,
  plan,
  onWarnings,
  onClose,
}: {
  projectId: string;
  sprintId: string;
  plan: Plan;
  onWarnings: (w: string[]) => void;
  onClose: () => void;
}) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [ev, setEv] = useState(newEventForm());

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(async () => {
      await api("PATCH", `${scrumUrl(projectId)}/sprints/${sprintId}`, plan);
      return api<{ warnings?: { code: string; message: string }[] }>("POST", `${scrumUrl(projectId)}/sprints/${sprintId}/start`, eventBody(ev));
    });
    if (r.ok) {
      onWarnings(r.value.warnings?.map((w) => w.message) ?? []);
      toast(t.scrum.sprintStarted);
      onClose();
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.scrum.startTitle} description={t.scrum.startHint} width={480}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <EventFields form={ev} onChange={setEv} />
        {act.error && <BlockedPanel error={act.error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.scrum.cancel}</Button>
          <Button variant="primary" type="submit" disabled={act.busy}>
            {t.scrum.startSprint}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
