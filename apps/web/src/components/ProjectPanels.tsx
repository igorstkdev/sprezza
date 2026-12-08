import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { PROJECT_ROLES, type RuleErrorBody } from "@sprezza/shared";
import { api, ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { asRuleError, fmtBRL, fmtDate, fmtNum } from "../lib/format";
import { DataGrid } from "./DataGrid";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { SelectField, TextField } from "./TextField";
import { BlockedPanel } from "./BlockedPanel";
import { WarningPanel } from "./WarningPanel";
import { useToast } from "./Toast";
import { t } from "../i18n/pt-BR";
import type { Person } from "../pages/PersonsPage";

interface Member {
  id: string;
  projectId: string;
  personId: string;
  personName: string;
  role: string;
  allocationPct: string | null;
  startDate: string | null;
  endDate: string | null;
}
interface Warning {
  code: string;
  message: string;
}
export interface TimeEntry {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  personId: string;
  personName: string;
  workDate: string;
  hours: string;
  description: string | null;
  taskId?: string | null;
  taskName?: string | null;
  hourlyRateApplied?: string | null;
  cost?: string | null;
}

/** `roles` restringe o select de papéis (Scrum: só Developer; PO e SM mudam em "Trocar PO ou SM"). */
export function MembersPanel({ projectId: id, roles }: { projectId: string; roles?: readonly string[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [editing, setEditing] = useState<Member | "new" | null>(null);

  const members = useQuery({ queryKey: ["members", id], queryFn: () => api<Member[]>("GET", `/api/projects/${id}/members`) });

  const remove = useMutation({
    mutationFn: (m: Member) => api<{ warnings: Warning[] }>("DELETE", `/api/projects/${id}/members/${m.id}`),
    onSuccess: (r) => {
      setError(null);
      setWarnings(r.warnings?.map((w) => w.message) ?? []);
      toast(t.common.archived);
      void qc.invalidateQueries({ queryKey: ["members", id] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
    },
    onError: (e) => setError(asRuleError(e)),
  });

  const canManage = can("manageAllocations");
  const columns = useMemo<ColumnDef<Member, unknown>[]>(
    () => [
      { header: t.projects2.person, accessorKey: "personName" },
      { header: t.projects2.role, accessorKey: "role", cell: (c) => t.projectRoles[String(c.getValue())] ?? String(c.getValue()) },
      {
        header: () => <span className="block text-right">{t.projects2.allocation}</span>,
        accessorKey: "allocationPct",
        cell: (c) => <span className="num block text-right">{c.getValue() == null ? "—" : `${fmtNum(String(c.getValue()), 0)}%`}</span>,
      },
      {
        header: t.projects2.start,
        accessorKey: "startDate",
        cell: (c) => <span className="num">{c.getValue() ? fmtDate(String(c.getValue())) : "—"}</span>,
      },
      {
        header: t.projects2.end,
        accessorKey: "endDate",
        cell: (c) => <span className="num">{c.getValue() ? fmtDate(String(c.getValue())) : "—"}</span>,
      },
      ...(canManage
        ? [
            {
              header: () => <span className="sr-only">{t.common.actions}</span>,
              id: "actions",
              cell: (c) => (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)}>
                    {t.common.edit}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => remove.mutate(c.row.original)}>
                    {t.common.archive}
                  </Button>
                </div>
              ),
            } satisfies ColumnDef<Member, unknown>,
          ]
        : []),
    ],
    [canManage, remove],
  );

  return (
    <>
      <div className="flex items-end justify-between">
        <h2 className="m-0 text-subtitle">{t.projects2.members}</h2>
        {canManage && (
          <Button variant="primary" onClick={() => setEditing("new")}>
            {t.projects2.allocate}
          </Button>
        )}
      </div>
      <WarningPanel messages={warnings} />
      {error && <BlockedPanel error={error} />}
      {members.error && <BlockedPanel error={asRuleError(members.error)} />}
      {members.data && <DataGrid data={members.data} columns={columns} empty={t.projects2.noMembers} />}

      {editing && (
        <MemberDialog
          projectId={id}
          member={editing === "new" ? null : editing}
          roles={roles}
          taken={new Set((members.data ?? []).map((m) => m.personId))}
          onDone={(w) => setWarnings(w)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function MemberDialog({
  projectId,
  member,
  taken,
  roles,
  onDone,
  onClose,
}: {
  projectId: string;
  member: Member | null;
  taken: Set<string>;
  roles?: readonly string[] | undefined;
  onDone: (warnings: string[]) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), enabled: !member });
  const [personId, setPersonId] = useState("");
  const [role, setRole] = useState<string>(roles?.[0] ?? "team_member");
  const [pct, setPct] = useState(member?.allocationPct ? String(Number(member.allocationPct)) : "");
  const [start, setStart] = useState(member?.startDate ?? "");
  const [end, setEnd] = useState(member?.endDate ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    // Na edição, campo vazio limpa o valor (null); na criação, é omitido.
    const empty = member ? null : undefined;
    const common = {
      allocationPct: pct !== "" ? Number(pct) : empty,
      startDate: start || empty,
      endDate: end || empty,
    };
    try {
      const r = member
        ? await api<{ warnings: Warning[] }>("PATCH", `/api/projects/${projectId}/members/${member.id}`, common)
        : await api<{ warnings: Warning[] }>("POST", `/api/projects/${projectId}/members`, { personId, role, ...common });
      onDone(r.warnings?.map((w) => w.message) ?? []);
      toast(t.common.saved);
      void qc.invalidateQueries({ queryKey: ["members", projectId] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={member ? t.projects2.editAllocation : t.projects2.allocate} description={member?.personName}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {!member && (
          <>
            <SelectField
              label={t.projects2.person}
              value={personId}
              onChange={(e) => setPersonId(e.target.value)}
              required
              options={[{ value: "", label: t.projects2.choosePerson }, ...(persons.data ?? []).filter((p) => !taken.has(p.id)).map((p) => ({ value: p.id, label: p.name }))]}
            />
            <SelectField label={t.projects2.role} value={role} onChange={(e) => setRole(e.target.value)} options={(roles ?? PROJECT_ROLES).map((r) => ({ value: r, label: t.projectRoles[r] ?? r }))} />
          </>
        )}
        <TextField label={t.projects2.allocation} type="number" min="0" step="1" value={pct} onChange={(e) => setPct(e.target.value)} />
        <TextField label={t.projects2.start} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        <TextField label={t.projects2.end} type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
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

/** Horas do projeto: some se o servidor responder 403 (só PMO ou Gerente/Responsável). */
export function ProjectHours({ projectId }: { projectId: string }) {
  const q = useQuery({
    queryKey: ["time-entries", "project", projectId],
    queryFn: () => api<TimeEntry[]>("GET", `/api/time-entries?projectId=${projectId}`),
    retry: false,
  });
  const withCost = (q.data ?? []).some((e) => e.cost != null);
  const columns = useMemo<ColumnDef<TimeEntry, unknown>[]>(
    () => [
      { header: t.hours.date, accessorKey: "workDate", cell: (c) => <span className="num">{fmtDate(String(c.getValue()))}</span> },
      { header: t.hours.person, accessorKey: "personName" },
      { header: t.hours.task, accessorKey: "taskName", cell: (c) => String(c.getValue() ?? "") },
      { header: t.hours.description, accessorKey: "description", cell: (c) => <span className="text-text-muted">{String(c.getValue() ?? "")}</span> },
      { header: () => <span className="block text-right">{t.hours.hours}</span>, accessorKey: "hours", cell: (c) => <span className="num block text-right">{fmtNum(String(c.getValue()))}</span> },
      ...(withCost
        ? [
            {
              header: () => <span className="block text-right">{t.hours.rate}</span>,
              accessorKey: "hourlyRateApplied",
              cell: (c) => <span className="num block text-right">{c.getValue() == null ? "—" : fmtBRL(String(c.getValue()))}</span>,
            } satisfies ColumnDef<TimeEntry, unknown>,
            {
              header: () => <span className="block text-right">{t.hours.cost}</span>,
              accessorKey: "cost",
              cell: (c) => <span className="num block text-right">{c.getValue() == null ? "—" : fmtBRL(String(c.getValue()))}</span>,
            } satisfies ColumnDef<TimeEntry, unknown>,
          ]
        : []),
    ],
    [withCost],
  );

  if (q.error instanceof ApiError && q.error.status === 403) return null;
  const totalHours = (q.data ?? []).reduce((s, e) => s + Number(e.hours), 0);
  const totalCost = (q.data ?? []).reduce((s, e) => s + Number(e.cost ?? 0), 0);
  return (
    <>
      <div className="flex items-end justify-between">
        <h2 className="m-0 text-subtitle">{t.projects2.hours}</h2>
        {q.data && q.data.length > 0 && (
          <span className="text-label text-text-muted">
            {t.projects2.totalHours}: <span className="num text-text">{fmtNum(totalHours)}</span>
            {withCost && (
              <>
                {" · "}
                {t.projects2.totalCost}: <span className="num text-text">{fmtBRL(totalCost)}</span>
              </>
            )}
          </span>
        )}
      </div>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.projects2.noHours} />}
    </>
  );
}
