import { useMemo, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { CR_STATUS_LABELS, type CrStatus, type ProjectPhase, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtBRL, fmtDate, fmtNum } from "../../lib/format";
import { useBaseline, useChangeRequests, useRefreshTrad, type BaselineItem, type BaselineVersion, type ChangeRequest, type CrOp } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";
import { CrEditor } from "./CrEditor";

const dateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const CR_TONE: Record<CrStatus, "neutral" | "accent" | "good" | "critical"> = { draft: "neutral", submitted: "accent", approved: "good", rejected: "critical" };

export function BaselineTab({ projectId, phase, presetNodeId }: { projectId: string; phase: ProjectPhase; presetNodeId?: string | null }) {
  const baseline = useBaseline(projectId);
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const b = baseline.data;

  async function approve() {
    setBusy(true);
    try {
      await api("POST", `/api/projects/${projectId}/baseline/approve`);
      setError(null);
      toast(t.trad.baseline.approved);
    } catch (e) {
      setError(asRuleError(e));
    } finally {
      setBusy(false);
    }
    refresh();
  }

  return (
    <>
      <h2 className="m-0 text-subtitle">{t.trad.baseline.title}</h2>
      {error && <BlockedPanel error={error} />}
      {baseline.error && <BlockedPanel error={asRuleError(baseline.error)} />}
      {b && b.versions.length === 0 && (
        <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={t.trad.baseline.none}>
          <p className="m-0">{t.trad.baseline.none}</p>
          {phase === "planning" && b.missing.length > 0 && (
            <div className="bg-warn-soft border border-border rounded-lg px-4 py-3 flex flex-col gap-3" data-testid="baseline-missing">
              <span className="text-label font-semibold text-warn">{t.trad.baseline.missingTitle}</span>
              {b.missing.map((m) => (
                <div key={m.code} className="flex flex-col gap-1">
                  <ul className="m-0 pl-5 list-disc flex flex-col gap-1">
                    {m.items.map((it) => (
                      <li key={it}>{it}</li>
                    ))}
                  </ul>
                  <span className="text-caption text-text-muted">{t.blocked.rule(m.code)}</span>
                </div>
              ))}
            </div>
          )}
          {phase === "planning" && b.missing.length === 0 && <p className="m-0 text-text-muted">{t.trad.baseline.ready}</p>}
          {phase === "planning" && b.missing.length > 0 && <p className="m-0 text-text-muted">{t.trad.baseline.notReady}</p>}
          {b.canApprove && (
            <div>
              <Button variant="primary" disabled={busy} onClick={() => void approve()}>
                {t.trad.baseline.approve}
              </Button>
            </div>
          )}
        </section>
      )}
      {b && b.versions.length > 0 && <Versions key={b.versions.length} versions={b.versions} />}
      <ChangeRequests projectId={projectId} hasBaseline={!!b && b.versions.length > 0} presetNodeId={presetNodeId} />
    </>
  );
}

// ---------------------------------------------------------------- versões e comparação

function Versions({ versions }: { versions: BaselineVersion[] }) {
  const last = versions[versions.length - 1]!;
  const prev = versions.length > 1 ? versions[versions.length - 2]! : null;
  const [from, setFrom] = useState(prev?.id ?? "");
  const [to, setTo] = useState(last.id);
  const [onlyDiff, setOnlyDiff] = useState(true);
  const a = versions.find((v) => v.id === from);
  const b = versions.find((v) => v.id === to);
  const opts = versions.map((v) => ({ value: v.id, label: t.trad.baseline.versionLabel(v.version) }));
  const th = "text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border";
  const td = "px-3 py-1.5 text-label border-b border-border group-last:border-b-0";

  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-card-title">{t.trad.baseline.versions}</h3>
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="w-full border-separate border-spacing-0" aria-label={t.trad.baseline.versions}>
            <thead>
              <tr>
                <th className={th}>{t.trad.baseline.version}</th>
                <th className={th}>{t.trad.baseline.origin}</th>
                <th className={th}>{t.trad.baseline.approvedAt}</th>
                <th className={th}>{t.trad.baseline.approvedBy}</th>
                <th className={`${th} text-right`}>{t.trad.baseline.bac}</th>
                <th className={th}>{t.trad.baseline.finish}</th>
              </tr>
            </thead>
            <tbody>
              {[...versions].reverse().map((v) => (
                <tr key={v.id} className="group" data-testid="baseline-version">
                  <td className={`${td} num font-medium`}>{t.trad.baseline.versionLabel(v.version)}</td>
                  <td className={td}>{v.changeRequestCode ?? t.trad.baseline.originInitial}</td>
                  <td className={`${td} num`}>{dateTime(v.approvedAt)}</td>
                  <td className={td}>{v.approvedByName ?? "—"}</td>
                  <td className={`${td} num text-right`}>{fmtBRL(v.bac)}</td>
                  <td className={`${td} num`}>{v.plannedFinish ? fmtDate(v.plannedFinish) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-card-title">{t.trad.baseline.compare}</h3>
        {versions.length < 2 ? (
          <p className="m-0 text-text-muted">{t.trad.baseline.compareNeedTwo}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-4">
              <SelectField label={t.trad.baseline.compareA} value={from} onChange={(e) => setFrom(e.target.value)} options={opts} />
              <SelectField label={t.trad.baseline.compareB} value={to} onChange={(e) => setTo(e.target.value)} options={opts} />
              <label className="flex items-center gap-2 h-10 text-label cursor-pointer">
                <input type="checkbox" className="accent-[var(--accent)]" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />
                {t.trad.baseline.onlyDiff}
              </label>
            </div>
            {a && b && <Compare a={a} b={b} onlyDiff={onlyDiff} />}
          </>
        )}
      </section>
    </>
  );
}

type Row = { key: string; code: string; name: string; a: BaselineItem | null; b: BaselineItem | null };
const keyOf = (i: BaselineItem) => (i.taskId ? `t:${i.taskId}` : `w:${i.wbsNodeId}`);

function Compare({ a, b, onlyDiff }: { a: BaselineVersion; b: BaselineVersion; onlyDiff: boolean }) {
  const rows = useMemo<Row[]>(() => {
    const ma = new Map(a.items.map((i) => [keyOf(i), i]));
    const mb = new Map(b.items.map((i) => [keyOf(i), i]));
    const keys = [...new Set([...b.items.map(keyOf), ...a.items.map(keyOf)])];
    return keys
      .map((k) => {
        const x = ma.get(k) ?? null;
        const y = mb.get(k) ?? null;
        const ref = (y ?? x)!;
        return { key: k, code: ref.code, name: ref.name, a: x, b: y };
      })
      .sort((p, q) => p.code.localeCompare(q.code, "pt-BR", { numeric: true }));
  }, [a, b]);

  const same = (x: string | null | undefined, y: string | null | undefined, num = false) => (num ? Number(x ?? 0) === Number(y ?? 0) : (x ?? "") === (y ?? ""));
  const changed = (r: Row) =>
    !r.a || !r.b || !same(r.a.plannedStart, r.b.plannedStart) || !same(r.a.plannedFinish, r.b.plannedFinish) || !same(r.a.plannedCost, r.b.plannedCost, true) || !same(r.a.plannedHours, r.b.plannedHours, true);
  const shown = onlyDiff ? rows.filter(changed) : rows;
  const th = "text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border";
  const td = "px-3 py-1.5 text-label border-b border-border group-last:border-b-0 align-top";

  function cell(x: string | null | undefined, y: string | null | undefined, fmt: (v: string) => string, num = false) {
    const f = (v: string | null | undefined) => (v == null || v === "" ? "—" : fmt(v));
    if (same(x, y, num)) return <span className="num">{f(y ?? x)}</span>;
    return (
      <span className="num inline-flex flex-wrap items-center gap-x-1.5 px-1.5 py-0.5 rounded-sm bg-warn-soft text-warn font-medium" data-diff="true">
        <span className="line-through opacity-80">{f(x)}</span>
        <span aria-hidden>→</span>
        <span>{f(y)}</span>
      </span>
    );
  }

  return (
    <div className="bg-surface border border-border rounded-lg overflow-x-auto">
      <table className="w-full border-separate border-spacing-0" aria-label={t.trad.baseline.compare}>
        <thead>
          <tr>
            <th className={th}>{t.trad.baseline.item}</th>
            <th className={th}>{t.trad.baseline.start}</th>
            <th className={th}>{t.trad.baseline.finish}</th>
            <th className={`${th} text-right`}>{t.trad.baseline.hours}</th>
            <th className={`${th} text-right`}>{t.trad.baseline.cost}</th>
            <th className={th}> </th>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr>
              <td colSpan={6} className="px-3 py-6 text-center text-text-muted">
                {t.trad.baseline.noDiff}
              </td>
            </tr>
          )}
          {shown.map((r) => (
            <tr key={r.key} className="group" data-testid="compare-row">
              <td className={td}>
                <span className="num text-text-muted mr-2">{r.code}</span>
                {r.name}
              </td>
              <td className={td}>{cell(r.a?.plannedStart, r.b?.plannedStart, fmtDate)}</td>
              <td className={td}>{cell(r.a?.plannedFinish, r.b?.plannedFinish, fmtDate)}</td>
              <td className={`${td} text-right`}>{cell(r.a?.plannedHours, r.b?.plannedHours, (v) => fmtNum(v), true)}</td>
              <td className={`${td} text-right`}>{cell(r.a?.plannedCost, r.b?.plannedCost, fmtBRL, true)}</td>
              <td className={td}>
                {!r.a && <StatusPill tone="accent">{t.trad.baseline.added}</StatusPill>}
                {!r.b && <StatusPill tone="warn">{t.trad.baseline.removed}</StatusPill>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- change requests

function ChangeRequests({ projectId, hasBaseline, presetNodeId }: { projectId: string; hasBaseline: boolean; presetNodeId?: string | null }) {
  const q = useChangeRequests(projectId);
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [preset, setPreset] = useState(presetNodeId ?? null);
  const [editing, setEditing] = useState<ChangeRequest | "new" | null>(presetNodeId ? "new" : null);
  const [deciding, setDeciding] = useState<{ cr: ChangeRequest; kind: "approve" | "reject" } | null>(null);

  async function submit(cr: ChangeRequest) {
    try {
      await api("POST", `/api/projects/${projectId}/change-requests/${cr.id}/submit`);
      setError(null);
      toast(t.trad.cr.submitted);
    } catch (e) {
      setError(asRuleError(e));
    }
    refresh();
  }

  return (
    <section className="flex flex-col gap-3" aria-label={t.trad.cr.title}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="m-0 text-card-title">{t.trad.cr.title}</h3>
        {hasBaseline && (
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {t.trad.cr.new}
          </Button>
        )}
      </div>
      <p className="m-0 text-caption text-text-muted">{hasBaseline ? t.trad.cr.hint : t.trad.cr.needBaseline}</p>
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && q.data.length === 0 && hasBaseline && (
        <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg">{t.trad.cr.empty}</p>
      )}
      {(q.data ?? []).map((cr) => (
        <CrCard key={cr.id} cr={cr} onEdit={() => setEditing(cr)} onSubmit={() => void submit(cr)} onDecide={(kind) => setDeciding({ cr, kind })} />
      ))}
      {editing && (
        <CrEditor
          projectId={projectId}
          cr={editing === "new" ? null : editing}
          initialOps={editing === "new" && preset ? [{ op: "set_execution_mode", wbsNodeId: preset, mode: "agile" }] : undefined}
          onClose={() => {
            setEditing(null);
            setPreset(null);
          }}
          onSaved={() => {
            toast(t.trad.cr.saved);
            setError(null);
            refresh();
          }}
        />
      )}
      {deciding && (
        <DecisionDialog
          projectId={projectId}
          cr={deciding.cr}
          kind={deciding.kind}
          onClose={() => setDeciding(null)}
          onDone={() => {
            toast(t.trad.cr.decided);
            setError(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

function describeOp(op: CrOp): string {
  const l = t.trad.cr.opLabels[op.op] ?? op.op;
  if ("name" in op && op.name) return `${l}: ${op.name}`;
  return l;
}

function CrCard({ cr, onEdit, onSubmit, onDecide }: { cr: ChangeRequest; onEdit: () => void; onSubmit: () => void; onDecide: (k: "approve" | "reject") => void }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" data-testid="cr-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="num text-text-muted">{cr.code}</span>
        <h4 className="m-0 text-card-title grow">{cr.title}</h4>
        <StatusPill tone={CR_TONE[cr.status]}>{CR_STATUS_LABELS[cr.status]}</StatusPill>
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-1 text-label">
        <span>
          <span className="text-text-muted">{t.trad.cr.impact}: </span>
          <span className="num">{t.trad.cr.impactDays(cr.impactDays)}</span>
          <span className="text-text-muted"> · </span>
          <span className="num">{fmtBRL(cr.impactCost)}</span>
        </span>
        {cr.requestedByName && (
          <span>
            <span className="text-text-muted">{t.trad.cr.requestedBy}: </span>
            {cr.requestedByName}
          </span>
        )}
        {cr.decidedAt && (
          <span className="text-text-muted">
            {CR_STATUS_LABELS[cr.status]} {t.trad.cr.decidedBy(cr.decidedByName ?? "—", dateTime(cr.decidedAt))}
          </span>
        )}
        {cr.baselineVersion != null && <span>{t.trad.cr.baselineGenerated(cr.baselineVersion)}</span>}
      </div>
      {cr.status === "submitted" && cr.needsSponsor && (
        <p className="m-0 text-label text-warn font-medium" data-testid="cr-sponsor">
          {t.trad.cr.needsSponsor}
        </p>
      )}
      {cr.decisionNote && (
        <p className="m-0 text-label">
          <span className="text-text-muted">{t.trad.cr.decisionNote}: </span>
          {cr.decisionNote}
        </p>
      )}
      {open && (
        <div className="flex flex-col gap-2 text-label border-t border-border pt-3">
          <p className="m-0">{cr.description}</p>
          <p className="m-0">
            <span className="text-text-muted">{t.trad.cr.justification}: </span>
            {cr.justification}
          </p>
          {cr.alternatives && (
            <p className="m-0">
              <span className="text-text-muted">{t.trad.cr.alternatives}: </span>
              {cr.alternatives}
            </p>
          )}
          <ol className="m-0 pl-5 flex flex-col gap-0.5">
            {cr.operations.map((op, i) => (
              <li key={i}>{describeOp(op)}</li>
            ))}
          </ol>
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? t.trad.cr.hideDetail : t.trad.cr.detail}
        </Button>
        <div className="flex flex-wrap gap-2">
          {cr.status === "draft" && (
            <>
              <Button size="sm" onClick={onEdit}>
                {t.common.edit}
              </Button>
              <Button size="sm" variant="primary" onClick={onSubmit}>
                {t.trad.cr.submit}
              </Button>
            </>
          )}
          {cr.canDecide && (
            <>
              <Button size="sm" variant="danger" onClick={() => onDecide("reject")}>
                {t.trad.cr.reject}
              </Button>
              <Button size="sm" variant="primary" onClick={() => onDecide("approve")}>
                {t.trad.cr.approve}
              </Button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

function DecisionDialog({ projectId, cr, kind, onClose, onDone }: { projectId: string; cr: ChangeRequest; kind: "approve" | "reject"; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("POST", `/api/projects/${projectId}/change-requests/${cr.id}/${kind}`, { note });
      onDone();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }
  return (
    <Dialog open onClose={onClose} title={kind === "approve" ? t.trad.cr.approveTitle : t.trad.cr.rejectTitle} description={`${cr.code} · ${cr.title}`}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {cr.needsSponsor && <p className="m-0 text-label text-warn font-medium">{t.trad.cr.needsSponsor}</p>}
        <p className="m-0 text-label text-text-muted">
          {t.trad.cr.impact}: <span className="num text-text">{t.trad.cr.impactDays(cr.impactDays)} · {fmtBRL(cr.impactCost)}</span>
        </p>
        <TextAreaField label={t.trad.cr.noteLabel} value={note} onChange={(e) => setNote(e.target.value)} required autoFocus />
        <span className="text-caption text-text-muted -mt-2">{t.trad.cr.noteHint}</span>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant={kind === "approve" ? "primary" : "danger"} type="submit">
            {kind === "approve" ? t.trad.cr.confirmApprove : t.trad.cr.confirmReject}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
