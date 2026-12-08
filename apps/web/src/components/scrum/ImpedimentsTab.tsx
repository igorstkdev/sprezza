import { useState, type FormEvent } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { ISSUE_PRIORITIES, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from "@sprezza/shared";
import { api } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { scrumUrl, useBacklog, useImpediments, useScrumAction, useSprints, type Impediment, type ScrumOverview } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";

const PRIORITY_TONE = { low: "neutral", medium: "accent", high: "warn", critical: "critical" } as const;
/** Situações que o Scrum aceita num impedimento (transferido não existe aqui). */
const STATUSES = ["open", "in_progress", "resolved", "closed"] as const;

export function ImpedimentsTab({ projectId, overview }: { projectId: string; overview: ScrumOverview }) {
  const q = useImpediments(projectId);
  const [editing, setEditing] = useState<Impediment | "new" | null>(null);

  const columns: ColumnDef<Impediment, unknown>[] = [
    { header: t.scrum.impCode, accessorKey: "code", cell: (c) => <span className="num text-text-muted">{c.row.original.code}</span> },
    { header: t.scrum.impName, accessorKey: "title" },
    {
      header: t.scrum.impPriority,
      accessorKey: "priority",
      cell: (c) => <StatusPill tone={PRIORITY_TONE[c.row.original.priority]}>{ISSUE_PRIORITY_LABELS[c.row.original.priority]}</StatusPill>,
    },
    { header: t.scrum.impStatus, accessorKey: "status", cell: (c) => ISSUE_STATUS_LABELS[c.row.original.status] },
    { header: t.scrum.impOwner, accessorKey: "ownerName", cell: (c) => c.row.original.ownerName ?? <span className="text-text-muted">{t.scrum.impNoOwner}</span> },
    { header: t.scrum.impDue, accessorKey: "dueDate", cell: (c) => <span className="num">{c.row.original.dueDate ? fmtDate(c.row.original.dueDate) : "—"}</span> },
    { header: t.scrum.impItem, id: "item", cell: (c) => <span className="num">{c.row.original.backlogItemCode ?? "—"}</span> },
    {
      header: () => <span className="sr-only">{t.common.actions}</span>,
      id: "actions",
      cell: (c) => (
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" aria-label={`${t.common.edit}: ${c.row.original.code}`} onClick={() => setEditing(c.row.original)}>
            {t.common.edit}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.scrum.impTitle}</h2>
        <Button variant="primary" onClick={() => setEditing("new")}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t.scrum.impNew}
        </Button>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.scrum.impHint}</p>
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.scrum.impEmpty} />}
      {editing && <ImpedimentDialog projectId={projectId} overview={overview} imp={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/** Registro e edição de impedimento. Crítico sem responsável ou prazo é recusado pelo servidor. */
export function ImpedimentDialog({
  projectId,
  overview,
  imp,
  onClose,
}: {
  projectId: string;
  overview: ScrumOverview;
  imp: Impediment | null;
  onClose: () => void;
}) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const sprints = useSprints(projectId);
  const backlog = useBacklog(projectId);
  const people = [overview.productOwner, overview.scrumMaster, ...overview.developers].filter((x): x is NonNullable<typeof x> => !!x);
  const [f, setF] = useState({
    title: imp?.title ?? "",
    description: imp?.description ?? "",
    priority: imp?.priority ?? "medium",
    status: imp?.status ?? "open",
    ownerPersonId: imp?.ownerPersonId ?? "",
    dueDate: imp?.dueDate ?? "",
    resolution: imp?.resolution ?? "",
    sprintId: imp?.sprintId ?? overview.openSprint?.id ?? "",
    backlogItemId: imp?.backlogItemId ?? "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      imp
        ? api("PATCH", `${scrumUrl(projectId)}/impediments/${imp.id}`, {
            title: f.title,
            description: f.description || null,
            priority: f.priority,
            status: f.status,
            ownerPersonId: f.ownerPersonId || null,
            dueDate: f.dueDate || null,
            resolution: f.resolution || null,
          })
        : api("POST", `${scrumUrl(projectId)}/impediments`, {
            title: f.title,
            description: f.description || null,
            priority: f.priority,
            ...(f.ownerPersonId ? { ownerPersonId: f.ownerPersonId } : {}),
            ...(f.dueDate ? { dueDate: f.dueDate } : {}),
            ...(f.sprintId ? { sprintId: f.sprintId } : {}),
            ...(f.backlogItemId ? { backlogItemId: f.backlogItemId } : {}),
          }),
    );
    if (r.ok) {
      toast(t.scrum.impSaved);
      onClose();
    }
  }

  return (
    <Dialog open onClose={onClose} title={imp ? t.scrum.impEdit : t.scrum.impNew} width={540}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.scrum.impName} value={f.title} onChange={set("title")} required />
        <TextAreaField label={t.scrum.itemDescription} value={f.description} onChange={set("description")} />
        <div className="grid grid-cols-2 gap-4">
          <SelectField
            label={t.scrum.impPriority}
            value={f.priority}
            onChange={set("priority")}
            options={ISSUE_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] }))}
          />
          {imp && (
            <SelectField
              label={t.scrum.impStatus}
              value={f.status}
              onChange={set("status")}
              options={STATUSES.map((s) => ({ value: s, label: ISSUE_STATUS_LABELS[s] }))}
            />
          )}
          <SelectField
            label={t.scrum.impOwner}
            value={f.ownerPersonId}
            onChange={set("ownerPersonId")}
            options={[{ value: "", label: t.scrum.impNoOwner }, ...people.map((p) => ({ value: p.personId, label: p.name }))]}
          />
          <TextField label={t.scrum.impDue} type="date" value={f.dueDate} onChange={set("dueDate")} />
        </div>
        {!imp && (
          <div className="grid grid-cols-2 gap-4">
            <SelectField
              label={t.scrum.impSprint}
              value={f.sprintId}
              onChange={set("sprintId")}
              options={[{ value: "", label: t.scrum.none }, ...(sprints.data ?? []).map((s) => ({ value: s.id, label: `Sprint ${s.number}` }))]}
            />
            <SelectField
              label={t.scrum.impItem}
              value={f.backlogItemId}
              onChange={set("backlogItemId")}
              options={[{ value: "", label: t.scrum.none }, ...(backlog.data ?? []).map((i) => ({ value: i.id, label: `${i.code} · ${i.title}` }))]}
            />
          </div>
        )}
        {imp && <TextAreaField label={t.scrum.impResolution} value={f.resolution} onChange={set("resolution")} />}
        {act.error && <BlockedPanel error={act.error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.scrum.cancel}</Button>
          <Button variant="primary" type="submit" disabled={act.busy}>
            {t.scrum.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
