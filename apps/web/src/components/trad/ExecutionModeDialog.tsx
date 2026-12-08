import { useState, type FormEvent } from "react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import type { WbsNode } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { TextField } from "../TextField";

/** Troca o modo de execução de um pacote de trabalho (Híbrido). Só coleta; o servidor decide (HIB-01 etc.). */
export function ExecutionModeDialog({ projectId, node, onClose, onDone }: { projectId: string; node: WbsNode; onClose: () => void; onDone: () => void }) {
  const toAgile = node.executionMode !== "agile";
  const [duration, setDuration] = useState("");
  const [hours, setHours] = useState("");
  const [cost, setCost] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const n = (s: string) => Number(s.trim().replace(/\./g, "").replace(",", "."));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = toAgile
        ? {
            mode: "agile",
            durationDays: Number(duration),
            ...(hours.trim() ? { plannedHours: n(hours) } : {}),
            ...(cost.trim() ? { plannedCost: n(cost) } : {}),
          }
        : { mode: "predictive" };
      await api("POST", `/api/projects/${projectId}/wbs/${node.id}/execution-mode`, body);
      onDone();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t.trad.wbs.modeTitle}
      description={`${node.code} ${node.name} · ${toAgile ? t.trad.wbs.modeAgileHint : t.trad.wbs.modePredictiveHint}`}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" data-testid="execution-mode-dialog">
        {toAgile && (
          <>
            <TextField label={t.trad.wbs.modeDuration} type="number" min={1} step={1} value={duration} onChange={(e) => setDuration(e.target.value)} required autoFocus className="[&_input]:font-mono" />
            <TextField label={t.trad.wbs.modeHours} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} className="[&_input]:font-mono" />
            <TextField label={t.trad.wbs.modeCost} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className="[&_input]:font-mono" />
          </>
        )}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {t.trad.wbs.modeConfirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
