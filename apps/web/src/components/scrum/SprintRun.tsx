import { useState, type FormEvent } from "react";
import { OctagonAlert } from "lucide-react";
import { ISSUE_PRIORITY_LABELS } from "@sprezza/shared";
import { api } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { scrumUrl, useBacklog, useScrumAction, type SprintItem } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";
import { BurndownChart } from "./BurndownChart";
import { fmtEstimate } from "./BacklogTab";
import { EventFields, cardCls, eventBody, newEventForm, type SprintViewProps } from "./sprint-shared";

/** Sprint em andamento: quadro, Daily, impedimentos abertos, burndown, abertura da Review e cancelamento. */
export function ActiveView({ projectId, overview, detail, setWarnings, goImpediments }: SprintViewProps) {
  const sp = detail.sprint;
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [dialog, setDialog] = useState<"daily" | "mid" | "cancel" | null>(null);
  const isPo = overview.myRoles.includes("po");
  const noEstimate = overview.practices.estimation === "none";
  const dailies = detail.events.filter((e) => e.kind === "daily");
  const cols: { status: SprintItem["status"]; title: string }[] = [
    { status: "todo", title: t.scrum.colTodo },
    { status: "in_progress", title: t.scrum.colInProgress },
    { status: "done", title: t.scrum.colDone },
  ];

  async function openReview() {
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/sprints/${sp.id}/review/open`));
    if (r.ok) toast(t.scrum.reviewOpened);
  }
  async function setStatus(i: SprintItem, status: "todo" | "in_progress") {
    await act.run(() => api("POST", `${scrumUrl(projectId)}/backlog/${i.id}/status`, { status }));
  }
  async function markDone(i: SprintItem) {
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/backlog/${i.id}/done`));
    if (r.ok) toast(t.scrum.itemDone);
  }
  async function check(i: SprintItem, criterionId: string, on: boolean) {
    const checked = on ? [...i.dodChecks, criterionId] : i.dodChecks.filter((c) => c !== criterionId);
    await act.run(() => api("POST", `${scrumUrl(projectId)}/backlog/${i.id}/dod-checks`, { checked }));
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <Button onClick={() => setDialog("daily")}>{t.scrum.registerDaily}</Button>
        {isPo && <Button onClick={() => setDialog("mid")}>{t.scrum.addMidSprint}</Button>}
        <Button variant="danger" onClick={() => setDialog("cancel")}>
          {t.scrum.cancelSprint}
        </Button>
        <Button variant="primary" disabled={act.busy} onClick={() => void openReview()}>
          {t.scrum.openReview}
        </Button>
      </div>
      {act.error && <BlockedPanel error={act.error} />}

      <section className="bg-warn-soft border border-warn rounded-lg px-4.5 py-4 flex flex-col gap-2" aria-label={t.scrum.openImpediments} data-testid="open-impediments">
        <div className="flex items-center justify-between gap-2">
          <h3 className="m-0 text-card-title flex items-center gap-2 text-warn">
            <OctagonAlert size={16} strokeWidth={1.5} aria-hidden />
            {t.scrum.openImpediments}
          </h3>
          <Button size="sm" variant="ghost" onClick={goImpediments}>
            {t.scrum.seeImpediments}
          </Button>
        </div>
        {detail.openImpediments.length === 0 && <span className="text-text-muted">{t.scrum.noOpenImpediments}</span>}
        <ul className="m-0 p-0 list-none flex flex-col gap-1">
          {detail.openImpediments.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2">
              <span className="num text-text-muted">{i.code}</span>
              <span className="font-medium">{i.title}</span>
              <StatusPill tone={i.priority === "critical" ? "critical" : "warn"}>{ISSUE_PRIORITY_LABELS[i.priority]}</StatusPill>
              <span className="text-caption text-text-muted">{i.ownerName ?? t.scrum.impNoOwner}</span>
            </li>
          ))}
        </ul>
      </section>

      <div role="group" aria-label={t.scrum.boardLabel} className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {cols.map((c) => {
          const items = detail.items.filter((i) => i.status === c.status);
          return (
            <section key={c.status} aria-label={c.title} className="bg-surface-muted border border-border rounded-lg p-3 flex flex-col gap-3">
              <h3 className="m-0 text-card-title flex items-center justify-between">
                {c.title}
                <span className="num text-text-muted text-label">{items.length}</span>
              </h3>
              {items.length === 0 && <span className="text-caption text-text-muted">{t.scrum.emptyColumn}</span>}
              <ul className="m-0 p-0 list-none flex flex-col gap-3">
                {items.map((i) => (
                  <li key={i.id} className="bg-surface border border-border rounded-md p-3 flex flex-col gap-2" data-testid={`card-${i.code}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-col">
                        <span className="num text-caption text-text-muted">{i.code}</span>
                        <span className="font-medium">{i.title}</span>
                      </div>
                      {!noEstimate && <span className="num text-text-muted">{fmtEstimate(i.estimate)}</span>}
                    </div>
                    {i.addedMidSprint && <StatusPill tone="warn">{t.scrum.midSprint}</StatusPill>}
                    {c.status !== "done" && (
                      <fieldset className="m-0 p-0 border-0 flex flex-col gap-1">
                        <legend className="p-0 mb-1 text-caption text-text-muted">{t.scrum.dodTitle}</legend>
                        {(detail.dod?.criteria ?? []).length === 0 && <span className="text-caption text-text-muted">{t.scrum.dodNone}</span>}
                        {(detail.dod?.criteria ?? []).map((cr) => (
                          <label key={cr.id} className="flex items-center gap-2 text-label font-normal cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                            <input
                              type="checkbox"
                              checked={i.dodChecks.includes(cr.id)}
                              disabled={act.busy}
                              onChange={(e) => void check(i, cr.id, e.target.checked)}
                              className="size-4 accent-[var(--accent)]"
                            />
                            {cr.text}
                          </label>
                        ))}
                      </fieldset>
                    )}
                    {c.status !== "done" && (
                      <div className="flex flex-wrap gap-2">
                        {c.status === "todo" ? (
                          <Button size="sm" disabled={act.busy} onClick={() => void setStatus(i, "in_progress")} aria-label={`${t.scrum.moveToProgress}: ${i.code}`}>
                            {t.scrum.moveToProgress}
                          </Button>
                        ) : (
                          <Button size="sm" disabled={act.busy} onClick={() => void setStatus(i, "todo")} aria-label={`${t.scrum.moveToTodo}: ${i.code}`}>
                            {t.scrum.moveToTodo}
                          </Button>
                        )}
                        <Button size="sm" variant="primary" disabled={act.busy} onClick={() => void markDone(i)} aria-label={`${t.scrum.markDone}: ${i.code}`}>
                          {t.scrum.markDone}
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <section className={cardCls} aria-label={t.scrum.dailies}>
        <h3 className="m-0 text-card-title">{t.scrum.dailies}</h3>
        {dailies.length === 0 && <span className="text-text-muted">{t.scrum.noDailies}</span>}
        <ul className="m-0 p-0 list-none flex flex-col gap-1">
          {dailies.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-3">
              <span className="num">{fmtDate(e.heldOn)}</span>
              <span className="num text-text-muted">{t.scrum.minutes(e.durationMinutes)}</span>
              {e.notes && <span className="text-text-muted">{e.notes}</span>}
            </li>
          ))}
        </ul>
      </section>

      <BurndownChart projectId={projectId} sprintId={sp.id} />

      {dialog === "daily" && <DailyDialog projectId={projectId} sprintId={sp.id} onWarnings={setWarnings} onClose={() => setDialog(null)} />}
      {dialog === "mid" && <MidSprintDialog projectId={projectId} sprintId={sp.id} onClose={() => setDialog(null)} />}
      {dialog === "cancel" && <CancelDialog projectId={projectId} sprintId={sp.id} onClose={() => setDialog(null)} />}
    </>
  );
}

function DailyDialog({ projectId, sprintId, onWarnings, onClose }: { projectId: string; sprintId: string; onWarnings: (w: string[]) => void; onClose: () => void }) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [ev, setEv] = useState(newEventForm("15"));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      api<{ warnings?: { code: string; message: string }[] }>("POST", `${scrumUrl(projectId)}/sprints/${sprintId}/dailies`, eventBody(ev)),
    );
    if (r.ok) {
      onWarnings(r.value.warnings?.map((w) => w.message) ?? []);
      toast(t.scrum.dailyDone);
      onClose();
    }
  }
  return (
    <Dialog open onClose={onClose} title={t.scrum.dailyTitle} width={460}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <EventFields form={ev} onChange={setEv} />
        {act.error && <BlockedPanel error={act.error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.scrum.cancel}</Button>
          <Button variant="primary" type="submit" disabled={act.busy}>
            {t.scrum.registerDaily}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** SCR-08: item no meio da sprint, só o PO, com o registro da renegociação. */
function MidSprintDialog({ projectId, sprintId, onClose }: { projectId: string; sprintId: string; onClose: () => void }) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const backlog = useBacklog(projectId);
  const [itemId, setItemId] = useState("");
  const [note, setNote] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/sprints/${sprintId}/items`, { backlogItemId: itemId, renegotiationNote: note }));
    if (r.ok) {
      toast(t.scrum.itemAdded);
      onClose();
    }
  }
  return (
    <Dialog open onClose={onClose} title={t.scrum.addMidTitle} description={t.scrum.addMidHint} width={500}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField
          label={t.scrum.chooseItem}
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          options={[{ value: "", label: t.scrum.chooseItem }, ...(backlog.data ?? []).filter((i) => i.status === "refined").map((i) => ({ value: i.id, label: `${i.code} · ${i.title}` }))]}
        />
        <TextAreaField label={t.scrum.renegotiation} value={note} onChange={(e) => setNote(e.target.value)} />
        {act.error && <BlockedPanel error={act.error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.scrum.cancel}</Button>
          <Button variant="primary" type="submit" disabled={act.busy || !itemId}>
            {t.scrum.add}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** SCR-07: só o PO cancela, com motivo. A recusa do servidor aparece aqui. */
function CancelDialog({ projectId, sprintId, onClose }: { projectId: string; sprintId: string; onClose: () => void }) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [reason, setReason] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/sprints/${sprintId}/cancel`, { reason }));
    if (r.ok) {
      toast(t.scrum.sprintCancelled);
      onClose();
    }
  }
  return (
    <Dialog open onClose={onClose} title={t.scrum.cancelTitle} description={t.scrum.cancelHint} width={480}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextAreaField label={t.scrum.cancelReason} value={reason} onChange={(e) => setReason(e.target.value)} />
        {act.error && <BlockedPanel error={act.error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.scrum.close}</Button>
          <Button variant="danger" type="submit" disabled={act.busy}>
            {t.scrum.cancelConfirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
