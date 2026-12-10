import { useState } from "react";
import type { RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import {
  useArchivePortfolio,
  useArchiveProgram,
  usePortfolios,
  usePrograms,
  useSavePortfolio,
  useSaveProgram,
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
  const [editing, setEditing] = useState<Editing | null>(null);
  const list = portfolios.data ?? [];
  const progs = programs.data ?? [];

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
                      <li key={g.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-border last:border-b-0">
                        <span>{g.name}</span>
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "program", item: g })}>
                            {t.common.edit}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: "archive", what: "program", id: g.id, name: g.name })}>
                            {p.archive}
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          );
        })}
      </div>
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
