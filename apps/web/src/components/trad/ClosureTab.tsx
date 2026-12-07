import { useState, type FormEvent } from "react";
import { Circle } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtDate } from "../../lib/format";
import { useClosure, useRefreshTrad, type ClosureData } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { StatusPill } from "../StatusPill";
import { TextAreaField } from "../TextField";
import { useToast } from "../Toast";

export function ClosureTab({ projectId }: { projectId: string }) {
  const q = useClosure(projectId);
  if (q.error) return <BlockedPanel error={asRuleError(q.error)} />;
  if (!q.data) return <span className="text-text-muted">{t.common.loading}</span>;
  return <ClosureForm key={JSON.stringify(q.data)} projectId={projectId} data={q.data} />;
}

function ClosureForm({ projectId, data }: { projectId: string; data: ClosureData }) {
  const toast = useToast();
  const refresh = useRefreshTrad(projectId);
  const [summary, setSummary] = useState(data.term.summary ?? "");
  const [results, setResults] = useState(data.term.resultsVsObjectives ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const approved = data.term.approvedAt != null;
  const editable = data.canEdit && !approved;

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      setError(null);
      toast(done);
    } catch (e) {
      setError(asRuleError(e));
    } finally {
      setBusy(false);
    }
    refresh();
  }

  function save(e: FormEvent) {
    e.preventDefault();
    void run(() => api("PATCH", `/api/projects/${projectId}/closure-term`, { summary, resultsVsObjectives: results }), t.trad.closure.saved);
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.trad.closure.title}</h2>
        {approved && <StatusPill tone="good">{t.trad.closure.approvedBy(data.term.approvedByName ?? "—", fmtDate(data.term.approvedAt))}</StatusPill>}
      </div>

      <div className="bg-surface border border-border rounded-lg px-4 py-3 flex flex-col gap-2">
        <span className="text-label font-semibold">{t.trad.closure.checklistTitle}</span>
        {data.missing.length === 0 ? (
          <span className="text-good">{t.trad.closure.allReady}</span>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {data.missing.map((m) => (
              <li key={m} className="flex items-start gap-2">
                <Circle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-warn" aria-label={t.trad.closure.pending} />
                <span>{m}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-surface border border-border rounded-lg p-5 flex flex-col gap-4">
        <h3 className="m-0 text-label font-semibold">{t.trad.closure.termTitle}</h3>
        {!editable && !approved && <p className="m-0 text-text-muted">{t.trad.closure.readOnly}</p>}
        <TextAreaField label={t.trad.closure.summary} value={summary} readOnly={!editable} onChange={(e) => setSummary(e.target.value)} />
        <TextAreaField label={t.trad.closure.results} value={results} readOnly={!editable} onChange={(e) => setResults(e.target.value)} />
      </div>

      {error && <BlockedPanel error={error} />}

      <div className="flex flex-wrap gap-2.5 justify-end">
        {editable && (
          <Button type="submit" disabled={busy}>
            {t.trad.closure.save}
          </Button>
        )}
        {data.canApprove && !approved && (
          <Button variant="primary" disabled={busy} onClick={() => void run(() => api("POST", `/api/projects/${projectId}/closure-term/approve`), t.trad.closure.approved)}>
            {t.trad.closure.approve}
          </Button>
        )}
      </div>
    </form>
  );
}
