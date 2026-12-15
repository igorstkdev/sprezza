// Fatia 11: lista dos Quadros Operacionais (§6.2). PMO vê todos; os demais, os
// quadros em que são membros. O servidor decide; a tela só esconde o botão.
import { isPmoRole } from "@sprezza/shared";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { FolderKanban, Kanban, Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { OPS_BOARD_ROLE_LABELS, type RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { api } from "../lib/api";
import { asRuleError } from "../lib/format";
import { useSession } from "../lib/session";
import { useOpsBoards, useOpsMutation, type OpsBoard } from "../lib/ops";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { Dialog } from "../components/Dialog";
import { StatusPill } from "../components/StatusPill";
import { SelectField, TextField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { useCompanies } from "../lib/workspace";
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";
import type { Project } from "./ProjectsPage";

/** Campo "Projeto vinculado" (OPS-08): vazio = quadro independente. Só projetos ativos. */
export function ProjectLinkField({ projects, value, onChange }: { projects: Project[]; value: string; onChange: (v: string) => void }) {
  const options = projects.filter((p) => p.status === "active" || p.id === value);
  return (
    <SelectField
      label={t.ui.boards.project}
      hint={t.ui.boards.projectHint}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={[{ value: "", label: t.ui.boards.noProject }, ...options.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))]}
    />
  );
}

const o = t.ops;

type LinkFilter = "all" | "linked" | "independent";

export function OpsBoardsPage() {
  const boards = useOpsBoards();
  const { can } = useSession();
  const [params, setParams] = useSearchParams();
  // "Novo quadro do projeto" chega aqui com ?novo=1&projeto=<id> (OPS-08).
  const [creating, setCreating] = useState(params.get("novo") === "1" && can("createOpsBoard"));
  const presetProject = params.get("projeto");
  const [filter, setFilter] = useState<LinkFilter>("all");
  const navigate = useNavigate();
  const all = boards.data ?? [];
  const list = all.filter((b) => filter === "all" || (filter === "linked" ? !!b.project : !b.project));
  const filters: [LinkFilter, string, number][] = [
    ["all", t.ui.boards.filterAll, all.length],
    ["linked", t.ui.boards.filterLinked, all.filter((b) => b.project).length],
    ["independent", t.ui.boards.filterIndependent, all.filter((b) => !b.project).length],
  ];
  return (
    <>
      <PageHeader
        title={o.title}
        subtitle={o.subtitle}
        actions={
          can("createOpsBoard") && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden />
              {o.newBoard}
            </Button>
          )
        }
      />
      {boards.error && <BlockedPanel error={asRuleError(boards.error)} />}
      {boards.isLoading && <p className="m-0 text-text-muted">{t.common.loading}</p>}
      {all.length > 0 && (
        <div role="group" aria-label={t.ui.boards.project} className="flex flex-wrap gap-2">
          {filters.map(([k, label, n]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
              className={
                "inline-flex items-center gap-2 h-9 pl-3.5 pr-2 rounded-pill border text-label cursor-pointer transition-colors duration-150 " +
                (filter === k ? "bg-selected border-selected text-on-selected" : "bg-surface border-border text-text hover:border-border-strong")
              }
            >
              {label}
              <span className={`min-w-6 h-6 px-1.5 grid place-items-center rounded-pill text-caption num ${filter === k ? "bg-on-selected/15" : "bg-surface-muted text-text-muted"}`}>{n}</span>
            </button>
          ))}
        </div>
      )}
      {boards.isSuccess && list.length === 0 && (
        <div className="bg-surface border border-border rounded-lg px-3 py-6 text-center text-text-muted">{o.empty}</div>
      )}
      <ul className="m-0 p-0 list-none grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
        {list.map((b) => (
          <li key={b.id}>
            <Link
              to={`/quadros/${b.id}`}
              className="flex flex-col gap-3 h-full bg-surface border border-border rounded-lg p-5 text-text no-underline transition-[border-color,box-shadow,transform] duration-200 ease-standard hover:border-type-ops hover:shadow-lift hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <div className="flex items-start gap-3">
                <span className="grid place-items-center size-10 shrink-0 rounded-[12px] bg-type-ops-soft text-type-ops">
                  <Kanban size={19} aria-hidden />
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="text-[17px] leading-[22px] font-semibold tracking-[-0.01em] truncate">{b.name}</span>
                  <span className="text-caption text-text-muted">{b.department ?? "—"}</span>
                </span>
              </div>
              {b.project ? (
                <span className="inline-flex items-center gap-1.5 w-fit max-w-full h-7 px-2.5 rounded-pill bg-surface-muted text-caption font-medium">
                  <FolderKanban size={13} aria-hidden className="shrink-0 text-text-muted" />
                  <span className="num text-text-muted">{b.project.code}</span>
                  <span className="truncate">{b.project.name}</span>
                </span>
              ) : (
                <span className="text-caption text-text-muted">{t.ui.boards.independent}</span>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-auto">
                <span className="text-label num">{o.cards(b.cardCount)}</span>
                <StatusPill tone={b.wipEffective ? "accent" : "neutral"}>{b.wipEffective ? o.wipOn : o.wipOff}</StatusPill>
                <span className="text-caption text-text-muted">{b.myRole ? OPS_BOARD_ROLE_LABELS[b.myRole] : o.pmoView}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {creating && (
        <NewBoardDialog
          projectId={presetProject}
          onClose={() => {
            setCreating(false);
            if (params.get("novo")) setParams({}, { replace: true });
          }}
          // Vindo do projeto, o quadro novo substitui esta entrada: "Voltar" leva de volta ao projeto.
          onCreated={(id) => navigate(`/quadros/${id}`, { replace: params.get("novo") === "1" })}
        />
      )}
    </>
  );
}

function NewBoardDialog({ projectId: preset, onClose, onCreated }: { projectId: string | null; onClose: () => void; onCreated: (id: string) => void }) {
  const { session, can } = useSession();
  const askOwner = isPmoRole(session?.user.globalRole ?? "viewer");
  // GRP-03: o PMO do grupo escolhe a empresa do quadro; os demais criam na sua.
  const companies = useCompanies();
  const chooseCompany = can("manageCompanies") && (companies.data?.length ?? 0) > 0;
  const [companyId, setCompanyId] = useState("");
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), enabled: askOwner, retry: false });
  const toast = useToast();
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [wip, setWip] = useState(false);
  const [projectId, setProjectId] = useState(preset ?? "");
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects"), retry: false });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const create = useOpsMutation(null, (body: object) => api<OpsBoard>("POST", "/api/ops-boards", body));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const b = await create.mutateAsync({
        name,
        department: department.trim() || null,
        wipEnforced: wip,
        ...(projectId ? { projectId } : {}),
        ...(ownerId ? { ownerPersonId: ownerId } : {}),
        ...(companyId ? { companyId } : {}),
      });
      toast(o.created);
      onCreated(b.id);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={o.newBoard}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={o.name} value={name} onChange={(e) => setName(e.target.value)} required />
        <TextField label={o.department} value={department} onChange={(e) => setDepartment(e.target.value)} />
        {askOwner && (
          <SelectField
            label={o.owner}
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            required
            options={[{ value: "", label: o.chooseOwner }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
        )}
        {chooseCompany && (
          <SelectField label={t.companies.company} value={companyId} onChange={(e) => setCompanyId(e.target.value)}
            options={[{ value: "", label: t.companies.group }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
        )}
        <ProjectLinkField projects={projects.data ?? []} value={projectId} onChange={setProjectId} />
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input type="checkbox" checked={wip} onChange={(e) => setWip(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
          <span className="flex flex-col gap-0.5">
            <span className="text-label">{o.wip}</span>
            <span className="text-caption text-text-muted">{o.wipHint}</span>
          </span>
        </label>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            {o.newBoard}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
