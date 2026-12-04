import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import type { RuleErrorBody } from "@sprezza/shared";
import { api, ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { asRuleError } from "../lib/format";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";

export interface Project {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  phase?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  health?: { overall: string; schedule: string } | null;
}

const healthTones = { green: "good", amber: "warn", red: "critical", n_a: "neutral" } as const;

export function HealthPill({ level }: { level: string | undefined }) {
  const key = level && level in healthTones ? (level as keyof typeof healthTones) : "n_a";
  return <StatusPill tone={healthTones[key]}>{t.projects3.healthLevels[key]}</StatusPill>;
}

const columns = (open: (id: string) => void): ColumnDef<Project, unknown>[] => [
  { header: t.projects.code, accessorKey: "code", cell: (c) => <span className="num">{String(c.getValue())}</span> },
  {
    header: t.projects.name,
    accessorKey: "name",
    cell: (c) => (
      <Button size="sm" variant="ghost" className="-mx-3" onClick={() => open(c.row.original.id)}>
        {String(c.getValue())}
      </Button>
    ),
  },
  { header: t.projects.type, accessorKey: "type", cell: (c) => t.projects.types[String(c.getValue())] },
  {
    header: t.projects.status,
    accessorKey: "status",
    cell: (c) => <StatusPill tone={c.getValue() === "active" ? "accent" : "neutral"}>{t.projects.statuses[String(c.getValue())]}</StatusPill>,
  },
  {
    header: t.projects3.health,
    id: "health",
    cell: (c) => <HealthPill level={c.row.original.health?.overall} />,
  },
];

export function ProjectsPage() {
  const navigate = useNavigate();
  const { can } = useSession();
  const [creating, setCreating] = useState(false);
  const cols = useMemo(() => columns((id) => navigate(`/projetos/${id}`)), [navigate]);
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects") });
  return (
    <>
      <PageHeader
        title={t.projects.title}
        actions={
          can("createProject") ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              {t.projects3.new}
            </Button>
          ) : undefined
        }
      />
      {q.error instanceof ApiError && <BlockedPanel error={q.error.body} />}
      {q.data && <DataGrid data={q.data} columns={cols} empty={t.projects.empty} />}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreated={(id) => navigate(`/projetos/${id}`)} />}
    </>
  );
}

function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { session } = useSession();
  // Só esconde o campo; o servidor decide (Gestor vira Responsável sozinho).
  const askResponsible = session?.user.globalRole === "pmo";
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [kind, setKind] = useState<"simple" | "traditional">("simple");
  const [sponsorId, setSponsorId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [responsibleId, setResponsibleId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const body =
        kind === "traditional"
          ? {
              code,
              name,
              type: "traditional",
              startDate: start,
              sponsorPersonId: sponsorId,
              ...(responsibleId ? { managerPersonId: responsibleId } : {}),
            }
          : {
              code,
              name,
              type: "simple",
              ...(responsibleId ? { responsiblePersonId: responsibleId } : {}),
              ...(start ? { startDate: start } : {}),
              ...(end ? { endDate: end } : {}),
            };
      const p = await api<Project>("POST", "/api/projects", body);
      toast(t.projects3.created);
      void qc.invalidateQueries({ queryKey: ["projects"] });
      onCreated(p.id);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.projects3.new} width={500}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5">
          <legend className="p-0 mb-1.5 text-label">{t.newProject.type}</legend>
          <div className="grid grid-cols-2 gap-3">
            {(["simple", "traditional"] as const).map((k) => (
              <label
                key={k}
                className={
                  "flex flex-col gap-0.5 p-3 rounded-md border cursor-pointer transition-colors duration-150 ease-out has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent " +
                  (kind === k ? "border-accent bg-accent-soft" : "border-border-strong bg-surface hover:bg-surface-muted")
                }
              >
                <input type="radio" name="project-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                <span className="font-medium">{t.newProject[k]}</span>
                <span className="text-caption text-text-muted">{t.newProject[`${k}Hint` as const]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <TextField label={t.projects3.code} value={code} onChange={(e) => setCode(e.target.value)} required />
        <TextField label={t.projects3.name} value={name} onChange={(e) => setName(e.target.value)} required />
        {kind === "traditional" && (
          <SelectField
            label={t.newProject.sponsor}
            value={sponsorId}
            onChange={(e) => setSponsorId(e.target.value)}
            required
            options={[{ value: "", label: t.newProject.chooseSponsor }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
        )}
        {askResponsible && (
          <SelectField
            label={kind === "traditional" ? t.newProject.manager : t.projects3.responsible}
            value={responsibleId}
            onChange={(e) => setResponsibleId(e.target.value)}
            required={kind === "traditional"}
            options={[
              { value: "", label: kind === "traditional" ? t.newProject.chooseManager : t.projects3.chooseResponsible },
              ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        )}
        {kind === "traditional" ? (
          <TextField label={t.newProject.startDate} type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <TextField label={t.projects3.startDate} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            <TextField label={t.projects3.endDate} type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        )}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.projects3.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
