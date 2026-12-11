import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RuleErrorBody } from "@sprezza/shared";
import type { ColumnDef } from "@tanstack/react-table";
import { api, ApiError } from "../lib/api";
import { useOverloadAlerts } from "../lib/alerts";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { TextField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { asRuleError } from "../lib/format";
import { useSession } from "../lib/session";
import { t } from "../i18n/pt-BR";

export interface Person {
  id: string;
  name: string;
  email: string;
  jobTitle: string | null;
  department: string | null;
  hoursPerWeek: string;
}

export function PersonsPage() {
  const q = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons") });
  const overload = useOverloadAlerts();
  const navigate = useNavigate();
  const { can } = useSession();
  const [creating, setCreating] = useState(false);

  const columns = useMemo<ColumnDef<Person, unknown>[]>(
    () => [
      {
        header: t.persons.name,
        accessorKey: "name",
        cell: (c) => (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" className="-mx-3" onClick={() => navigate(`/pessoas/${c.row.original.id}`)}>
              {String(c.getValue())}
            </Button>
            {overload.has(c.row.original.id) && <StatusPill tone="warn">{t.overload.pill}</StatusPill>}
          </div>
        ),
      },
      { header: t.persons.email, accessorKey: "email", cell: (c) => <span className="text-text-muted">{String(c.getValue())}</span> },
      { header: t.persons.jobTitle, accessorKey: "jobTitle" },
      { header: t.persons.department, accessorKey: "department" },
      {
        header: () => <span className="block text-right">{t.persons.hours}</span>,
        accessorKey: "hoursPerWeek",
        cell: (c) => <span className="num block text-right">{Number(c.getValue()).toLocaleString("pt-BR")}</span>,
      },
    ],
    [overload, navigate],
  );

  return (
    <>
      <PageHeader
        title={t.persons.title}
        actions={
          can("managePersons") && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              {t.persons.new}
            </Button>
          )
        }
      />
      {q.error instanceof ApiError && <BlockedPanel error={q.error.body} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.persons.empty} />}
      {creating && <NewPersonDialog onClose={() => setCreating(false)} />}
    </>
  );
}

/** Cadastro de Pessoa (§2.1). Admin, PMO e Gestor; o servidor confere (NUC-01). */
function NewPersonDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [hours, setHours] = useState("40");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const create = useMutation({
    mutationFn: (body: object) => api<Person>("POST", "/api/persons", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["persons"] }),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await create.mutateAsync({
        name,
        email,
        jobTitle: jobTitle.trim() || null,
        department: department.trim() || null,
        hoursPerWeek: Number(hours.replace(",", ".")),
      });
      toast(t.persons.created);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.persons.new}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.persons.name} value={name} onChange={(e) => setName(e.target.value)} required />
        <TextField label={t.persons.email} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <TextField label={t.persons.jobTitle} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
        <TextField label={t.persons.department} value={department} onChange={(e) => setDepartment(e.target.value)} />
        <TextField label={t.persons.hours} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} required />
        <p className="m-0 text-caption text-text-muted">{t.persons.newHint}</p>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            {t.persons.new}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
