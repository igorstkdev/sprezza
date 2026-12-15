import { useState } from "react";
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { asKind, kindStyle } from "../components/brand";
import type { Project } from "./ProjectsPage";
import { PageHeader } from "../layout/AppLayout";
import {
  useArchivePortfolio,
  useArchiveProgram,
  usePortfolios,
  usePrograms,
  useSavePortfolio,
  useSaveProgram,
  useSetProjectProgram,
  type Portfolio,
  type Program,
} from "../lib/portfolio";
import { asRuleError } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { Dialog } from "../components/Dialog";
import { SelectField, TextAreaField, TextField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

const p = t.portfoliosPage;

type Editing =
  | { kind: "portfolio"; item: Portfolio | null }
  | { kind: "program"; item: Program | null; portfolioId?: string }
  | { kind: "archive"; what: "portfolio" | "program"; id: string; name: string };

export function PortfoliosPage() {
  const portfolios = usePortfolios();
  const programs = usePrograms();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects") });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [assigning, setAssigning] = useState<Project | null>(null);
  const list = portfolios.data ?? [];
  const progs = programs.data ?? [];
  const active = (projects.data ?? []).filter((x) => x.status === "active");
  const byProgram = (id: string) => active.filter((x) => x.programId === id);
  const unassigned = active.filter((x) => !x.programId);

  return (
    <>
      <PageHeader
        title={p.title}
        subtitle={p.subtitle}
        actions={
          <div className="flex gap-2">
            <Button onClick={() => setEditing({ kind: "program", item: null })} disabled={list.length === 0}>
              {p.newProgram}
            </Button>
            <Button variant="primary" onClick={() => setEditing({ kind: "portfolio", item: null })}>
              {p.newPortfolio}
            </Button>
          </div>
        }
      />
      {/* Pedido do Igor (14/12/2026): deixar claro como o projeto entra no portfólio. */}
      <section aria-label={t.portfolioHelp.title} className="flex flex-col gap-3 p-5 bg-surface border border-border rounded-lg">
        <h2 className="m-0 text-card-title">{t.portfolioHelp.title}</h2>
        <ol className="m-0 p-0 list-none grid gap-3 md:grid-cols-3">
          {t.portfolioHelp.steps.map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="grid place-items-center size-7 shrink-0 rounded-full bg-selected text-on-selected text-label num">{i + 1}</span>
              <span className="text-text-muted">{step}</span>
            </li>
          ))}
        </ol>
      </section>
      {portfolios.error && <BlockedPanel error={asRuleError(portfolios.error)} />}
      {programs.error && <BlockedPanel error={asRuleError(programs.error)} />}
      {portfolios.isLoading && <p className="m-0 text-text-muted">{t.common.loading}</p>}
      {portfolios.isSuccess && list.length === 0 && (
        <div className="bg-surface border border-border rounded-lg px-3 py-6 text-center text-text-muted">{p.empty}</div>
      )}
      <div className="flex flex-col gap-4">
        {list.map((pf) => {
          const mine = progs.filter((g) => g.portfolioId === pf.id);
          return (
            <section key={pf.id} className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={pf.name}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h2 className="m-0 text-subtitle">{pf.name}</h2>
                  {pf.description && <p className="m-0 text-text-muted">{pf.description}</p>}
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button size="sm" onClick={() => setEditing({ kind: "program", item: null, portfolioId: pf.id })}>
                    {p.newProgram}
                  </Button>
                  <Button size="sm" onClick={() => setEditing({ kind: "portfolio", item: pf })}>
                    {t.common.edit}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => setEditing({ kind: "archive", what: "portfolio", id: pf.id, name: pf.name })}>
                    {p.archive}
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <h3 className="m-0 text-label text-text-muted">{p.programs}</h3>
                {mine.length === 0 ? (
                  <span className="text-caption text-text-muted">{p.noPrograms}</span>
                ) : (
                  <ul className="m-0 p-0 list-none flex flex-col">
                    {mine.map((g) => (
                      <li key={g.id} className="flex flex-col gap-2 py-2.5 border-b border-border last:border-b-0">
                        <div className="flex items-center justify-between gap-3">
                        <span className="flex items-baseline gap-2">
                          <span className="font-medium">{g.name}</span>
                          <span className="text-caption text-text-muted">{t.portfolioHelp.projects(byProgram(g.id).length)}</span>
                        </span>
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "program", item: g })}>
                            {t.common.edit}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "archive", what: "program", id: g.id, name: g.name })}>
                            {p.archive}
                          </Button>
                        </div>
                        </div>
                        {byProgram(g.id).length === 0 ? (
                          <span className="text-caption text-text-muted">{t.portfolioHelp.noProjects}</span>
                        ) : (
                          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                            {byProgram(g.id).map((x) => <MiniProject key={x.id} project={x} onMove={() => setAssigning(x)} />)}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {unassigned.length > 0 && progs.length > 0 && (
        <section aria-label={t.portfolioHelp.unassigned} className="flex flex-col gap-3 p-5 rounded-lg border border-dashed border-border-strong">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-subtitle">{t.portfolioHelp.unassigned}</h2>
            <p className="m-0 text-text-muted">{t.portfolioHelp.unassignedHint}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {unassigned.map((x) => <MiniProject key={x.id} project={x} onMove={() => setAssigning(x)} />)}
          </div>
        </section>
      )}
      {assigning && <AssignDialog project={assigning} programs={progs} onClose={() => setAssigning(null)} />}
      {editing?.kind === "portfolio" && <PortfolioDialog item={editing.item} onClose={() => setEditing(null)} />}
      {editing?.kind === "program" && <ProgramDialog item={editing.item} portfolios={list} defaultPortfolioId={editing.portfolioId} onClose={() => setEditing(null)} />}
      {editing?.kind === "archive" && <ArchiveDialog what={editing.what} id={editing.id} name={editing.name} onClose={() => setEditing(null)} />}
    </>
  );
}

function PortfolioDialog({ item, onClose }: { item: Portfolio | null; onClose: () => void }) {
  const save = useSavePortfolio();
  const toast = useToast();
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await save.mutateAsync({ id: item?.id, name, description: description.trim() || null });
      toast(p.saved);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={item ? p.editPortfolio : p.newPortfolio}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={p.name} value={name} onChange={(e) => setName(e.target.value)} required />
        <TextAreaField label={p.description} value={description} onChange={(e) => setDescription(e.target.value)} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {p.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ProgramDialog({
  item,
  portfolios,
  defaultPortfolioId,
  onClose,
}: {
  item: Program | null;
  portfolios: Portfolio[];
  defaultPortfolioId?: string;
  onClose: () => void;
}) {
  const save = useSaveProgram();
  const toast = useToast();
  const [name, setName] = useState(item?.name ?? "");
  const [portfolioId, setPortfolioId] = useState(item?.portfolioId ?? defaultPortfolioId ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await save.mutateAsync({ id: item?.id, name, portfolioId });
      toast(p.saved);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={item ? p.editProgram : p.newProgram}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={p.name} value={name} onChange={(e) => setName(e.target.value)} required />
        <SelectField
          label={p.portfolio}
          value={portfolioId}
          onChange={(e) => setPortfolioId(e.target.value)}
          required
          options={[{ value: "", label: p.choosePortfolio }, ...portfolios.map((x) => ({ value: x.id, label: x.name }))]}
        />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {p.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ArchiveDialog({ what, id, name, onClose }: { what: "portfolio" | "program"; id: string; name: string; onClose: () => void }) {
  const archivePortfolio = useArchivePortfolio();
  const archiveProgram = useArchiveProgram();
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const pending = archivePortfolio.isPending || archiveProgram.isPending;

  async function confirm() {
    setError(null);
    try {
      if (what === "portfolio") await archivePortfolio.mutateAsync(id);
      else await archiveProgram.mutateAsync(id);
      toast(p.archivedToast);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={what === "portfolio" ? p.archivePortfolioTitle : p.archiveProgramTitle} description={p.archiveConfirm(name)}>
      {error && <BlockedPanel error={error} />}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="danger" onClick={() => void confirm()} disabled={pending}>
          {p.archive}
        </Button>
      </div>
    </Dialog>
  );
}

/** Projeto dentro do programa: tipo, código, nome e o atalho para trocar o programa. */
function MiniProject({ project: x, onMove }: { project: Project; onMove: () => void }) {
  return (
    <div className="group flex items-center gap-2.5 px-3 py-2 rounded-md bg-surface-muted">
      <span className={`size-2 shrink-0 rounded-full ${kindStyle[asKind(x.type)].fill}`} aria-hidden />
      <Link to={`/projetos/${x.id}`} className="flex-1 min-w-0 truncate text-text no-underline hover:underline">
        <span className="text-caption text-text-muted num mr-1.5">{x.code}</span>{x.name}
      </Link>
      <Button size="sm" variant="ghost" onClick={onMove} aria-label={`${t.portfolioHelp.pick}: ${x.name}`}>
        <ArrowRightLeft size={14} aria-hidden />
      </Button>
    </div>
  );
}

function AssignDialog({ project, programs, onClose }: { project: Project; programs: Program[]; onClose: () => void }) {
  const save = useSetProjectProgram(project.id);
  const toast = useToast();
  const qc = useQueryClient();
  const [programId, setProgramId] = useState(project.programId ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  return (
    <Dialog open onClose={onClose} title={t.portfolioHelp.pick} description={`${project.code} ${project.name}`}>
      <form className="flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await save.mutateAsync(programId || null);
          void qc.invalidateQueries({ queryKey: ["projects"] });
          toast(t.projectProgram.saved);
          onClose();
        } catch (err) {
          setError(asRuleError(err));
        }
      }}>
        <SelectField label={t.portfolioHelp.pick} value={programId} onChange={(e) => setProgramId(e.target.value)}
          options={[{ value: "", label: t.projectProgram.noProgramOption }, ...programs.map((g) => ({ value: g.id, label: `${g.name} · ${g.portfolioName}` }))]} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>{t.common.save}</Button>
        </div>
      </form>
    </Dialog>
  );
}
