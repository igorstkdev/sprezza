import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { ESTIMATION_MODES, SPRINT_LENGTH_MAX_DAYS, SPRINT_LENGTH_MIN_DAYS, type EstimationMode, type RuleErrorBody } from "@sprezza/shared";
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
import { LessonSuggestions } from "../components/governance/LessonsTab";
import type { LessonSuggestion } from "../lib/governance";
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
  programId?: string | null;
  programName?: string | null;
  portfolioName?: string | null;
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
  const [kind, setKind] = useState<"simple" | "traditional" | "hybrid" | "scrum">("simple");
  const isTrad = kind === "traditional" || kind === "hybrid";
  const [poId, setPoId] = useState("");
  const [smId, setSmId] = useState("");
  const [devIds, setDevIds] = useState<string[]>([]);
  const [sprintDays, setSprintDays] = useState("14");
  const [estimation, setEstimation] = useState<EstimationMode>("points");
  const [sponsorId, setSponsorId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [responsibleId, setResponsibleId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [tags, setTags] = useState("");
  const [related, setRelated] = useState<string | null>(null);
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const tagList = tags.split(",").map((x) => x.trim()).filter(Boolean);
      const base =
        kind === "scrum"
          ? {
              code,
              name,
              type: "scrum",
              ...(poId ? { productOwnerPersonId: poId } : {}),
              ...(smId ? { scrumMasterPersonId: smId } : {}),
              developerPersonIds: devIds,
              sprintLengthDays: Number(sprintDays),
              estimation,
            }
          : isTrad
          ? {
              code,
              name,
              type: kind,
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
      const body = { ...base, ...(tagList.length ? { tags: tagList } : {}) };
      const p = await api<Project & { warnings?: { code: string; message: string }[] }>("POST", "/api/projects", body);
      toast(t.projects3.created, p.warnings?.length ? { message: p.warnings.map((w) => w.message).join(" "), tone: "accent" } : undefined);
      void qc.invalidateQueries({ queryKey: ["projects"] });
      // FER-07: se há lições de projetos parecidos, mostra antes de abrir o projeto.
      const suggestions = await qc
        .fetchQuery({ queryKey: ["lesson-suggestions", p.id], queryFn: () => api<LessonSuggestion[]>("GET", `/api/projects/${p.id}/lesson-suggestions`), staleTime: 0 })
        .catch(() => []);
      if (suggestions.length > 0) setRelated(p.id);
      else onCreated(p.id);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  if (related) {
    return (
      <Dialog open onClose={() => onCreated(related)} title={t.gov.lessons.related} description={t.gov.lessons.relatedHint} width={920}>
        <LessonSuggestions projectId={related} />
        <div className="flex justify-end gap-2.5">
          <Button variant="primary" onClick={() => onCreated(related)}>
            {t.gov.lessons.continue}
          </Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title={t.projects3.new} width={680}>
      <form onSubmit={submit} noValidate={kind === "scrum"} className="flex flex-col gap-4">
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5">
          <legend className="p-0 mb-1.5 text-label">{t.newProject.type}</legend>
          <div className="grid grid-cols-4 gap-3">
            {(["simple", "traditional", "hybrid", "scrum"] as const).map((k) => (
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
        {isTrad && (
          <SelectField
            label={t.newProject.sponsor}
            value={sponsorId}
            onChange={(e) => setSponsorId(e.target.value)}
            required
            options={[{ value: "", label: t.newProject.chooseSponsor }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
        )}
        {kind === "scrum" && (
          <ScrumFields
            persons={persons.data ?? []}
            poId={poId}
            setPoId={setPoId}
            smId={smId}
            setSmId={setSmId}
            devIds={devIds}
            setDevIds={setDevIds}
            sprintDays={sprintDays}
            setSprintDays={setSprintDays}
            estimation={estimation}
            setEstimation={setEstimation}
          />
        )}
        {askResponsible && kind !== "scrum" && (
          <SelectField
            label={isTrad ? t.newProject.manager : t.projects3.responsible}
            value={responsibleId}
            onChange={(e) => setResponsibleId(e.target.value)}
            required={isTrad}
            options={[
              { value: "", label: isTrad ? t.newProject.chooseManager : t.projects3.chooseResponsible },
              ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        )}
        {kind === "scrum" ? null : isTrad ? (
          <TextField label={t.newProject.startDate} type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <TextField label={t.projects3.startDate} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            <TextField label={t.projects3.endDate} type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        )}
        <TextField label={t.gov.newProjectTags} hint={t.gov.newProjectTagsHint} value={tags} onChange={(e) => setTags(e.target.value)} />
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

/** Campos do Scrum: PO e SM (uma pessoa em cada), Developers, duração da sprint e estimativa. O servidor valida (SCR-01). */
function ScrumFields(p: {
  persons: Person[];
  poId: string;
  setPoId: (v: string) => void;
  smId: string;
  setSmId: (v: string) => void;
  devIds: string[];
  setDevIds: (v: string[]) => void;
  sprintDays: string;
  setSprintDays: (v: string) => void;
  estimation: EstimationMode;
  setEstimation: (v: EstimationMode) => void;
}) {
  const opts = [{ value: "", label: t.scrum.choosePerson }, ...p.persons.map((x) => ({ value: x.id, label: x.name }))];
  return (
    <>
      <SelectField label={`${t.scrum.productOwner} (${t.scrum.required})`} value={p.poId} onChange={(e) => p.setPoId(e.target.value)} options={opts} />
      <SelectField label={`${t.scrum.scrumMaster} (${t.scrum.required})`} value={p.smId} onChange={(e) => p.setSmId(e.target.value)} options={opts} />
      <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5">
        <legend className="p-0 mb-1.5 text-label">{t.scrum.developers}</legend>
        <span className="text-caption text-text-muted">{t.scrum.developersHint}</span>
        <div className="max-h-40 overflow-y-auto flex flex-col gap-0.5 border border-border rounded-md p-2 bg-surface">
          {p.persons
            .filter((x) => x.id !== p.poId && x.id !== p.smId)
            .map((x) => (
              <label key={x.id} className="flex items-center gap-2 px-1 py-0.5 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--accent)]"
                  checked={p.devIds.includes(x.id)}
                  onChange={(e) => p.setDevIds(e.target.checked ? [...p.devIds, x.id] : p.devIds.filter((i) => i !== x.id))}
                />
                {x.name}
              </label>
            ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-4">
        <TextField
          label={t.scrum.sprintLength}
          type="number"
          min={SPRINT_LENGTH_MIN_DAYS}
          max={SPRINT_LENGTH_MAX_DAYS}
          value={p.sprintDays}
          onChange={(e) => p.setSprintDays(e.target.value)}
        />
        <SelectField
          label={t.scrum.estimation}
          value={p.estimation}
          onChange={(e) => p.setEstimation(e.target.value as EstimationMode)}
          options={ESTIMATION_MODES.map((m) => ({ value: m, label: t.scrum.estimationModes[m]! }))}
        />
      </div>
    </>
  );
}
