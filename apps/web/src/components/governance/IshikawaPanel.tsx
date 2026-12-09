import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { ISHIKAWA_CATEGORIES, ISHIKAWA_CATEGORY_LABELS, type IshikawaCategory, type ProjectType, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { useIshikawa, useLinkableTasks, useRefreshGov, type Ishikawa, type IshikawaCause } from "../../lib/governance";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { StatusPill } from "../StatusPill";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { useToast } from "../Toast";

const MAX_WHYS = 5;

/** Painel da análise de causa raiz (Ishikawa 6M + 5 porquês). Só coleta e exibe; a recusa FER-03 vem do servidor. */
export function IshikawaPanel({
  projectId,
  projectType,
  ishikawaId,
  onClose,
}: {
  projectId: string;
  projectType: ProjectType;
  ishikawaId: string;
  onClose: () => void;
}) {
  const q = useIshikawa(projectId, ishikawaId);
  const d = q.data;
  return (
    <Dialog open onClose={onClose} title={t.gov.ishikawa.title} description={d ? `${d.issueCode} · ${d.issueTitle}` : undefined} width={920}>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {!d && !q.error && <p className="m-0 text-text-muted">{t.common.loading}</p>}
      {d && <IshikawaForm key={d.id + d.status} projectId={projectId} projectType={projectType} data={d} onClose={onClose} />}
    </Dialog>
  );
}

function IshikawaForm({ projectId, projectType, data, onClose }: { projectId: string; projectType: ProjectType; data: Ishikawa; onClose: () => void }) {
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const tasks = useLinkableTasks(projectId, projectType);
  const refresh = useRefreshGov(projectId);
  const toast = useToast();
  const readOnly = data.status === "closed";
  const [f, setF] = useState({
    problem: data.problem,
    confirmedCause: data.confirmedCause ?? "",
    actionDescription: data.actionDescription ?? "",
    actionOwnerPersonId: data.actionOwnerPersonId ?? "",
    actionDueDate: data.actionDueDate ?? "",
    actionTaskId: data.actionTaskId ?? "",
  });
  const [causes, setCauses] = useState<IshikawaCause[]>(data.causes);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const patchCause = (i: number, fn: (c: IshikawaCause) => IshikawaCause) => setCauses(causes.map((c, j) => (j === i ? fn(c) : c)));

  async function save(): Promise<boolean> {
    try {
      await api("PATCH", `/api/projects/${projectId}/ishikawa/${data.id}`, {
        problem: f.problem,
        causes: causes
          .filter((c) => c.text.trim())
          .map((c) => ({ category: c.category, text: c.text.trim(), whys: c.whys.map((w) => w.trim()).filter(Boolean) })),
        confirmedCause: f.confirmedCause || null,
        actionDescription: f.actionDescription || null,
        actionOwnerPersonId: f.actionOwnerPersonId || null,
        actionDueDate: f.actionDueDate || null,
        actionTaskId: projectType === "scrum" ? null : f.actionTaskId || null,
      });
      setError(null);
      return true;
    } catch (e) {
      setError(asRuleError(e));
      return false;
    }
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    if (await save()) {
      toast(t.gov.ishikawa.saved);
      refresh();
    }
    setBusy(false);
  }

  async function onClosure() {
    setBusy(true);
    try {
      if (await save()) {
        await api("POST", `/api/projects/${projectId}/ishikawa/${data.id}/close`);
        toast(t.gov.ishikawa.closedToast);
        refresh();
        onClose();
      }
    } catch (e) {
      setError(asRuleError(e));
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSave} className="flex flex-col gap-4">
      {readOnly && (
        <div className="flex items-center gap-2.5">
          <StatusPill tone="good">{t.gov.ishikawa.closedPill}</StatusPill>
          <span className="text-caption text-text-muted">{t.gov.ishikawa.readOnly}</span>
        </div>
      )}
      <TextAreaField label={t.gov.ishikawa.problem} value={f.problem} onChange={set("problem")} readOnly={readOnly} required />

      <section aria-label={t.gov.ishikawa.causesTitle} className="flex flex-col gap-3">
        <h3 className="m-0 text-body font-semibold">{t.gov.ishikawa.causesTitle}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {ISHIKAWA_CATEGORIES.map((cat) => (
            <CategoryBox
              key={cat}
              category={cat}
              causes={causes}
              readOnly={readOnly}
              onChange={patchCause}
              onAdd={() => setCauses([...causes, { category: cat, text: "", whys: [] }])}
              onRemove={(i) => setCauses(causes.filter((_, j) => j !== i))}
            />
          ))}
        </div>
      </section>

      <TextAreaField label={t.gov.ishikawa.confirmedCause} value={f.confirmedCause} onChange={set("confirmedCause")} readOnly={readOnly} />
      <TextAreaField label={t.gov.ishikawa.action} value={f.actionDescription} onChange={set("actionDescription")} readOnly={readOnly} />
      <div className={`grid grid-cols-1 gap-3 ${projectType === "scrum" ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
        <SelectField
          label={t.gov.ishikawa.actionOwner}
          value={f.actionOwnerPersonId}
          onChange={set("actionOwnerPersonId")}
          disabled={readOnly}
          options={[{ value: "", label: t.gov.ishikawa.noOwner }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
        />
        <TextField label={t.gov.ishikawa.actionDue} type="date" value={f.actionDueDate} onChange={set("actionDueDate")} readOnly={readOnly} />
        {projectType !== "scrum" && (
          <SelectField
            label={t.gov.ishikawa.actionTask}
            value={f.actionTaskId}
            onChange={set("actionTaskId")}
            disabled={readOnly}
            options={[
              { value: "", label: t.gov.ishikawa.noTask },
              ...tasks.map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` })),
              // tarefa já vinculada que saiu da lista (ex.: cancelada) continua visível
              ...(data.actionTaskId && !tasks.some((x) => x.id === data.actionTaskId)
                ? [{ value: data.actionTaskId, label: data.actionTaskCode ?? data.actionTaskId }]
                : []),
            ]}
          />
        )}
      </div>

      {error && <BlockedPanel error={error} />}
      <div className="flex justify-end gap-2.5">
        <Button onClick={onClose}>{t.common.close}</Button>
        {!readOnly && (
          <>
            <Button type="submit" disabled={busy}>
              {t.gov.ishikawa.save}
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void onClosure()}>
              {t.gov.ishikawa.close}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}

function CategoryBox({
  category,
  causes,
  readOnly,
  onChange,
  onAdd,
  onRemove,
}: {
  category: IshikawaCategory;
  causes: IshikawaCause[];
  readOnly: boolean;
  onChange: (index: number, fn: (c: IshikawaCause) => IshikawaCause) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}) {
  const mine = causes.map((c, i) => ({ c, i })).filter((x) => x.c.category === category);
  const label = ISHIKAWA_CATEGORY_LABELS[category];
  return (
    <fieldset className="m-0 p-3 border border-border rounded-lg bg-surface flex flex-col gap-2.5 min-w-0">
      <legend className="px-1.5 text-label font-medium">{label}</legend>
      {mine.length === 0 && <span className="text-caption text-text-muted">{t.gov.ishikawa.noCauses}</span>}
      {mine.map(({ c, i }) => (
        <div key={i} className="flex flex-col gap-1.5 pb-2.5 border-b border-border last:border-b-0 last:pb-0">
          <div className="flex items-end gap-1.5">
            <TextField
              className="flex-1"
              label={`${t.gov.ishikawa.causeText} (${label})`}
              value={c.text}
              readOnly={readOnly}
              onChange={(e) => onChange(i, (x) => ({ ...x, text: e.target.value }))}
            />
            {!readOnly && (
              <Button size="sm" variant="ghost" onClick={() => onRemove(i)} aria-label={`${t.gov.ishikawa.removeCause} (${label})`}>
                <X size={16} strokeWidth={1.5} aria-hidden />
              </Button>
            )}
          </div>
          <div className="flex flex-col gap-1.5 pl-3 border-l border-border">
            {c.whys.map((w, k) => (
              <TextField
                key={k}
                label={`${t.gov.ishikawa.whyN(k + 1)} (${label})`}
                value={w}
                readOnly={readOnly}
                onChange={(e) => onChange(i, (x) => ({ ...x, whys: x.whys.map((y, m) => (m === k ? e.target.value : y)) }))}
              />
            ))}
            {!readOnly && c.whys.length < MAX_WHYS && (
              <Button size="sm" variant="ghost" className="w-fit" onClick={() => onChange(i, (x) => ({ ...x, whys: [...x.whys, ""] }))}>
                <Plus size={16} strokeWidth={1.5} aria-hidden />
                {t.gov.ishikawa.addWhy}
              </Button>
            )}
          </div>
        </div>
      ))}
      {!readOnly && (
        <Button size="sm" className="w-fit" onClick={onAdd} aria-label={`${t.gov.ishikawa.addCause} (${label})`}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t.gov.ishikawa.addCause}
        </Button>
      )}
    </fieldset>
  );
}
