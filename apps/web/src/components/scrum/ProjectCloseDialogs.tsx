import { useState } from "react";
import type { RuleErrorBody } from "@sprezza/shared";
import { useCancelScrumProject, useCloseScrumProject } from "../../lib/portfolio";
import { asRuleError } from "../../lib/format";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { TextAreaField } from "../TextField";
import { useToast } from "../Toast";

const c = t.scrumClose;

/** Encerrar o projeto Scrum. Com Product Goal ativo, pergunta o resultado; o servidor valida tudo. */
export function CloseProjectDialog({ projectId, hasGoal, onClose }: { projectId: string; hasGoal: boolean; onClose: () => void }) {
  const close = useCloseScrumProject(projectId);
  const toast = useToast();
  const [outcome, setOutcome] = useState<"achieved" | "abandoned">("achieved");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await close.mutateAsync(hasGoal ? { goalOutcome: outcome } : {});
      toast(c.closedToast);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={c.closeTitle} description={c.closeDescription}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {hasGoal && (
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
            <legend className="text-label mb-1">{c.goalQuestion}</legend>
            {(["achieved", "abandoned"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="goal-outcome" value={k} checked={outcome === k} onChange={() => setOutcome(k)} className="accent-accent" />
                {k === "achieved" ? c.achieved : c.abandoned}
              </label>
            ))}
          </fieldset>
        )}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{c.back}</Button>
          <Button type="submit" variant="primary" disabled={close.isPending}>
            {c.closeSubmit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Cancelar o projeto Scrum com justificativa. O mínimo de caracteres é do servidor. */
export function CancelProjectDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const cancel = useCancelScrumProject(projectId);
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await cancel.mutateAsync(reason);
      toast(c.cancelledToast);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={c.cancelTitle} description={c.cancelDescription}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextAreaField label={c.reason} value={reason} onChange={(e) => setReason(e.target.value)} required />
        <span className="text-caption text-text-muted -mt-2">{c.reasonHint}</span>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{c.back}</Button>
          <Button type="submit" variant="danger" disabled={cancel.isPending}>
            {c.cancelSubmit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
