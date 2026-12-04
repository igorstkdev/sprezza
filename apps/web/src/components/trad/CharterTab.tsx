import { useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { PROJECT_PHASE_LABELS, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtBRL, fmtDate } from "../../lib/format";
import { useCanEditPlan, useCharter, useRefreshTrad, type Charter, type Milestone } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { StatusPill } from "../StatusPill";
import { TextAreaField, TextField } from "../TextField";
import { useToast } from "../Toast";

type TextKey = "objective" | "justification" | "macroScope" | "outOfScope" | "assumptions" | "constraints" | "keyStakeholders" | "successCriteria";
const TEXT_FIELDS: TextKey[] = ["objective", "justification", "macroScope", "outOfScope", "assumptions", "constraints", "keyStakeholders", "successCriteria"];

export function CharterTab({ projectId }: { projectId: string }) {
  const q = useCharter(projectId);
  if (q.error) return <BlockedPanel error={asRuleError(q.error)} />;
  if (!q.data) return <span className="text-text-muted">{t.common.loading}</span>;
  // A chave remonta o formulário quando o servidor devolve outro conteúdo (salvar, aprovar).
  return <CharterForm key={JSON.stringify(q.data)} projectId={projectId} charter={q.data} />;
}

function CharterForm({ projectId, charter }: { projectId: string; charter: Charter }) {
  const toast = useToast();
  const refresh = useRefreshTrad(projectId);
  const [text, setText] = useState<Record<TextKey, string>>(() =>
    Object.fromEntries(TEXT_FIELDS.map((k) => [k, charter[k] ?? ""])) as Record<TextKey, string>,
  );
  const [milestones, setMilestones] = useState<Milestone[]>(charter.keyMilestones ?? []);
  const [budget, setBudget] = useState(charter.estimatedBudget == null ? "" : String(Number(charter.estimatedBudget)).replace(".", ","));
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);

  const canPlan = useCanEditPlan(projectId);
  const approved = charter.approvedAt != null;
  const editable = charter.canEdit && !approved;
  const phase = charter.phase ?? "initiation";
  const next = phase === "initiation" ? "planning" : phase === "planning" ? "execution" : null;

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      setError(null);
      toast(done);
      refresh();
    } catch (e) {
      setError(asRuleError(e));
      refresh();
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const n = budget.trim() === "" ? null : Number(budget.replace(/\./g, "").replace(",", "."));
    void run(
      () =>
        api("PATCH", `/api/projects/${projectId}/charter`, {
          ...text,
          keyMilestones: milestones,
          estimatedBudget: n != null && Number.isFinite(n) ? n : null,
        }),
      t.trad.charter.saved,
    );
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.trad.charter.title}</h2>
        <div className="flex items-center gap-3">
          {approved ? (
            <StatusPill tone="good">{t.trad.charter.approvedBy(charter.approvedByName ?? "—", fmtDate(charter.approvedAt))}</StatusPill>
          ) : (
            <StatusPill tone={charter.missing.length === 0 ? "accent" : "warn"}>{PROJECT_PHASE_LABELS[phase]}</StatusPill>
          )}
        </div>
      </div>

      {approved && <p className="m-0 text-text-muted">{t.trad.charter.approvedReadOnly}</p>}
      {!approved && !charter.canEdit && <p className="m-0 text-text-muted">{t.trad.charter.readOnlyNotice}</p>}

      {!approved && charter.missing.length > 0 && (
        <div className="bg-warn-soft border border-border rounded-lg px-4 py-3 flex flex-col gap-1.5">
          <span className="text-label font-semibold text-warn">{t.trad.charter.missingTitle}</span>
          <ul className="m-0 pl-5 list-disc sm:columns-2 gap-x-8">
            {charter.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-surface border border-border rounded-lg p-5 grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-4">
        {TEXT_FIELDS.slice(0, 2).map((k) => (
          <TextAreaField key={k} label={t.trad.charter[k]} value={text[k]} readOnly={!editable} onChange={(e) => setText({ ...text, [k]: e.target.value })} />
        ))}
        {TEXT_FIELDS.slice(2).map((k) => (
          <TextAreaField key={k} label={t.trad.charter[k]} value={text[k]} readOnly={!editable} onChange={(e) => setText({ ...text, [k]: e.target.value })} />
        ))}

        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2 lg:col-span-2">
          <legend className="p-0 mb-1 text-label">{t.trad.charter.keyMilestones}</legend>
          {milestones.length === 0 && <span className="text-text-muted">{t.trad.charter.noMilestones}</span>}
          {milestones.map((m, i) => (
            <div key={i} className="flex items-end gap-3">
              <TextField
                className="grow"
                label={t.trad.charter.milestoneName}
                value={m.name}
                readOnly={!editable}
                required
                onChange={(e) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              />
              <TextField
                label={t.trad.charter.milestoneDate}
                type="date"
                value={m.date}
                readOnly={!editable}
                required
                onChange={(e) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))}
              />
              {editable && (
                <Button size="md" variant="ghost" aria-label={t.trad.charter.removeMilestone} onClick={() => setMilestones(milestones.filter((_, j) => j !== i))}>
                  <X size={16} strokeWidth={1.5} aria-hidden />
                </Button>
              )}
            </div>
          ))}
          {editable && (
            <Button size="sm" className="w-fit" onClick={() => setMilestones([...milestones, { name: "", date: "" }])}>
              <Plus size={16} strokeWidth={1.5} aria-hidden />
              {t.trad.charter.addMilestone}
            </Button>
          )}
        </fieldset>

        <div className="max-w-xs">
          {editable ? (
            <TextField
              label={t.trad.charter.estimatedBudget}
              inputMode="decimal"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="[&_input]:font-mono [&_input]:tabular-nums [&_input]:text-right"
            />
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="text-label">{t.trad.charter.estimatedBudget}</span>
              <span className="num h-10 flex items-center">{charter.estimatedBudget == null ? "—" : fmtBRL(charter.estimatedBudget)}</span>
            </div>
          )}
        </div>
      </div>

      {error && <BlockedPanel error={error} />}

      <div className="flex flex-wrap gap-2.5 justify-end">
        {editable && (
          <Button type="submit" disabled={busy}>
            {t.trad.charter.saveDraft}
          </Button>
        )}
        {charter.canApprove && (
          <Button variant="primary" disabled={busy} onClick={() => void run(() => api("POST", `/api/projects/${projectId}/charter/approve`), t.trad.charter.approved)}>
            {t.trad.charter.approve}
          </Button>
        )}
        {next && canPlan && (
          <Button
            variant={approved ? "primary" : "secondary"}
            disabled={busy}
            onClick={() => void run(() => api("POST", `/api/projects/${projectId}/phase/advance`), t.trad.charter.advanced)}
          >
            {t.trad.charter.advanceTo(PROJECT_PHASE_LABELS[next])}
          </Button>
        )}
      </div>
    </form>
  );
}
