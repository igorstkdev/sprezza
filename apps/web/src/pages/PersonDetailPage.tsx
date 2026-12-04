import { useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { ABSENCE_REASONS, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { useOverloadAlerts } from "../lib/alerts";
import { asRuleError, fmtDate } from "../lib/format";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";

interface Absence {
  id: string;
  personId: string;
  personName: string;
  startDate: string;
  endDate: string;
  reason: string | null;
}

export function PersonDetailPage() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const overload = useOverloadAlerts();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [creating, setCreating] = useState(false);

  const person = useQuery({ queryKey: ["persons", id], queryFn: () => api<Person>("GET", `/api/persons/${id}`) });
  const absences = useQuery({ queryKey: ["absences", id], queryFn: () => api<Absence[]>("GET", `/api/absences?personId=${id}`) });

  const remove = useMutation({
    mutationFn: (absenceId: string) => api("DELETE", `/api/absences/${absenceId}`),
    onSuccess: () => {
      setError(null);
      toast(t.common.archived);
      void qc.invalidateQueries({ queryKey: ["absences", id] });
    },
    onError: (e) => setError(asRuleError(e)),
  });

  const canManage = can("manageAbsences");
  const columns = useMemo<ColumnDef<Absence, unknown>[]>(
    () => [
      { header: t.persons2.reason, accessorKey: "reason", cell: (c) => (c.getValue() == null ? t.persons2.absent : t.absenceReasons[String(c.getValue())]) },
      { header: t.persons2.start, accessorKey: "startDate", cell: (c) => <span className="num">{fmtDate(String(c.getValue()))}</span> },
      { header: t.persons2.end, accessorKey: "endDate", cell: (c) => <span className="num">{fmtDate(String(c.getValue()))}</span> },
      ...(canManage
        ? [
            {
              header: () => <span className="sr-only">{t.common.actions}</span>,
              id: "actions",
              cell: (c) => (
                <div className="flex justify-end">
                  <Button size="sm" variant="danger" onClick={() => remove.mutate(c.row.original.id)}>
                    {t.common.archive}
                  </Button>
                </div>
              ),
            } satisfies ColumnDef<Absence, unknown>,
          ]
        : []),
    ],
    [canManage, remove],
  );

  const p = person.data;
  const alertTitle = overload.get(id);
  return (
    <>
      <Link to="/pessoas" className="text-label text-text-muted hover:text-text w-fit">
        {t.persons2.back}
      </Link>
      <PageHeader
        title={p?.name ?? t.common.loading}
        subtitle={p ? [p.jobTitle, p.department].filter(Boolean).join(" · ") : undefined}
        actions={alertTitle ? <StatusPill tone="warn">{t.overload.pill}</StatusPill> : undefined}
      />
      {alertTitle && (
        <p className="m-0 text-text-muted" title={t.overload.hint}>
          {alertTitle}
        </p>
      )}
      {person.error && <BlockedPanel error={asRuleError(person.error)} />}
      {p && (
        <section aria-label={t.persons2.data} className="bg-surface border border-border rounded-lg px-4.5 py-4 grid grid-cols-3 gap-4">
          <Field label={t.persons.email} value={p.email} />
          <Field label={t.persons.department} value={p.department ?? "—"} />
          <Field label={t.persons.hours} value={Number(p.hoursPerWeek).toLocaleString("pt-BR")} mono />
        </section>
      )}

      <div className="flex items-end justify-between">
        <h2 className="m-0 text-subtitle">{t.persons2.absences}</h2>
        {canManage && (
          <Button variant="primary" onClick={() => setCreating(true)}>
            {t.persons2.newAbsence}
          </Button>
        )}
      </div>
      {error && <BlockedPanel error={error} />}
      {absences.error && <BlockedPanel error={asRuleError(absences.error)} />}
      {absences.data && <DataGrid data={absences.data} columns={columns} empty={t.persons2.noAbsences} />}
      {creating && <AbsenceDialog personId={id} onClose={() => setCreating(false)} />}
    </>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-caption text-text-muted">{label}</span>
      <span className={mono ? "num" : ""}>{value}</span>
    </div>
  );
}

function AbsenceDialog({ personId, onClose }: { personId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [startDate, setStart] = useState("");
  const [endDate, setEnd] = useState("");
  const [reason, setReason] = useState<string>("vacation");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("POST", "/api/absences", { personId, startDate, endDate, reason });
      toast(t.common.saved);
      void qc.invalidateQueries({ queryKey: ["absences", personId] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.persons2.newAbsence}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField label={t.persons2.reason} value={reason} onChange={(e) => setReason(e.target.value)} options={ABSENCE_REASONS.map((r) => ({ value: r, label: t.absenceReasons[r] ?? r }))} />
        <TextField label={t.persons2.start} type="date" value={startDate} onChange={(e) => setStart(e.target.value)} required />
        <TextField label={t.persons2.end} type="date" value={endDate} onChange={(e) => setEnd(e.target.value)} required />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.persons2.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
