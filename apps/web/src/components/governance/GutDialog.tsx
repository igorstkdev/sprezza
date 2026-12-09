import { useState, type FormEvent } from "react";
import type { GutEntity, RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import type { Gut, GovOrder } from "../../lib/governance";
import { t } from "../../i18n/pt-BR";
import { BlockedPanel } from "../BlockedPanel";
import { Button } from "../Button";
import { Dialog } from "../Dialog";
import { SelectField } from "../TextField";

const SCORES = ["1", "2", "3", "4", "5"].map((v) => ({ value: v, label: v }));

/** Valor da lista: sempre o que o servidor calculou. */
export function GutCell({ gut }: { gut: Gut | null }) {
  return gut ? (
    <span className="num block text-right font-medium" title={`G${gut.gravity} × U${gut.urgency} × T${gut.trend}`}>
      {gut.score}
    </span>
  ) : (
    <span className="block text-right text-text-muted">—</span>
  );
}

/** Alternador de ordem da lista: Prioridade (padrão) ou GUT. */
export function OrderToggle({ value, onChange }: { value: GovOrder; onChange: (v: GovOrder) => void }) {
  return (
    <div role="group" aria-label={t.gov.gut.order} className="inline-flex items-center gap-2">
      <span className="text-label text-text-muted">{t.gov.gut.order}</span>
      <div className="inline-flex rounded-md border border-border-strong overflow-hidden">
        {(["default", "gut"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            onClick={() => onChange(k)}
            className="h-8 px-3 text-label bg-surface text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:bg-surface-muted aria-pressed:bg-accent-soft aria-pressed:text-accent aria-pressed:font-medium"
          >
            {k === "gut" ? t.gov.gut.orderGut : t.gov.gut.orderDefault}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Matriz GUT: três notas de 1 a 5. O produto G×U×T aqui é só prévia; o valor oficial vem do servidor. */
export function GutDialog({
  projectId,
  entityType,
  entityId,
  label,
  gut,
  onClose,
  onSaved,
}: {
  projectId: string;
  entityType: GutEntity;
  entityId: string;
  label: string;
  gut: Gut | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({ gravity: String(gut?.gravity ?? 3), urgency: String(gut?.urgency ?? 3), trend: String(gut?.trend ?? 3) });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const preview = Number(f.gravity) * Number(f.urgency) * Number(f.trend);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("POST", `/api/projects/${projectId}/gut`, {
        entityType,
        entityId,
        gravity: Number(f.gravity),
        urgency: Number(f.urgency),
        trend: Number(f.trend),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.gov.gut.title} description={label} width={480}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="m-0 text-caption text-text-muted">{t.gov.gut.hint}</p>
        <div className="grid grid-cols-3 gap-3">
          <SelectField label={t.gov.gut.gravity} value={f.gravity} onChange={set("gravity")} options={SCORES} />
          <SelectField label={t.gov.gut.urgency} value={f.urgency} onChange={set("urgency")} options={SCORES} />
          <SelectField label={t.gov.gut.trend} value={f.trend} onChange={set("trend")} options={SCORES} />
        </div>
        <p className="m-0 num text-label text-text-muted" data-testid="gut-preview">
          {t.gov.gut.preview(preview)}
        </p>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.common.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
