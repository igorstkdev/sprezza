import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { TASK_STATUSES, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { asRuleError } from "../lib/format";
import { useSimpleStatuses, type SimpleStatus } from "../lib/tasks";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

/** Status configuráveis do Simples (só PMO; o servidor decide). */
export function SimpleStatusesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSimpleStatuses();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [editing, setEditing] = useState<SimpleStatus | "new" | null>(null);

  const done = (msg: string) => {
    setError(null);
    toast(msg);
    void qc.invalidateQueries({ queryKey: ["simple-statuses"] });
  };
  const makeDefault = useMutation({
    mutationFn: (s: SimpleStatus) => api("PATCH", `/api/simple-statuses/${s.id}`, { isDefault: true }),
    onSuccess: () => done(t.common.saved),
    onError: (e) => setError(asRuleError(e)),
  });
  const archive = useMutation({
    mutationFn: (s: SimpleStatus) => api("DELETE", `/api/simple-statuses/${s.id}`),
    onSuccess: () => done(t.common.archived),
    onError: (e) => setError(asRuleError(e)),
  });

  const columns = useMemo<ColumnDef<SimpleStatus, unknown>[]>(
    () => [
      {
        header: t.simpleStatuses.name,
        accessorKey: "name",
        cell: (c) => (
          <span className="flex items-center gap-2">
            {String(c.getValue())}
            {c.row.original.isDefault && <StatusPill tone="accent">{t.simpleStatuses.default}</StatusPill>}
          </span>
        ),
      },
      { header: t.simpleStatuses.category, accessorKey: "category", cell: (c) => t.simple.categories[String(c.getValue())] },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => {
          const s = c.row.original;
          return (
            <div className="flex justify-end gap-1">
              <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>
                {t.simpleStatuses.rename}
              </Button>
              {!s.isDefault && (
                <Button size="sm" variant="ghost" onClick={() => makeDefault.mutate(s)}>
                  {t.simpleStatuses.setDefault}
                </Button>
              )}
              <Button size="sm" variant="danger" onClick={() => archive.mutate(s)}>
                {t.common.archive}
              </Button>
            </div>
          );
        },
      },
    ],
    [archive, makeDefault],
  );

  return (
    <>
      <PageHeader
        title={t.simpleStatuses.title}
        subtitle={t.simpleStatuses.subtitle}
        actions={
          <Button variant="primary" onClick={() => setEditing("new")}>
            {t.simpleStatuses.new}
          </Button>
        }
      />
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.simpleStatuses.empty} />}
      {editing && <StatusDialog status={editing === "new" ? null : editing} onDone={done} onClose={() => setEditing(null)} />}
    </>
  );
}

function StatusDialog({ status, onDone, onClose }: { status: SimpleStatus | null; onDone: (msg: string) => void; onClose: () => void }) {
  const [name, setName] = useState(status?.name ?? "");
  const [category, setCategory] = useState<string>("not_started");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      if (status) await api("PATCH", `/api/simple-statuses/${status.id}`, { name });
      else await api("POST", "/api/simple-statuses", { name, category });
      onDone(status ? t.common.saved : t.simpleStatuses.created);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={status ? t.simpleStatuses.rename : t.simpleStatuses.new}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.simpleStatuses.name} value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} />
        {status ? (
          <p className="m-0 text-caption text-text-muted">
            {t.simpleStatuses.category}: {t.simple.categories[status.category]}. {t.simpleStatuses.categoryLocked}
          </p>
        ) : (
          <SelectField
            label={t.simpleStatuses.category}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={TASK_STATUSES.map((c) => ({ value: c, label: t.simple.categories[c] ?? c }))}
          />
        )}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {status ? t.common.save : t.simpleStatuses.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
