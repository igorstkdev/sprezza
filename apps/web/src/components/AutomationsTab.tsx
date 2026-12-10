import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AUTOMATION_ACTION_LABELS,
  AUTOMATION_ACTIONS,
  AUTOMATION_RUN_STATUS_LABELS,
  AUTOMATION_TRIGGERS,
  AUTOMATION_TRIGGER_LABELS,
  DUE_SOON_MAX_DAYS,
  type AutomationAction,
  type AutomationActionKind,
  type AutomationTrigger,
  type RuleErrorBody,
} from "@sprezza/shared";
import { api } from "../lib/api";
import {
  useArchiveAutomation,
  useAutomations,
  useCreateAutomation,
  useReminders,
  useSetReminders,
  useUpdateAutomation,
  type AutomationDto,
  type AutomationRunDto,
} from "../lib/automations";
import { useWbs } from "../lib/traditional";
import { useSimpleStatuses } from "../lib/tasks";
import { asRuleError, fmtDateTime } from "../lib/format";
import { Button } from "./Button";
import { BlockedPanel } from "./BlockedPanel";
import { DataGrid } from "./DataGrid";
import { Dialog } from "./Dialog";
import { StatusPill } from "./StatusPill";
import { SelectField, TextField } from "./TextField";
import { useToast } from "./Toast";
import { t } from "../i18n/pt-BR";

interface Member {
  id: string;
  personId: string;
  personName: string;
}

function useMembers(projectId: string) {
  return useQuery({ queryKey: ["members", projectId], queryFn: () => api<Member[]>("GET", `/api/projects/${projectId}/members`) });
}

/** Mapa personId -> nome (sem repetir pessoa com mais de um papel). */
function memberOptions(members: Member[] | undefined) {
  const seen = new Map<string, string>();
  for (const m of members ?? []) if (!seen.has(m.personId)) seen.set(m.personId, m.personName);
  return [...seen].map(([value, label]) => ({ value, label }));
}

function RemindersCard({ projectId }: { projectId: string }) {
  const q = useReminders(projectId);
  const save = useSetReminders(projectId);
  const toast = useToast();
  const [days, setDays] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  useEffect(() => {
    if (q.data) setDays(String(q.data.dueSoonDays));
  }, [q.data]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await save.mutateAsync(Number(days));
      toast(t.auto.remindersSaved);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <form onSubmit={submit} className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3">
      <h2 className="m-0 text-subtitle">{t.auto.remindersTitle}</h2>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      <div className="flex items-center gap-3 flex-wrap">
        <label htmlFor="rem-days" className="text-label">
          {t.auto.remindersLead}
        </label>
        <input
          id="rem-days"
          aria-label={t.auto.remindersLabel}
          type="number"
          min={1}
          max={DUE_SOON_MAX_DAYS}
          step={1}
          inputMode="numeric"
          value={days}
          disabled={!q.data?.canManage}
          onChange={(e) => setDays(e.target.value)}
          className="h-10 w-20 px-3 rounded-md border border-border-strong bg-surface text-text num focus:outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft disabled:bg-surface-muted"
        />
        <span className="text-label">{t.auto.remindersDays}</span>
        {q.data?.canManage && (
          <Button type="submit" variant="primary" size="sm" disabled={save.isPending}>
            {t.auto.remindersSave}
          </Button>
        )}
      </div>
      {error && <BlockedPanel error={error} />}
    </form>
  );
}

function WorkPackageSelect({ projectId, value, onChange }: { projectId: string; value: string; onChange: (v: string) => void }) {
  const wbs = useWbs(projectId);
  const packages = (wbs.data ?? []).filter((n) => n.kind === "work_package");
  return (
    <SelectField
      label={t.auto.fieldWorkPackage}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={[{ value: "", label: t.auto.chooseWorkPackage }, ...packages.map((n) => ({ value: n.id, label: `${n.code} · ${n.name}` }))]}
    />
  );
}

function StatusSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const statuses = useSimpleStatuses();
  return (
    <SelectField
      label={t.auto.fieldStatus}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={[{ value: "", label: t.auto.chooseStatus }, ...(statuses.data ?? []).map((s) => ({ value: s.id, label: s.name }))]}
    />
  );
}

function NewAutomationDialog({ projectId, projectType, onClose }: { projectId: string; projectType: string; onClose: () => void }) {
  const create = useCreateAutomation(projectId);
  const members = useMembers(projectId);
  const toast = useToast();
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<AutomationTrigger>("task_created");
  const [nameContains, setNameContains] = useState("");
  const [kind, setKind] = useState<AutomationActionKind>("notify");
  const [role, setRole] = useState("manager");
  const [message, setMessage] = useState("");
  const [taskName, setTaskName] = useState("");
  const [wbsNodeId, setWbsNodeId] = useState("");
  const [personId, setPersonId] = useState("");
  const [tag, setTag] = useState("");
  const [statusId, setStatusId] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  const withWbs = projectType === "traditional" || projectType === "hybrid";
  // Só apresentação: o servidor aplica a AUT-02.
  const kinds = AUTOMATION_ACTIONS.filter((k) => k !== "set_status" || projectType === "simple");

  function buildAction(): AutomationAction {
    switch (kind) {
      case "notify":
        return { kind, role: role as "manager" | "sponsor" | "team" | "responsible", message };
      case "create_task":
        return withWbs ? { kind, name: taskName, wbsNodeId } : { kind, name: taskName };
      case "assign":
        return { kind, personId };
      case "tag":
        return { kind, tag };
      case "set_status":
        return { kind, statusId };
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await create.mutateAsync({
        name,
        trigger: nameContains.trim() ? { kind: trigger, nameContains: nameContains.trim() } : { kind: trigger },
        actions: [buildAction()],
      });
      toast(t.auto.created);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.auto.dialogTitle} description={t.auto.helper} width={520}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.auto.fieldName} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField
          label={t.auto.fieldTrigger}
          value={trigger}
          onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
          options={AUTOMATION_TRIGGERS.map((k) => ({ value: k, label: AUTOMATION_TRIGGER_LABELS[k] }))}
        />
        <TextField label={t.auto.fieldNameContains} maxLength={80} value={nameContains} onChange={(e) => setNameContains(e.target.value)} />
        <SelectField
          label={t.auto.fieldAction}
          value={kind}
          onChange={(e) => setKind(e.target.value as AutomationActionKind)}
          options={kinds.map((k) => ({ value: k, label: AUTOMATION_ACTION_LABELS[k] }))}
        />
        {kind === "notify" && (
          <>
            <SelectField
              label={t.auto.fieldRole}
              value={role}
              onChange={(e) => setRole(e.target.value)}
              options={Object.entries(t.auto.roles).map(([value, label]) => ({ value, label }))}
            />
            <TextField label={t.auto.fieldMessage} required maxLength={200} value={message} onChange={(e) => setMessage(e.target.value)} />
          </>
        )}
        {kind === "create_task" && (
          <>
            <TextField label={t.auto.fieldTaskName} required maxLength={200} value={taskName} onChange={(e) => setTaskName(e.target.value)} />
            {withWbs && <WorkPackageSelect projectId={projectId} value={wbsNodeId} onChange={setWbsNodeId} />}
          </>
        )}
        {kind === "assign" && (
          <SelectField
            label={t.auto.fieldPerson}
            value={personId}
            onChange={(e) => setPersonId(e.target.value)}
            options={[{ value: "", label: t.auto.choosePerson }, ...memberOptions(members.data)]}
          />
        )}
        {kind === "tag" && <TextField label={t.auto.fieldTag} required maxLength={40} value={tag} onChange={(e) => setTag(e.target.value)} />}
        {kind === "set_status" && <StatusSelect value={statusId} onChange={setStatusId} />}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            {t.auto.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Aba "Automações" de todo tipo de projeto. Só exibe e chama a API; AUT-02 a 04 moram no servidor. */
export function AutomationsTab({ projectId, projectType }: { projectId: string; projectType: string }) {
  const q = useAutomations(projectId);
  const update = useUpdateAutomation(projectId);
  const archive = useArchiveAutomation(projectId);
  const members = useMembers(projectId);
  const statuses = useSimpleStatuses();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const canManage = q.data?.canManage ?? false;

  const personName = (id: string) => memberOptions(members.data).find((m) => m.value === id)?.label ?? "—";

  function summary(a: AutomationAction): string {
    switch (a.kind) {
      case "notify":
        return t.auto.summary.notify(t.auto.roles[a.role] ?? a.role, a.message);
      case "create_task":
        return t.auto.summary.create_task(a.name);
      case "assign":
        return t.auto.summary.assign(personName(a.personId));
      case "tag":
        return t.auto.summary.tag(a.tag);
      case "set_status":
        return t.auto.summary.set_status(statuses.data?.find((s) => s.id === a.statusId)?.name ?? "—");
    }
  }

  async function run(fn: () => Promise<unknown>, ok: string) {
    setError(null);
    try {
      await fn();
      toast(ok);
    } catch (e) {
      setError(asRuleError(e));
    }
  }

  const autoCols: ColumnDef<AutomationDto, unknown>[] = [
    { header: t.auto.colName, accessorKey: "name" },
    {
      header: t.auto.colWhen,
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span>{AUTOMATION_TRIGGER_LABELS[row.original.trigger.kind]}</span>
          {row.original.trigger.nameContains && <span className="text-caption text-text-muted">{t.auto.filterNameContains(row.original.trigger.nameContains)}</span>}
        </div>
      ),
    },
    {
      header: t.auto.colDo,
      cell: ({ row }) => (
        <ul className="m-0 p-0 list-none flex flex-col gap-0.5">
          {row.original.actions.map((a, i) => (
            <li key={i}>{summary(a)}</li>
          ))}
        </ul>
      ),
    },
    { header: t.auto.colAuthor, cell: ({ row }) => row.original.createdByName ?? "—" },
    {
      header: t.auto.colActive,
      cell: ({ row }) => (
        <input
          type="checkbox"
          role="switch"
          aria-label={t.auto.toggle(row.original.name)}
          checked={row.original.active}
          disabled={!canManage || update.isPending}
          onChange={(e) => void run(() => update.mutateAsync({ id: row.original.id, active: e.target.checked }), t.auto.toggled)}
          className="size-4 accent-accent cursor-pointer disabled:cursor-not-allowed"
        />
      ),
    },
    {
      header: t.auto.colActions,
      cell: ({ row }) =>
        canManage ? (
          <Button size="sm" disabled={archive.isPending} onClick={() => void run(() => archive.mutateAsync(row.original.id), t.auto.archived)}>
            {t.auto.archive}
          </Button>
        ) : null,
    },
  ];

  const runCols: ColumnDef<AutomationRunDto, unknown>[] = [
    { header: t.auto.colDate, cell: ({ row }) => <span className="num">{fmtDateTime(row.original.startedAt)}</span> },
    { header: t.auto.colAutomation, accessorKey: "automationName" },
    { header: t.auto.colLevel, cell: ({ row }) => <span className="num">{row.original.depth}</span> },
    {
      header: t.auto.colStatus,
      cell: ({ row }) => <StatusPill tone={t.auto.runTone[row.original.status] ?? "neutral"}>{AUTOMATION_RUN_STATUS_LABELS[row.original.status] ?? row.original.status}</StatusPill>,
    },
    {
      header: t.auto.colDetail,
      cell: ({ row }) => {
        const d = row.original.detail ?? {};
        const text = [d.message, d.reason].filter(Boolean).join(" ");
        return (
          <div className="flex flex-col">
            {d.code && <span className="num text-caption text-text-muted">{d.code}</span>}
            {text && <span>{text}</span>}
            {d.missing && d.missing.length > 0 && <span className="text-caption text-text-muted">{d.missing.join("; ")}</span>}
          </div>
        );
      },
    },
  ];

  return (
    <>
      <RemindersCard projectId={projectId} />
      <div className="flex items-end justify-between gap-6">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-subtitle">{t.auto.listTitle}</h2>
          <p className="m-0 text-text-muted">{t.auto.helper}</p>
        </div>
        {canManage && (
          <Button variant="primary" onClick={() => setCreating(true)}>
            {t.auto.newAction}
          </Button>
        )}
      </div>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {error && <BlockedPanel error={error} />}
      <DataGrid data={q.data?.items ?? []} columns={autoCols} empty={t.auto.empty} />
      <h2 className="m-0 text-subtitle">{t.auto.historyTitle}</h2>
      <DataGrid data={q.data?.runs ?? []} columns={runCols} empty={t.auto.historyEmpty} />
      {creating && <NewAutomationDialog projectId={projectId} projectType={projectType} onClose={() => setCreating(false)} />}
    </>
  );
}
