import { useState } from "react";
import { ADHERENCE_ITEM_LABELS, ADHERENCE_ITEMS, ADHERENCE_WINDOW_DAYS, HEALTH_REASON_MIN } from "@sprezza/shared";
import type { RuleErrorBody } from "@sprezza/shared";
import { useSession } from "../lib/session";
import { asRuleError, fmtDate } from "../lib/format";
import { useAdherence, useDeclareHealth, useProjectHealth, useWithdrawHealth, type HealthLevel } from "../lib/health";
import { Button } from "./Button";
import { BlockedPanel } from "./BlockedPanel";
import { Dialog } from "./Dialog";
import { DataGrid } from "./DataGrid";
import { SelectField, TextAreaField } from "./TextField";
import { StatusPill } from "./StatusPill";
import { useToast } from "./Toast";
import { t } from "../i18n/pt-BR";

const tone = (l: HealthLevel) => (l === "green" ? "good" : l === "amber" ? "warn" : l === "red" ? "critical" : "neutral");

/** Saúde calculada × declarada e Índice de Aderência no cabeçalho. Só exibe e chama a API. */
export function HealthHeader({ projectId, projectType }: { projectId: string; projectType: string }) {
  const { session } = useSession();
  const health = useProjectHealth(projectId);
  const adherence = useAdherence(projectId);
  const [details, setDetails] = useState(false);
  const [adhOpen, setAdhOpen] = useState(false);
  const [declaring, setDeclaring] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const h = health.data;
  const a = adherence.data;
  const notViewer = session?.user.globalRole !== "viewer";

  const dimKeys = ["schedule", "cost", "sprint", "risks", "issues"] as const;
  const dimLabel = (k: (typeof dimKeys)[number]) => (k === "schedule" && projectType === "simple" ? t.health.dims.scheduleSimple : t.health.dims[k]);

  return (
    <div className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <div className="flex flex-col gap-1">
          <span className="text-caption text-text-muted">{t.health.computed}</span>
          {h ? <StatusPill tone={tone(h.computed.overall)}>{t.health.levels[h.computed.overall]}</StatusPill> : <span className="text-text-muted">{t.common.loading}</span>}
        </div>
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-caption text-text-muted">{t.health.declared}</span>
          {h?.declared ? (
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <StatusPill tone={tone(h.declared.level)}>{t.health.levels[h.declared.level]}</StatusPill>
                <span className="text-caption text-text-muted">{t.health.declaredBy(h.declared.byName, fmtDate(h.declared.at))}</span>
              </div>
              <span className="text-label max-w-[56ch]">{h.declared.reason}</span>
            </div>
          ) : (
            <span className="text-text-muted">{t.health.noDeclared}</span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-caption text-text-muted">{t.health.adherence}</span>
          {a ? (
            <button
              type="button"
              onClick={() => setAdhOpen(true)}
              className="num text-subtitle bg-transparent border-0 p-0 text-left cursor-pointer text-text hover:text-accent transition-colors duration-150"
            >
              {t.health.adherenceValue(Math.round(a.score))}
            </button>
          ) : (
            adherence.isSuccess && <span className="text-label text-text-muted">{t.health.adherencePending}</span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setDetails(true)} disabled={!h}>
            {t.health.details}
          </Button>
          {notViewer && (
            <>
              {h?.declared && (
                <Button size="sm" onClick={() => setWithdrawing(true)}>
                  {t.health.withdraw}
                </Button>
              )}
              <Button size="sm" onClick={() => setDeclaring(true)}>
                {t.health.declare}
              </Button>
            </>
          )}
        </div>
      </div>
      {error && <BlockedPanel error={error} />}

      <Dialog open={details} onClose={() => setDetails(false)} title={t.health.detailsTitle} description={h ? t.health.computedAt(fmtDate(h.computed.computedAt)) : undefined}>
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {h &&
            dimKeys
              .filter((k) => h.computed[k] !== "n_a")
              .map((k) => (
                <li key={k} className="flex items-center justify-between gap-4">
                  <span>{dimLabel(k)}</span>
                  <StatusPill tone={tone(h.computed[k])}>{t.health.levels[h.computed[k]]}</StatusPill>
                </li>
              ))}
        </ul>
        <div className="flex justify-end">
          <Button onClick={() => setDetails(false)}>{t.common.close}</Button>
        </div>
      </Dialog>

      <Dialog open={adhOpen} onClose={() => setAdhOpen(false)} title={t.health.adherenceTitle} description={t.health.adherenceWindow(ADHERENCE_WINDOW_DAYS)} width={640}>
        {a && (
          <>
            <DataGrid
              empty={t.health.noOccurrences}
              data={ADHERENCE_ITEMS.map((k) => ({ key: k, ...a.breakdown[k] }))}
              columns={[
                { header: t.health.colItem, accessorFn: (r) => ADHERENCE_ITEM_LABELS[r.key] },
                { header: t.health.colCount, accessorKey: "count", cell: (c) => <span className="num">{c.getValue() as number}</span> },
                { header: t.health.colWeight, accessorKey: "weight", cell: (c) => <span className="num">{c.getValue() as number}</span> },
                { header: t.health.colPoints, accessorKey: "points", cell: (c) => <span className="num">{c.getValue() as number}</span> },
              ]}
            />
            <p className="m-0 text-caption text-text-muted">{t.health.adherenceDate(fmtDate(a.computedAt))}</p>
          </>
        )}
        <div className="flex justify-end">
          <Button onClick={() => setAdhOpen(false)}>{t.common.close}</Button>
        </div>
      </Dialog>

      {withdrawing && <WithdrawDialog projectId={projectId} onClose={() => setWithdrawing(false)} onError={setError} />}
      {declaring && <DeclareDialog projectId={projectId} onClose={() => setDeclaring(false)} onError={setError} />}
    </div>
  );
}

function DeclareDialog({ projectId, onClose, onError }: { projectId: string; onClose: () => void; onError: (e: RuleErrorBody | null) => void }) {
  const toast = useToast();
  const declare = useDeclareHealth(projectId);
  const [level, setLevel] = useState("green");
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState<RuleErrorBody | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLocal(null);
    try {
      await declare.mutateAsync({ level, reason });
      onError(null);
      toast(t.health.declaredToast);
      onClose();
    } catch (err) {
      setLocal(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.health.dialogTitle} description={t.health.dialogDescription}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField
          label={t.health.level}
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          options={(["green", "amber", "red"] as const).map((k) => ({ value: k, label: t.health.levels[k]! }))}
        />
        <TextAreaField label={t.health.reason} value={reason} onChange={(e) => setReason(e.target.value)} required />
        <span className="text-caption text-text-muted -mt-2">{t.health.reasonHint.replace("15", String(HEALTH_REASON_MIN))}</span>
        {local && <BlockedPanel error={local} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={declare.isPending}>
            {t.health.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Retirar a declaração pede justificativa (decisão do Igor, 09/12/2026); quem valida é o servidor. */
function WithdrawDialog({ projectId, onClose, onError }: { projectId: string; onClose: () => void; onError: (e: RuleErrorBody | null) => void }) {
  const toast = useToast();
  const withdraw = useWithdrawHealth(projectId);
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState<RuleErrorBody | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLocal(null);
    try {
      await withdraw.mutateAsync(reason);
      onError(null);
      toast(t.health.withdrawnToast);
      onClose();
    } catch (err) {
      setLocal(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.health.withdrawTitle} description={t.health.withdrawDescription}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextAreaField label={t.health.reason} value={reason} onChange={(e) => setReason(e.target.value)} required />
        <span className="text-caption text-text-muted -mt-2">{t.health.reasonHint.replace("15", String(HEALTH_REASON_MIN))}</span>
        {local && <BlockedPanel error={local} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={withdraw.isPending}>
            {t.health.withdraw}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
