import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { ISSUE_PRIORITIES, ISSUE_PRIORITY_LABELS, RISK_STATUSES, RISK_STATUS_LABELS, RISK_STRATEGIES, RISK_STRATEGY_LABELS, type IssuePriority, type ProjectType, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { useRefreshGov, useRisks, type GovOrder, type Risk } from "../../lib/governance";
import { useCanEditPlan } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";
import { WarningPanel } from "../WarningPanel";
import { GutCell, GutDialog, OrderToggle } from "./GutDialog";

const dateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const SCORES = ["1", "2", "3", "4", "5"].map((v) => ({ value: v, label: v }));

export function RisksTab({ projectId, projectType }: { projectId: string; projectType: ProjectType }) {
  const [order, setOrder] = useState<GovOrder>("default");
  const q = useRisks(projectId, order);
  const refresh = useRefreshGov(projectId);
  const toast = useToast();
  const canEditPlan = useCanEditPlan(projectId);
  // A revisão (TRD-03) só existe no Tradicional e no Híbrido; quem pode, o servidor decide.
  const hasBaseline = projectType === "traditional" || projectType === "hybrid";
  const canReview = canEditPlan && hasBaseline;
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [editing, setEditing] = useState<Risk | "new" | null>(null);
  const [gutFor, setGutFor] = useState<Risk | null>(null);

  async function review() {
    try {
      await api("POST", `/api/projects/${projectId}/risks/review`);
      setError(null);
      toast(t.trad.risks.reviewed);
    } catch (e) {
      setError(asRuleError(e));
    }
    refresh();
  }

  const columns = useMemo<ColumnDef<Risk, unknown>[]>(
    () => [
      { header: t.trad.risks.code, accessorKey: "code", cell: (c) => <span className="num text-text-muted">{String(c.getValue())}</span> },
      {
        header: t.trad.risks.riskTitle,
        accessorKey: "title",
        cell: (c) => (
          <span className="flex items-center gap-2">
            {c.row.original.title}
            {c.row.original.critical && <StatusPill tone="critical">{t.trad.risks.critical}</StatusPill>}
          </span>
        ),
      },
      {
        header: () => <span className="block text-right">{t.trad.risks.probability.split(" ")[0]}</span>,
        accessorKey: "probability",
        cell: (c) => <span className="num block text-right">{String(c.getValue())}</span>,
      },
      {
        header: () => <span className="block text-right">{t.trad.risks.impact.split(" ")[0]}</span>,
        accessorKey: "impact",
        cell: (c) => <span className="num block text-right">{String(c.getValue())}</span>,
      },
      { header: () => <span className="block text-right">{t.trad.risks.score}</span>, accessorKey: "score", cell: (c) => <span className="num block text-right font-medium">{String(c.getValue())}</span> },
      {
        header: t.trad.risks.strategy,
        accessorKey: "strategy",
        cell: (c) => (c.row.original.strategy ? RISK_STRATEGY_LABELS[c.row.original.strategy] : <span className="text-text-muted">—</span>),
      },
      {
        header: t.trad.risks.owner,
        accessorKey: "ownerName",
        cell: (c) => c.row.original.ownerName ?? <span className="text-text-muted">{t.trad.risks.noOwner}</span>,
      },
      { header: () => <span className="block text-right">{t.gov.gut.column}</span>, id: "gut", cell: (c) => <GutCell gut={c.row.original.gut} /> },
      { header: t.trad.risks.status, accessorKey: "status", cell: (c) => RISK_STATUS_LABELS[c.row.original.status] },
      {
        header: t.gov.risks.linkedIssues,
        id: "linkedIssues",
        cell: (c) =>
          c.row.original.linkedIssues.length ? (
            <span className="num">{c.row.original.linkedIssues.map((i) => i.code).join(" · ")}</span>
          ) : (
            <span className="text-text-muted">—</span>
          ),
      },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setGutFor(c.row.original)} aria-label={`${t.gov.gut.action}: ${c.row.original.code}`}>
              {t.gov.gut.action}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)} aria-label={`${t.trad.risks.edit}: ${c.row.original.code}`}>
              {t.common.edit}
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  const d = q.data;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.trad.risks.title}</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <OrderToggle value={order} onChange={setOrder} />
          {canReview && <Button onClick={() => void review()}>{t.trad.risks.review}</Button>}
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {t.trad.risks.add}
          </Button>
        </div>
      </div>
      <p className="m-0 text-caption text-text-muted">{hasBaseline ? t.trad.risks.hint : t.gov.risks.hint}</p>
      {/* Revisão de riscos (TRD-03) só existe no Tradicional e no Híbrido. */}
      {d && hasBaseline && (
        <p className="m-0 text-label text-text-muted" data-testid="risk-review">
          {d.lastReview ? t.trad.risks.lastReview(d.lastReview.reviewedByName ?? "—", dateTime(d.lastReview.reviewedAt)) : t.trad.risks.neverReviewed}
        </p>
      )}
      {hasBaseline && d?.reviewNeeded && <WarningPanel messages={[t.trad.risks.reviewNeeded]} />}
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {d && <DataGrid data={d.risks} columns={columns} empty={t.trad.risks.empty} />}
      {gutFor && (
        <GutDialog
          projectId={projectId}
          entityType="risk"
          entityId={gutFor.id}
          label={`${gutFor.code} · ${gutFor.title}`}
          gut={gutFor.gut}
          onClose={() => setGutFor(null)}
          onSaved={() => {
            toast(t.gov.gut.saved);
            refresh();
          }}
        />
      )}
      {editing && (
        <RiskDialog
          projectId={projectId}
          risk={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast(t.trad.risks.saved);
            setError(null);
            refresh();
          }}
        />
      )}
    </>
  );
}

function RiskDialog({ projectId, risk, onClose, onSaved }: { projectId: string; risk: Risk | null; onClose: () => void; onSaved: () => void }) {
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [f, setF] = useState({
    title: risk?.title ?? "",
    description: risk?.description ?? "",
    category: risk?.category ?? "",
    probability: String(risk?.probability ?? 3),
    impact: String(risk?.impact ?? 3),
    strategy: risk?.strategy ?? "",
    responsePlan: risk?.responsePlan ?? "",
    trigger: risk?.trigger ?? "",
    ownerPersonId: risk?.ownerPersonId ?? "",
    dueDate: risk?.dueDate ?? "",
    status: risk?.status ?? "identified",
    transferredTo: risk?.transferredTo ?? "",
  });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [occurred, setOccurred] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  function submit(e: FormEvent) {
    e.preventDefault();
    // Mudar para "Ocorrido" cria uma issue (FER-01): pede os dados dela antes de gravar.
    if (f.status === "occurred" && risk?.status !== "occurred") setOccurred(true);
    else void save();
  }

  async function save(occurrenceIssue?: OccurrenceIssue): Promise<RuleErrorBody | null> {
    const body = {
      title: f.title,
      description: f.description || null,
      category: f.category || null,
      probability: Number(f.probability),
      impact: Number(f.impact),
      strategy: f.strategy || null,
      responsePlan: f.responsePlan || null,
      trigger: f.trigger || null,
      ownerPersonId: f.ownerPersonId || null,
      dueDate: f.dueDate || null,
      status: f.status,
      transferredTo: f.status === "transferred" ? f.transferredTo || null : null,
      ...(occurrenceIssue ? { occurrenceIssue } : {}),
    };
    try {
      if (risk) await api("PATCH", `/api/projects/${projectId}/risks/${risk.id}`, body);
      else await api("POST", `/api/projects/${projectId}/risks`, body);
      onSaved();
      onClose();
      return null;
    } catch (err) {
      const re = asRuleError(err);
      if (!occurrenceIssue) setError(re);
      return re;
    }
  }

  return (
    <Dialog open onClose={onClose} title={risk ? t.trad.risks.edit : t.trad.risks.add} description={risk ? `${risk.code} · ${t.trad.risks.score} ${risk.score}` : undefined} width={640}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.trad.risks.riskTitle} value={f.title} onChange={set("title")} required autoFocus />
        <TextAreaField label={t.trad.risks.description} value={f.description} onChange={set("description")} />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <SelectField label={t.trad.risks.probability} value={f.probability} onChange={set("probability")} options={SCORES} />
          <SelectField label={t.trad.risks.impact} value={f.impact} onChange={set("impact")} options={SCORES} />
          <TextField label={t.trad.risks.category} value={f.category} onChange={set("category")} className="col-span-2" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            label={t.trad.risks.strategy}
            value={f.strategy}
            onChange={set("strategy")}
            options={[{ value: "", label: t.trad.risks.noStrategy }, ...RISK_STRATEGIES.map((s) => ({ value: s, label: RISK_STRATEGY_LABELS[s] }))]}
          />
          <SelectField label={t.trad.risks.status} value={f.status} onChange={set("status")} options={RISK_STATUSES.map((s) => ({ value: s, label: RISK_STATUS_LABELS[s] }))} />
        </div>
        {f.status === "transferred" && <TextField label={t.trad.risks.transferredTo} value={f.transferredTo} onChange={set("transferredTo")} required />}
        <TextAreaField label={t.trad.risks.responsePlan} value={f.responsePlan} onChange={set("responsePlan")} />
        <TextField label={t.trad.risks.trigger} value={f.trigger} onChange={set("trigger")} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            label={t.trad.risks.owner}
            value={f.ownerPersonId}
            onChange={set("ownerPersonId")}
            options={[{ value: "", label: t.trad.risks.noOwner }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
          <TextField label={t.trad.risks.dueDate} type="date" value={f.dueDate} onChange={set("dueDate")} />
        </div>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.common.save}
          </Button>
        </div>
      </form>
      {occurred && (
        <OccurredDialog
          risk={risk}
          title={f.title}
          ownerPersonId={f.ownerPersonId}
          dueDate={f.dueDate}
          persons={persons.data ?? []}
          onClose={() => setOccurred(false)}
          onConfirm={save}
        />
      )}
    </Dialog>
  );
}

interface OccurrenceIssue {
  title: string;
  description?: string;
  priority: IssuePriority;
  ownerPersonId?: string;
  dueDate?: string;
}

/** FER-01: risco ocorrido vira issue. Os dados vêm do risco; a recusa (TRD-13/FER-01) aparece aqui. */
function OccurredDialog({
  risk,
  title,
  ownerPersonId,
  dueDate,
  persons,
  onClose,
  onConfirm,
}: {
  risk: Risk | null;
  title: string;
  ownerPersonId: string;
  dueDate: string;
  persons: Person[];
  onClose: () => void;
  onConfirm: (issue: OccurrenceIssue) => Promise<RuleErrorBody | null>;
}) {
  const [f, setF] = useState({
    title,
    description: "",
    priority: (risk?.critical ? "critical" : "high") as IssuePriority,
    ownerPersonId,
    dueDate,
  });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    const re = await onConfirm({
      title: f.title,
      ...(f.description ? { description: f.description } : {}),
      priority: f.priority,
      ...(f.ownerPersonId ? { ownerPersonId: f.ownerPersonId } : {}),
      ...(f.dueDate ? { dueDate: f.dueDate } : {}),
    });
    setBusy(false);
    if (re) setError(re);
  }

  return (
    <Dialog open onClose={onClose} title={t.gov.risks.occurredTitle} description={t.gov.risks.occurredHint} width={560}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.gov.risks.issueTitle} value={f.title} onChange={set("title")} required autoFocus />
        <TextAreaField label={t.gov.risks.issueDescription} value={f.description} onChange={set("description")} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SelectField
            label={t.gov.risks.issuePriority}
            value={f.priority}
            onChange={set("priority")}
            options={ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] }))}
          />
          <SelectField
            label={t.gov.risks.issueOwner}
            value={f.ownerPersonId}
            onChange={set("ownerPersonId")}
            options={[{ value: "", label: t.trad.issues.noOwner }, ...persons.map((p) => ({ value: p.id, label: p.name }))]}
          />
          <TextField label={t.gov.risks.issueDue} type="date" value={f.dueDate} onChange={set("dueDate")} />
        </div>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {t.gov.risks.confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
