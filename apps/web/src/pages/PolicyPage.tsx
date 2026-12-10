import { useEffect, useState } from "react";
import { ADHERENCE_ITEM_LABELS, ADHERENCE_ITEMS, type AdherenceWeights, type RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { useAdherenceWeights, useSaveAdherenceWeights } from "../lib/health";
import { useSetWipPolicy, useWipPolicy } from "../lib/ops";
import { asRuleError } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { TextField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

export function PolicyPage() {
  const weights = useAdherenceWeights();
  const save = useSaveAdherenceWeights();
  const toast = useToast();
  const [form, setForm] = useState<Record<string, string>>({});
  const [error, setError] = useState<RuleErrorBody | null>(null);

  useEffect(() => {
    if (weights.data) setForm(Object.fromEntries(ADHERENCE_ITEMS.map((k) => [k, String(weights.data[k])])));
  }, [weights.data]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const body: Partial<AdherenceWeights> = {};
    for (const k of ADHERENCE_ITEMS) {
      const v = Number(form[k]);
      if (weights.data && v !== weights.data[k]) body[k] = v;
    }
    try {
      await save.mutateAsync(body);
      toast(t.policyPage.saved);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <>
      <PageHeader title={t.policyPage.title} subtitle={t.policyPage.subtitle} />
      {weights.error && <BlockedPanel error={asRuleError(weights.error)} />}
      <form onSubmit={submit} className="bg-surface border border-border rounded-lg px-5 py-5 flex flex-col gap-4 max-w-[560px]">
        <p className="m-0 text-text-muted">{t.policyPage.explain}</p>
        {ADHERENCE_ITEMS.map((k) => (
          <TextField
            key={k}
            label={ADHERENCE_ITEM_LABELS[k]}
            hint={t.policyPage.weightHint}
            type="number"
            min={0}
            max={100}
            step={1}
            inputMode="numeric"
            value={form[k] ?? ""}
            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            className="[&_input]:num [&_input]:w-28"
          />
        ))}
        {error && <BlockedPanel error={error} />}
        <div>
          <Button type="submit" variant="primary" disabled={save.isPending || !weights.data}>
            {t.policyPage.save}
          </Button>
        </div>
      </form>
      <WipPolicy />
    </>
  );
}

/** Fatia 11: WIP obrigatório em todos os Quadros Operacionais (OPS-02). */
function WipPolicy() {
  const wip = useWipPolicy();
  const save = useSetWipPolicy();
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  return (
    <section className="bg-surface border border-border rounded-lg px-5 py-5 flex flex-col gap-3 max-w-[560px]" aria-label={t.ops.policyWip}>
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          className="mt-0.5 accent-[var(--accent)]"
          checked={wip.data?.enforced ?? false}
          disabled={!wip.data || save.isPending}
          onChange={async (e) => {
            setError(null);
            try {
              await save.mutateAsync(e.target.checked);
              toast(t.policyPage.saved);
            } catch (err) {
              setError(asRuleError(err));
            }
          }}
        />
        <span className="flex flex-col gap-0.5">
          <span className="text-label">{t.ops.policyWip}</span>
          <span className="text-caption text-text-muted">{t.ops.policyWipHint}</span>
        </span>
      </label>
      {error && <BlockedPanel error={error} />}
    </section>
  );
}
