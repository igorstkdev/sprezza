import { isPmoRole } from "@sprezza/shared";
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
import { useCompanies } from "../lib/workspace";
import { t } from "../i18n/pt-BR";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { kindStyle, TypeChip } from "../components/brand";
import { ProjectPanel } from "../components/ProjectPanel";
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
  managerName?: string | null;
  portfolioName?: string | null;
  health?: { overall: string; schedule: string } | null;
  /** GRP-02: empresa líder e participantes. */
  company?: { id: string; name: string; shortName: string } | null;
  participants?: { id: string; name: string; shortName: string }[];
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
  { header: t.projects.type, accessorKey: "type", cell: (c) => <TypeChip type={String(c.getValue())} /> },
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

type ViewMode = "panels" | "list";
const KINDS = ["simple", "traditional", "hybrid", "scrum"] as const;

export function ProjectsPage() {
  const navigate = useNavigate();
  const { can, session } = useSession();
  const [creating, setCreating] = useState(false);
  // Pedido do Igor (15/12/2026): a escolha fica guardada para o usuário neste navegador.
  const closedKey = `sprezza-projects-closed:${session?.user.id ?? ""}`;
  const [view, setView] = useState<ViewMode>(() => (localStorage.getItem("sprezza-projects-view") === "list" ? "list" : "panels"));
  const [kind, setKind] = useState<(typeof KINDS)[number] | "all">("all");
  const [query, setQuery] = useState("");
  const [showClosed, setShowClosedState] = useState(() => localStorage.getItem(closedKey) === "1");
  const setShowClosed = (v: boolean) => {
    setShowClosedState(v);
    localStorage.setItem(closedKey, v ? "1" : "0");
  };
  const cols = useMemo(() => columns((id) => navigate(`/projetos/${id}`)), [navigate]);
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects") });
  const all = q.data ?? [];
  const term = query.trim().toLowerCase();
  const filtered = all.filter(
    (p) =>
      (showClosed || p.status === "active") &&
      (kind === "all" || p.type === kind) &&
      (!term || p.name.toLowerCase().includes(term) || p.code.toLowerCase().includes(term)),
  );
  const countOf = (k: string) => all.filter((p) => (showClosed || p.status === "active") && (k === "all" || p.type === k)).length;

  function changeView(v: ViewMode) {
    setView(v);
    localStorage.setItem("sprezza-projects-view", v);
  }

  return (
    <>
      <PageHeader
        title={t.projects.title}
        subtitle={t.ui.projects.subtitle}
        actions={
          can("createProject") ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden />
              {t.projects3.new}
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label={t.projects.type} className="flex flex-wrap gap-2">
          {(["all", ...KINDS] as const).map((k) => {
            const on = kind === k;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => setKind(k)}
                className={
                  "inline-flex items-center gap-2 h-9 pl-3 pr-2 rounded-pill border text-label cursor-pointer transition-colors duration-150 ease-out " +
                  (on ? "bg-selected border-selected text-on-selected" : "bg-surface border-border text-text hover:border-border-strong")
                }
              >
                {k !== "all" && <span className={`size-2.5 rounded-full ${kindStyle[k].fill}`} aria-hidden />}
                {k === "all" ? t.ui.projects.allTypes : t.projects.types[k]}
                <span className={`min-w-6 h-6 px-1.5 grid place-items-center rounded-pill text-caption num ${on ? "bg-on-selected/15" : "bg-surface-muted text-text-muted"}`}>
                  {countOf(k)}
                </span>
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <label className="relative">
            <span className="sr-only">{t.ui.projects.search}</span>
            <Search size={16} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.ui.projects.search}
              className="h-9 w-64 pl-9 pr-3 rounded-pill border border-border bg-surface text-body text-text placeholder:text-text-muted focus:border-accent outline-none"
            />
          </label>
          <div role="group" aria-label={t.ui.projects.view} className="inline-flex p-1 gap-0.5 bg-surface-muted rounded-pill">
            {([["panels", LayoutGrid, t.ui.projects.panels], ["list", List, t.ui.projects.list]] as const).map(([v, Icon, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => changeView(v)}
                className="inline-flex items-center gap-1.5 h-7 px-3 rounded-pill text-label cursor-pointer text-text-muted transition-colors duration-150 aria-pressed:bg-surface aria-pressed:text-text"
              >
                <Icon size={15} aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <label className="flex items-center gap-2 text-label text-text-muted cursor-pointer w-fit -mt-2">
        <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        {t.ui.projects.showClosed}
      </label>
      {q.error instanceof ApiError && <BlockedPanel error={q.error.body} />}
      {q.isSuccess && all.length === 0 && (
        <div className="bg-surface border border-dashed border-border-strong rounded-lg px-6 py-12 text-center text-text-muted">{t.projects.empty}</div>
      )}
      {q.isSuccess && all.length > 0 && filtered.length === 0 && <p className="m-0 text-text-muted">{t.ui.projects.noMatch}</p>}
      {q.isSuccess && filtered.length > 0 &&
        (view === "panels" ? (
          <ul className="m-0 p-0 list-none grid gap-4 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]" data-testid="project-panels">
            {filtered.map((p) => (
              <li key={p.id}>
                <ProjectPanel project={p} />
              </li>
            ))}
          </ul>
        ) : (
          <DataGrid data={filtered} columns={cols} empty={t.projects.empty} />
        ))}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreated={(id) => navigate(`/projetos/${id}`)} />}
    </>
  );
}

function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { session, can } = useSession();
  // Só esconde o campo; o servidor decide (Gestor vira Responsável sozinho).
  const askResponsible = isPmoRole(session?.user.globalRole ?? "viewer");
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
  // GRP-03: PMO do grupo e Proprietário escolhem a empresa; os demais criam na sua (o servidor decide).
  const companies = useCompanies();
  const chooseCompany = can("manageCompanies") && (companies.data?.length ?? 0) > 0;
  const [companyId, setCompanyId] = useState("");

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
      const body = { ...base, ...(tagList.length ? { tags: tagList } : {}), ...(companyId ? { companyId } : {}) };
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
        {chooseCompany && (
          <SelectField label={t.companies.lead} value={companyId} onChange={(e) => setCompanyId(e.target.value)}
            options={[{ value: "", label: t.companies.group }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
        )}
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
