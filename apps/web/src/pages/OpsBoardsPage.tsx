// Fatia 11: lista dos Quadros Operacionais (§6.2). PMO vê todos; os demais, os
// quadros em que são membros. O servidor decide; a tela só esconde o botão.
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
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
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";

const o = t.ops;

export function OpsBoardsPage() {
  const boards = useOpsBoards();
  const { can } = useSession();
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const list = boards.data ?? [];
  return (
    <>
      <PageHeader
        title={o.title}
        subtitle={o.subtitle}
        actions={
          can("createOpsBoard") && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              {o.newBoard}
            </Button>
          )
        }
      />
      {boards.error && <BlockedPanel error={asRuleError(boards.error)} />}
      {boards.isLoading && <p className="m-0 text-text-muted">{t.common.loading}</p>}
      {boards.isSuccess && list.length === 0 && (
        <div className="bg-surface border border-border rounded-lg px-3 py-6 text-center text-text-muted">{o.empty}</div>
      )}
      <ul className="m-0 p-0 list-none grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
        {list.map((b) => (
          <li key={b.id}>
            <Link
              to={`/quadros/${b.id}`}
              className="flex flex-col gap-2 h-full bg-surface border border-border rounded-lg px-5 py-4 text-text no-underline transition-colors duration-150 ease-out hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="text-card-title">{b.name}</span>
              <span className="text-caption text-text-muted">{b.department ?? "—"}</span>
              <div className="flex flex-wrap items-center gap-2 mt-auto">
                <span className="text-label num">{o.cards(b.cardCount)}</span>
                <StatusPill tone={b.wipEffective ? "accent" : "neutral"}>{b.wipEffective ? o.wipOn : o.wipOff}</StatusPill>
                <span className="text-caption text-text-muted">{b.myRole ? OPS_BOARD_ROLE_LABELS[b.myRole] : o.pmoView}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {creating && <NewBoardDialog onClose={() => setCreating(false)} onCreated={(id) => navigate(`/quadros/${id}`)} />}
    </>
  );
}

function NewBoardDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { session } = useSession();
  const askOwner = session?.user.globalRole === "pmo";
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), enabled: askOwner, retry: false });
  const toast = useToast();
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [wip, setWip] = useState(false);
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
        ...(ownerId ? { ownerPersonId: ownerId } : {}),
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
