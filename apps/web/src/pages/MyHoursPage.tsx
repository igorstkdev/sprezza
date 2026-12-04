import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { asRuleError, fmtBRL, fmtDate, fmtNum, todayIso } from "../lib/format";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";
import type { TaskDto } from "../lib/tasks";
import type { Project } from "./ProjectsPage";
import type { TimeEntry } from "./ProjectDetailPage";

export function MyHoursPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [editing, setEditing] = useState<TimeEntry | "new" | null>(null);

  const entries = useQuery({ queryKey: ["time-entries", "mine"], queryFn: () => api<TimeEntry[]>("GET", "/api/time-entries") });

  const archive = useMutation({
    mutationFn: (id: string) => api("DELETE", `/api/time-entries/${id}`),
    onSuccess: () => {
      setError(null);
      toast(t.common.archived);
      void qc.invalidateQueries({ queryKey: ["time-entries"] });
    },
    onError: (e) => setError(asRuleError(e)),
  });

  const withCost = (entries.data ?? []).some((e) => e.cost != null);
  const columns = useMemo<ColumnDef<TimeEntry, unknown>[]>(
    () => [
      { header: t.hours.date, accessorKey: "workDate", cell: (c) => <span className="num">{fmtDate(String(c.getValue()))}</span> },
      {
        header: t.hours.project,
        id: "project",
        cell: (c) => (
          <span>
            <span className="num text-text-muted">{c.row.original.projectCode}</span> {c.row.original.projectName}
          </span>
        ),
      },
      { header: t.hours.task, accessorKey: "taskName", cell: (c) => String(c.getValue() ?? "") },
      { header: t.hours.description, accessorKey: "description", cell: (c) => <span className="text-text-muted">{String(c.getValue() ?? "")}</span> },
      { header: () => <span className="block text-right">{t.hours.hours}</span>, accessorKey: "hours", cell: (c) => <span className="num block text-right">{fmtNum(String(c.getValue()))}</span> },
      ...(withCost
        ? [
            {
              header: () => <span className="block text-right">{t.hours.cost}</span>,
              accessorKey: "cost",
              cell: (c) => <span className="num block text-right">{c.getValue() == null ? "—" : fmtBRL(String(c.getValue()))}</span>,
            } satisfies ColumnDef<TimeEntry, unknown>,
          ]
        : []),
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)}>
              {t.common.edit}
            </Button>
            <Button size="sm" variant="danger" onClick={() => archive.mutate(c.row.original.id)}>
              {t.common.archive}
            </Button>
          </div>
        ),
      },
    ],
    [archive, withCost],
  );

  const total = (entries.data ?? []).reduce((s, e) => s + Number(e.hours), 0);
  return (
    <>
      <PageHeader
        title={t.hours.title}
        subtitle={t.hours.subtitle}
        actions={
          <Button variant="primary" onClick={() => setEditing("new")}>
            {t.hours.new}
          </Button>
        }
      />
      {error && <BlockedPanel error={error} />}
      {entries.error && <BlockedPanel error={asRuleError(entries.error)} />}
      {entries.data && <DataGrid data={entries.data} columns={columns} empty={t.hours.empty} />}
      {entries.data && entries.data.length > 0 && (
        <p className="m-0 text-label text-text-muted text-right">
          {t.hours.total}: <span className="num text-text">{fmtNum(total)}</span>
        </p>
      )}
      {editing && <EntryDialog entry={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function EntryDialog({ entry, onClose }: { entry: TimeEntry | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects"), enabled: !entry });
  const [projectId, setProjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const tasks = useQuery({
    queryKey: ["tasks", projectId],
    queryFn: () => api<TaskDto[]>("GET", `/api/projects/${projectId}/tasks`),
    enabled: !entry && projectId !== "",
  });
  const [workDate, setWorkDate] = useState(entry?.workDate ?? todayIso());
  const [hours, setHours] = useState(entry ? String(Number(entry.hours)) : "");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      if (entry) {
        await api("PATCH", `/api/time-entries/${entry.id}`, { workDate, hours: Number(hours), description });
      } else {
        await api("POST", "/api/time-entries", { projectId, taskId, workDate, hours: Number(hours), ...(description ? { description } : {}) });
      }
      toast(t.common.saved);
      void qc.invalidateQueries({ queryKey: ["time-entries"] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={entry ? t.hours.edit : t.hours.new} description={entry ? `${entry.projectCode} · ${entry.projectName}` : undefined}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {!entry && (
          <SelectField
            label={t.hours.project}
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setTaskId("");
            }}
            required
            options={[{ value: "", label: t.hours.chooseProject }, ...(projects.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))]}
          />
        )}
        {!entry && (
          <>
            <SelectField
              label={t.hours.task}
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              required
              disabled={!projectId}
              options={[{ value: "", label: t.hours.chooseTask }, ...(tasks.data ?? []).map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` }))]}
            />
            {projectId && tasks.data && tasks.data.length === 0 && <p className="m-0 -mt-2 text-caption text-text-muted">{t.hours.noTasks}</p>}
          </>
        )}
        <TextField label={t.hours.date} type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} required />
        <TextField label={t.hours.hours} type="number" step="0.25" min="0.25" value={hours} onChange={(e) => setHours(e.target.value)} required />
        <TextField label={t.hours.description} value={description} onChange={(e) => setDescription(e.target.value)} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {entry ? t.common.save : t.hours.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
