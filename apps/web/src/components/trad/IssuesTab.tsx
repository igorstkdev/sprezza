import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import {
  ISSUE_KINDS,
  ISSUE_KIND_LABELS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  type RuleErrorBody,
} from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtDate } from "../../lib/format";
import { useIssues, useRefreshTrad, useRisks, useSchedule, type Issue } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";

const PRIORITY_TONE = { low: "neutral", medium: "accent", high: "warn", critical: "critical" } as const;

export function IssuesTab({ projectId }: { projectId: string }) {
  const q = useIssues(projectId);
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const [editing, setEditing] = useState<Issue | "new" | null>(null);

  const columns = useMemo<ColumnDef<Issue, unknown>[]>(
    () => [
      { header: t.trad.issues.code, accessorKey: "code", cell: (c) => <span className="num text-text-muted">{String(c.getValue())}</span> },
      {
        header: t.trad.issues.issueTitle,
        accessorKey: "title",
        cell: (c) => (
          <span className="flex items-center gap-2">
            {c.row.original.title}
            {c.row.original.kind === "impediment" && <StatusPill>{ISSUE_KIND_LABELS.impediment}</StatusPill>}
          </span>
        ),
      },
      {
        header: t.trad.issues.priority,
        accessorKey: "priority",
        cell: (c) => <StatusPill tone={PRIORITY_TONE[c.row.original.priority]}>{ISSUE_PRIORITY_LABELS[c.row.original.priority]}</StatusPill>,
      },
      { header: t.trad.issues.status, accessorKey: "status", cell: (c) => ISSUE_STATUS_LABELS[c.row.original.status] },
      { header: t.trad.issues.owner, accessorKey: "ownerName", cell: (c) => c.row.original.ownerName ?? <span className="text-text-muted">{t.trad.issues.noOwner}</span> },
      { header: t.trad.issues.dueDate, accessorKey: "dueDate", cell: (c) => <span className="num">{c.row.original.dueDate ? fmtDate(c.row.original.dueDate) : "—"}</span> },
      {
        header: t.trad.issues.link,
        id: "link",
        cell: (c) => {
          const links = [c.row.original.riskCode, c.row.original.taskCode].filter(Boolean);
          return links.length ? <span className="num">{links.join(" · ")}</span> : <span className="text-text-muted">—</span>;
        },
      },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => (
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)} aria-label={`${t.trad.issues.edit}: ${c.row.original.code}`}>
              {t.common.edit}
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.trad.issues.title}</h2>
        <Button variant="primary" onClick={() => setEditing("new")}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t.trad.issues.add}
        </Button>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.trad.issues.hint}</p>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.trad.issues.empty} />}
      {editing && (
        <IssueDialog
          projectId={projectId}
          issue={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast(t.trad.issues.saved);
            refresh();
          }}
        />
      )}
    </>
  );
}

function IssueDialog({ projectId, issue, onClose, onSaved }: { projectId: string; issue: Issue | null; onClose: () => void; onSaved: () => void }) {
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const risks = useRisks(projectId);
  const schedule = useSchedule(projectId);
  const [f, setF] = useState({
    title: issue?.title ?? "",
    kind: issue?.kind ?? "issue",
    description: issue?.description ?? "",
    priority: issue?.priority ?? "medium",
    status: issue?.status ?? "open",
    ownerPersonId: issue?.ownerPersonId ?? "",
    dueDate: issue?.dueDate ?? "",
    impact: issue?.impact ?? "",
    resolution: issue?.resolution ?? "",
    category: issue?.category ?? "",
    riskId: issue?.riskId ?? "",
    taskId: issue?.taskId ?? "",
    transferredTo: issue?.transferredTo ?? "",
  });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      title: f.title,
      kind: f.kind,
      description: f.description || null,
      priority: f.priority,
      status: f.status,
      ownerPersonId: f.ownerPersonId || null,
      dueDate: f.dueDate || null,
      impact: f.impact || null,
      resolution: f.resolution || null,
      category: f.category || null,
      riskId: f.riskId || null,
      taskId: f.taskId || null,
      transferredTo: f.status === "transferred" ? f.transferredTo || null : null,
    };
    try {
      if (issue) await api("PATCH", `/api/projects/${projectId}/issues/${issue.id}`, body);
      else await api("POST", `/api/projects/${projectId}/issues`, body);
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={issue ? t.trad.issues.edit : t.trad.issues.add} description={issue?.code} width={640}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.trad.issues.issueTitle} value={f.title} onChange={set("title")} required autoFocus />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SelectField label={t.trad.issues.kind} value={f.kind} onChange={set("kind")} options={ISSUE_KINDS.map((k) => ({ value: k, label: ISSUE_KIND_LABELS[k] }))} />
          <SelectField label={t.trad.issues.priority} value={f.priority} onChange={set("priority")} options={ISSUE_PRIORITIES.map((k) => ({ value: k, label: ISSUE_PRIORITY_LABELS[k] }))} />
          <SelectField label={t.trad.issues.status} value={f.status} onChange={set("status")} options={ISSUE_STATUSES.map((k) => ({ value: k, label: ISSUE_STATUS_LABELS[k] }))} />
        </div>
        {f.status === "transferred" && <TextField label={t.trad.issues.transferredTo} value={f.transferredTo} onChange={set("transferredTo")} required />}
        <TextAreaField label={t.trad.issues.description} value={f.description} onChange={set("description")} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            label={t.trad.issues.owner}
            value={f.ownerPersonId}
            onChange={set("ownerPersonId")}
            options={[{ value: "", label: t.trad.issues.noOwner }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
          <TextField label={t.trad.issues.dueDate} type="date" value={f.dueDate} onChange={set("dueDate")} />
        </div>
        <TextAreaField label={t.trad.issues.impact} value={f.impact} onChange={set("impact")} />
        <TextAreaField label={t.trad.issues.resolution} value={f.resolution} onChange={set("resolution")} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <TextField label={t.trad.issues.category} value={f.category} onChange={set("category")} />
          <SelectField
            label={t.trad.issues.risk}
            value={f.riskId}
            onChange={set("riskId")}
            options={[{ value: "", label: t.trad.issues.noLink }, ...(risks.data?.risks ?? []).map((r) => ({ value: r.id, label: `${r.code} · ${r.title}` }))]}
          />
          <SelectField
            label={t.trad.issues.task}
            value={f.taskId}
            onChange={set("taskId")}
            options={[
              { value: "", label: t.trad.issues.noLink },
              ...(schedule.data?.tasks ?? []).filter((x) => x.status !== "cancelled").map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` })),
            ]}
          />
        </div>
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
