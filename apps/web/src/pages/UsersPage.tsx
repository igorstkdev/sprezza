// Tela de usuários do Administrador (§2.6). Toda regra é do servidor;
// a tela só mostra a recusa no BlockedPanel.
import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { GLOBAL_ROLES, type GlobalRole, type PublicUser, type RuleErrorBody } from "@sprezza/shared";
import { api, ApiError } from "../lib/api";
import { auditActor } from "../lib/format";
import { useSession } from "../lib/session";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { StatusPill } from "../components/StatusPill";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { useToast } from "../components/Toast";
import { useCompanies } from "../lib/workspace";
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";

interface AuditEntry {
  id: string;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  actorName: string | null;
  /** AUT-03: escrita feita por automação. */
  automationName?: string | null;
  occurredAt: string;
}

const allRoleOptions = GLOBAL_ROLES.map((r) => ({ value: r, label: t.roles[r] }));
/** USR-08: o perfil Proprietário só aparece para quem é Proprietário (o servidor confere). */
function useRoleOptions() {
  const { session } = useSession();
  return session?.user.globalRole === "owner" ? allRoleOptions : allRoleOptions.filter((o) => o.value !== "owner");
}
const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : t.users.never;

function asRuleError(e: unknown): RuleErrorBody {
  return e instanceof ApiError ? e.body : { code: "VALIDATION", message: t.common.error, missing: [] };
}

function StatusCell({ u }: { u: PublicUser }) {
  if (!u.active) return <StatusPill tone="neutral">{t.users.inactive}</StatusPill>;
  if (u.lockedUntil && new Date(u.lockedUntil) > new Date()) return <StatusPill tone="critical">{t.users.locked}</StatusPill>;
  if (u.mustChangePassword) return <StatusPill tone="warn">{t.users.pendingPassword}</StatusPill>;
  return <StatusPill tone="good">{t.users.active}</StatusPill>;
}

/** Resumo legível de uma linha de auditoria do usuário. */
function describe(e: AuditEntry): string {
  const b = e.before ?? {};
  const a = e.after ?? {};
  if (e.action === "insert") return "Usuário criado";
  const parts: string[] = [];
  if (b.global_role !== a.global_role) parts.push(`Perfil: ${t.roles[b.global_role as GlobalRole]} → ${t.roles[a.global_role as GlobalRole]}`);
  if (b.active !== a.active) parts.push(a.active ? "Reativado" : "Desativado");
  if (a.password_changed) parts.push("Senha redefinida");
  if (b.theme !== a.theme || b.density !== a.density) parts.push("Preferências de exibição");
  return parts.join("; ") || "Alteração de cadastro";
}

export function UsersPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { session } = useSession();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [creating, setCreating] = useState(false);
  const [roleFor, setRoleFor] = useState<PublicUser | null>(null);
  const [resetFor, setResetFor] = useState<PublicUser | null>(null);
  const [historyFor, setHistoryFor] = useState<PublicUser | null>(null);

  const users = useQuery({ queryKey: ["users"], queryFn: () => api<PublicUser[]>("GET", "/api/users") });

  const action = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown }) => api<PublicUser>("POST", url, body),
    onSuccess: () => {
      setError(null);
      toast(t.users.updated);
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => setError(asRuleError(e)),
  });

  const columns = useMemo<ColumnDef<PublicUser, unknown>[]>(
    () => [
      { header: t.users.person, accessorKey: "personName" },
      { header: t.users.username, accessorKey: "username", cell: (c) => <span className="num">{String(c.getValue())}</span> },
      { header: t.users.role, accessorKey: "globalRole", cell: (c) => t.roles[c.getValue() as GlobalRole] },
      { header: t.users.status, id: "status", cell: (c) => <StatusCell u={c.row.original} /> },
      { header: t.users.lastLogin, accessorKey: "lastLoginAt", cell: (c) => <span className="num whitespace-nowrap">{dateTime(c.getValue() as string | null)}</span> },
      {
        header: () => <span className="sr-only">{t.users.actions}</span>,
        id: "actions",
        cell: (c) => {
          const u = c.row.original;
          const self = u.id === session?.user.id;
          return (
            <div className="flex justify-end gap-1">
              {!self && (
                <Button size="sm" variant="ghost" onClick={() => setRoleFor(u)}>
                  {t.users.changeRole}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setResetFor(u)}>
                {t.users.resetPassword}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => action.mutate({ url: `/api/users/${u.id}/revoke-sessions` })}>
                {t.users.revokeSessions}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setHistoryFor(u)}>
                {t.users.history}
              </Button>
              {u.active ? (
                <Button size="sm" variant="danger" onClick={() => action.mutate({ url: `/api/users/${u.id}/deactivate` })}>
                  {t.users.deactivate}
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => action.mutate({ url: `/api/users/${u.id}/reactivate` })}>
                  {t.users.reactivate}
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [action, session?.user.id],
  );

  return (
    <>
      <PageHeader
        title={t.users.title}
        subtitle={t.users.subtitle}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            {t.users.new}
          </Button>
        }
      />
      {error && <BlockedPanel error={error} />}
      {users.error && <BlockedPanel error={asRuleError(users.error)} />}
      {users.data && <DataGrid data={users.data} columns={columns} empty={t.users.noHistory} />}

      <CreateUserDialog open={creating} onClose={() => setCreating(false)} users={users.data ?? []} />
      {roleFor && <RoleDialog user={roleFor} onClose={() => setRoleFor(null)} />}
      {resetFor && <ResetDialog user={resetFor} onClose={() => setResetFor(null)} />}
      {historyFor && <HistoryDialog user={historyFor} onClose={() => setHistoryFor(null)} />}
    </>
  );
}

function CreateUserDialog({ open, onClose, users }: { open: boolean; onClose: () => void; users: PublicUser[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), enabled: open });
  const taken = new Set(users.map((u) => u.personId));
  const available = (persons.data ?? []).filter((p) => !taken.has(p.id));
  const [personId, setPersonId] = useState("");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<GlobalRole>("contributor");
  const roleOptions = useRoleOptions();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("POST", "/api/users", { personId, username, globalRole: role, temporaryPassword: password });
      toast(t.users.created, { message: username });
      void qc.invalidateQueries({ queryKey: ["users"] });
      setPersonId("");
      setUsername("");
      setPassword("");
      setError(null);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t.users.new}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField
          label={t.users.person}
          value={personId}
          onChange={(e) => setPersonId(e.target.value)}
          required
          options={[{ value: "", label: t.users.choosePerson }, ...available.map((p) => ({ value: p.id, label: p.name }))]}
        />
        <TextField label={t.users.username} value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" />
        <SelectField label={t.users.role} value={role} onChange={(e) => setRole(e.target.value as GlobalRole)} options={roleOptions} />
        <TextField label={t.users.temporaryPassword} value={password} onChange={(e) => setPassword(e.target.value)} hint={t.changePassword.hint} required autoComplete="new-password" />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.users.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.users.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function RoleDialog({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [role, setRole] = useState<GlobalRole>(user.globalRole);
  const [scope, setScope] = useState(user.companyScopeId ?? "");
  const roleOptions = useRoleOptions();
  const companies = useCompanies();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("PATCH", `/api/users/${user.id}/role`, { globalRole: role, companyScopeId: role === "pmo" && scope ? scope : null });
      toast(t.users.updated);
      void qc.invalidateQueries({ queryKey: ["users"] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }
  return (
    <Dialog open onClose={onClose} title={t.users.changeRole} description={user.personName}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <SelectField label={t.users.role} value={role} onChange={(e) => setRole(e.target.value as GlobalRole)} options={roleOptions} />
        {role === "pmo" && (companies.data?.length ?? 0) > 0 && (
          <SelectField label={t.companies.scope} hint={t.companies.scopeHint} value={scope} onChange={(e) => setScope(e.target.value)}
            options={[{ value: "", label: t.companies.scopeGroup }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
        )}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.users.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.users.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ResetDialog({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("POST", `/api/users/${user.id}/reset-password`, { temporaryPassword: password });
      toast(t.users.updated);
      void qc.invalidateQueries({ queryKey: ["users"] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }
  return (
    <Dialog open onClose={onClose} title={t.users.resetPassword} description={user.personName}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.users.temporaryPassword} value={password} onChange={(e) => setPassword(e.target.value)} hint={t.changePassword.hint} required autoComplete="new-password" />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.users.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.users.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function HistoryDialog({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["user-history", user.id],
    queryFn: () => api<AuditEntry[]>("GET", `/api/users/${user.id}/history`),
  });
  return (
    <Dialog open onClose={onClose} title={t.users.history} description={user.personName} width={560}>
      {q.data && q.data.length === 0 && <p className="m-0 text-text-muted">{t.users.noHistory}</p>}
      <ol className="m-0 p-0 list-none flex flex-col">
        {q.data?.map((e) => (
          <li key={e.id} className="flex justify-between gap-4 py-2.5 border-b border-border last:border-b-0">
            <span>{describe(e)}</span>
            <span className="text-caption text-text-muted text-right shrink-0">
              <span className="num">{dateTime(e.occurredAt)}</span>
              {(e.actorName || e.automationName) && <span className="block">{auditActor(e)}</span>}
            </span>
          </li>
        ))}
      </ol>
      <div className="flex justify-end">
        <Button onClick={onClose}>{t.users.close}</Button>
      </div>
    </Dialog>
  );
}
