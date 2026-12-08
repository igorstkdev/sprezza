import { useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { SPRINT_EVENT_KIND_LABELS } from "@sprezza/shared";
import { api } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { scrumUrl, useScrumAction, type Impediment, type SprintDetail } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";
import { EventFields, cardCls, eventBody, newEventForm, type SprintViewProps } from "./sprint-shared";

type EventResult = { warnings?: { code: string; message: string }[] };

function OpenImpediments({ items }: { items: Impediment[] }) {
  return (
    <section className={cardCls} aria-label={t.scrum.openImpediments}>
      <h3 className="m-0 text-card-title">{t.scrum.openImpediments}</h3>
      {items.length === 0 && <span className="text-text-muted">{t.scrum.noOpenImpediments}</span>}
      <ul className="m-0 pl-5 flex flex-col gap-1">
        {items.map((i) => (
          <li key={i.id}>
            <span className="num text-text-muted">{i.code}</span> {i.title}
          </li>
        ))}
      </ul>
    </section>
  );
}

const dataText = (d: Record<string, unknown> | null | undefined, k: string) => (typeof d?.[k] === "string" ? (d[k] as string) : "");

/** Review: itens Feitos apresentados, feedback e ajustes no backlog. Só o SM registra; o servidor decide. */
export function ReviewView({ projectId, detail, setWarnings }: SprintViewProps) {
  const sp = detail.sprint;
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [ev, setEv] = useState(newEventForm());
  const [presented, setPresented] = useState<string[]>([]);
  const [feedback, setFeedback] = useState("");
  const [adjustments, setAdjustments] = useState("");
  const done = detail.items.filter((i) => i.status === "done");
  const review = detail.events.find((e) => e.kind === "review");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(
      () =>
        api<EventResult>("POST", `${scrumUrl(projectId)}/sprints/${sp.id}/review`, {
          ...eventBody(ev),
          presentedItemIds: presented,
          feedback,
          backlogAdjustments: adjustments,
        }),
      (v) => v.warnings,
    );
    if (r.ok) {
      setWarnings(r.value.warnings?.map((w) => w.message) ?? []);
      toast(t.scrum.reviewDone);
    }
  }
  async function openRetro() {
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/sprints/${sp.id}/retro/open`));
    if (r.ok) toast(t.scrum.retroOpened);
  }

  return (
    <>
      {act.error && <BlockedPanel error={act.error} />}
      {review ? (
        <section className={cardCls} aria-label={t.scrum.reviewTitle} data-testid="review-summary">
          <h3 className="m-0 text-card-title">{t.scrum.reviewRegistered}</h3>
          <EventLine kind="review" heldOn={review.heldOn} minutes={review.durationMinutes} />
          <Field label={t.scrum.feedback} value={dataText(review.data, "feedback")} />
          <Field label={t.scrum.adjustments} value={dataText(review.data, "backlogAdjustments")} />
        </section>
      ) : (
        <form onSubmit={submit} className={cardCls} aria-label={t.scrum.reviewTitle}>
          <h3 className="m-0 text-card-title">{t.scrum.reviewTitle}</h3>
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-1">
            <legend className="p-0 mb-1 text-label">{t.scrum.presented}</legend>
            {done.length === 0 && <span className="text-text-muted">{t.scrum.noDoneItems}</span>}
            {done.map((i) => (
              <label key={i.id} className="flex items-center gap-3 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--accent)]"
                  checked={presented.includes(i.id)}
                  onChange={(e) => setPresented((p) => (e.target.checked ? [...p, i.id] : p.filter((x) => x !== i.id)))}
                />
                <span className="num text-text-muted">{i.code}</span>
                {i.title}
              </label>
            ))}
          </fieldset>
          <TextAreaField label={t.scrum.feedback} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <TextAreaField label={t.scrum.adjustments} value={adjustments} onChange={(e) => setAdjustments(e.target.value)} />
          <EventFields form={ev} onChange={setEv} />
          <div className="flex justify-end">
            <Button variant="primary" type="submit" disabled={act.busy}>
              {t.scrum.registerReview}
            </Button>
          </div>
        </form>
      )}
      <OpenImpediments items={detail.openImpediments} />
      <div className="flex justify-end">
        <Button variant="primary" disabled={act.busy} onClick={() => void openRetro()}>
          {t.scrum.openRetro}
        </Button>
      </div>
    </>
  );
}

/** Retro: o que funcionou, o que melhorar e ações de melhoria com responsável. */
export function RetroView({ projectId, overview, detail, setWarnings }: SprintViewProps) {
  const sp = detail.sprint;
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [ev, setEv] = useState(newEventForm());
  const [wentWell, setWentWell] = useState("");
  const [toImprove, setToImprove] = useState("");
  const [actions, setActions] = useState<{ description: string; ownerPersonId: string }[]>([{ description: "", ownerPersonId: "" }]);
  const retro = detail.events.find((e) => e.kind === "retro");
  const people = [overview.productOwner, overview.scrumMaster, ...overview.developers].filter((x): x is NonNullable<typeof x> => !!x);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      api<EventResult>("POST", `${scrumUrl(projectId)}/sprints/${sp.id}/retro`, {
        ...eventBody(ev),
        wentWell,
        toImprove,
        actions: actions.filter((a) => a.description.trim()).map((a) => ({ description: a.description, ownerPersonId: a.ownerPersonId || null })),
      }),
    );
    if (r.ok) {
      setWarnings(r.value.warnings?.map((w) => w.message) ?? []);
      toast(t.scrum.retroDone);
    }
  }
  async function close() {
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/sprints/${sp.id}/close`));
    if (r.ok) toast(t.scrum.sprintClosed);
  }
  const setAction = (i: number, patch: Partial<(typeof actions)[number]>) => setActions((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <>
      {act.error && <BlockedPanel error={act.error} />}
      {retro ? (
        <section className={cardCls} aria-label={t.scrum.retroTitle} data-testid="retro-summary">
          <h3 className="m-0 text-card-title">{t.scrum.retroDone}</h3>
          <EventLine kind="retro" heldOn={retro.heldOn} minutes={retro.durationMinutes} />
          <Field label={t.scrum.wentWell} value={dataText(retro.data, "wentWell")} />
          <Field label={t.scrum.toImprove} value={dataText(retro.data, "toImprove")} />
          <RetroActions actions={detail.retroActions} />
        </section>
      ) : (
        <form onSubmit={submit} className={cardCls} aria-label={t.scrum.retroTitle}>
          <h3 className="m-0 text-card-title">{t.scrum.retroTitle}</h3>
          <TextAreaField label={t.scrum.wentWell} value={wentWell} onChange={(e) => setWentWell(e.target.value)} />
          <TextAreaField label={t.scrum.toImprove} value={toImprove} onChange={(e) => setToImprove(e.target.value)} />
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
            <legend className="p-0 mb-1 text-label">{t.scrum.improvementActions}</legend>
            {actions.map((a, i) => (
              <div key={i} className="grid grid-cols-[1fr_220px_auto] items-end gap-3">
                <TextField label={`${t.scrum.actionDescription} ${i + 1}`} value={a.description} onChange={(e) => setAction(i, { description: e.target.value })} />
                <SelectField
                  label={`${t.scrum.actionOwner} ${i + 1}`}
                  value={a.ownerPersonId}
                  onChange={(e) => setAction(i, { ownerPersonId: e.target.value })}
                  options={[{ value: "", label: t.scrum.choosePerson }, ...people.map((p) => ({ value: p.personId, label: p.name }))]}
                />
                <Button size="sm" variant="ghost" aria-label={`${t.scrum.removeAction} ${i + 1}`} disabled={actions.length === 1} onClick={() => setActions((xs) => xs.filter((_, j) => j !== i))}>
                  <X size={16} strokeWidth={1.5} aria-hidden />
                </Button>
              </div>
            ))}
            <div>
              <Button size="sm" onClick={() => setActions((xs) => [...xs, { description: "", ownerPersonId: "" }])}>
                <Plus size={16} strokeWidth={1.5} aria-hidden />
                {t.scrum.addAction}
              </Button>
            </div>
          </fieldset>
          <EventFields form={ev} onChange={setEv} />
          <div className="flex justify-end">
            <Button variant="primary" type="submit" disabled={act.busy}>
              {t.scrum.registerRetro}
            </Button>
          </div>
        </form>
      )}
      <div className="flex justify-end">
        <Button variant="primary" disabled={act.busy} onClick={() => void close()}>
          {t.scrum.closeSprint}
        </Button>
      </div>
    </>
  );
}

function EventLine({ kind, heldOn, minutes }: { kind: keyof typeof SPRINT_EVENT_KIND_LABELS; heldOn: string; minutes: number }) {
  return (
    <p className="m-0 text-label text-text-muted">
      {SPRINT_EVENT_KIND_LABELS[kind]} · <span className="num">{fmtDate(heldOn)}</span> · <span className="num">{t.scrum.minutes(minutes)}</span>
    </p>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="flex flex-col">
      <span className="text-caption text-text-muted">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function RetroActions({ actions }: { actions: SprintDetail["retroActions"] }) {
  if (actions.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-text-muted">{t.scrum.improvementActions}</span>
      <ul className="m-0 pl-5 flex flex-col gap-0.5">
        {actions.map((a) => (
          <li key={a.id}>
            {a.description} <span className="text-text-muted">({a.ownerName ?? "—"})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Sprint encerrada ou cancelada: resumo somente leitura. */
export function SummaryView({ detail }: SprintViewProps) {
  const sp = detail.sprint;
  return (
    <>
      {sp.state === "cancelled" && (
        <section className="bg-critical-soft border border-critical rounded-lg px-4.5 py-4 flex flex-col gap-1" data-testid="cancel-reason">
          <span className="font-semibold text-critical">{t.scrum.cancelledBy}</span>
          <span>{sp.cancelReason}</span>
        </section>
      )}
      <section className={cardCls} aria-label={t.scrum.events}>
        <h3 className="m-0 text-card-title">{t.scrum.events}</h3>
        {detail.events.length === 0 && <span className="text-text-muted">{t.scrum.noEvents}</span>}
        <ul className="m-0 p-0 list-none flex flex-col gap-1">
          {detail.events.map((e) => (
            <li key={e.id}>
              <EventLine kind={e.kind} heldOn={e.heldOn} minutes={e.durationMinutes} />
            </li>
          ))}
        </ul>
      </section>
      <section className={cardCls} aria-label={t.scrum.sprintItems}>
        <h3 className="m-0 text-card-title">{t.scrum.sprintItems}</h3>
        {detail.items.length === 0 && <span className="text-text-muted">{t.scrum.noItems}</span>}
        <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
          {detail.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3">
              <span className="num text-text-muted">{i.code}</span>
              <span>{i.title}</span>
              {i.outcome ? (
                <StatusPill tone={i.outcome === "done" ? "good" : "warn"}>{t.scrum.outcomes[i.outcome]}</StatusPill>
              ) : (
                <StatusPill>{t.scrum.noOutcome}</StatusPill>
              )}
              {i.addedMidSprint && <StatusPill tone="warn">{t.scrum.midSprint}</StatusPill>}
            </li>
          ))}
        </ul>
      </section>
      {detail.retroActions.length > 0 && (
        <section className={cardCls}>
          <RetroActions actions={detail.retroActions} />
        </section>
      )}
    </>
  );
}
