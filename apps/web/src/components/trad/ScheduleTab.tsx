import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Gauge, Link2, Plus, Archive } from "lucide-react";
import { DEPENDENCY_TYPES, DEPENDENCY_TYPE_LABELS, type ProjectPhase, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtDate, fmtNum } from "../../lib/format";
import {
  depLabel,
  useCanEditPlan,
  useRefreshTrad,
  useSchedule,
  useWbs,
  type DepType,
  type SchedTask,
  type Schedule,
  type WbsNode,
} from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";
import { CorrectionAuditDialog } from "./CorrectionAuditDialog";

const field =
  "w-full h-8 px-2 rounded-sm border border-transparent bg-transparent text-label text-text transition-colors duration-150 ease-out " +
  "hover:border-border focus:outline-none focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent-soft disabled:opacity-60 disabled:hover:border-transparent";
const iconBtn =
  "inline-flex items-center justify-center size-7 rounded-sm border border-transparent bg-transparent text-text-muted cursor-pointer " +
  "transition-colors duration-150 ease-out hover:enabled:bg-surface-muted hover:enabled:text-text disabled:opacity-40 disabled:cursor-not-allowed";

const BASE_COLS = 13;
const EXEC_COLS = 4;

export function ScheduleTab({ projectId, phase, onOpenBaseline }: { projectId: string; phase: ProjectPhase; onOpenBaseline: () => void }) {
  const schedule = useSchedule(projectId);
  const wbs = useWbs(projectId);
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  // Muda a cada recusa para devolver os campos ao valor gravado.
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState<{ pkg: WbsNode; kind: "task" | "milestone" } | null>(null);
  const [depsFor, setDepsFor] = useState<string | null>(null);
  const [progressFor, setProgressFor] = useState<SchedTask | null>(null);
  const [auditFor, setAuditFor] = useState<SchedTask | null>(null);
  const canManage = useCanEditPlan(projectId);

  const s = schedule.data;
  // TRD-05: com baseline, o plano só muda por change request. A recusa é do servidor; aqui só some o convite.
  const baselined = !!s?.baselined;
  const canEdit = canManage && !baselined;
  const exec = phase === "execution" || phase === "closing";
  const COLS = BASE_COLS + (exec ? EXEC_COLS : 0);
  const packages = (wbs.data ?? []).filter((n) => n.kind === "work_package");

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      setError(null);
      if (done) toast(done);
    } catch (e) {
      setError(asRuleError(e));
      setVersion((v) => v + 1);
    }
    refresh();
  }
  const patch = (task: SchedTask, body: Record<string, unknown>) => act(() => api("PATCH", `/api/projects/${projectId}/schedule/tasks/${task.id}`, body));

  function move(task: SchedTask, siblings: SchedTask[], dir: -1 | 1) {
    const i = siblings.findIndex((x) => x.id === task.id);
    const j = i + dir;
    if (j < 0 || j >= siblings.length) return;
    const after = dir === -1 ? (i - 2 >= 0 ? siblings[i - 2]!.id : null) : siblings[j]!.id;
    void act(() => api("POST", `/api/projects/${projectId}/schedule/tasks/${task.id}/move`, { afterTaskId: after }));
  }

  return (
    <>
      <h2 className="m-0 text-subtitle">{t.trad.schedule.title}</h2>
      {s && (
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${s.forecastFinish ? "lg:grid-cols-4" : "lg:grid-cols-3"} gap-4`}>
          <Summary label={t.trad.schedule.start} value={s.projectStart ? fmtDate(s.projectStart) : "—"} />
          <Summary label={t.trad.schedule.finish} value={s.projectFinish ? fmtDate(s.projectFinish) : "—"} />
          <Summary label={t.trad.schedule.duration} value={t.trad.schedule.days(s.projectDuration)} />
          {s.forecastFinish && <Summary label={t.trad.exec.forecastFinish} value={fmtDate(s.forecastFinish)} />}
        </div>
      )}
      <p className="m-0 text-caption text-text-muted">{t.trad.schedule.computedHint}</p>
      {baselined && (
        <div className="bg-surface-muted border border-border rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3" data-testid="baselined-notice">
          <span className="text-label">{t.trad.exec.baselinedNotice}</span>
          <Button size="sm" onClick={onOpenBaseline}>
            {t.trad.exec.goToCr}
          </Button>
        </div>
      )}
      {error && <BlockedPanel error={error} />}
      {schedule.error && <BlockedPanel error={asRuleError(schedule.error)} />}
      {wbs.error && <BlockedPanel error={asRuleError(wbs.error)} />}
      {s && wbs.data && packages.length === 0 && <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg">{t.trad.schedule.noPackages}</p>}
      {s && packages.length > 0 && (
        <div className="relative bg-surface border border-border rounded-lg overflow-x-auto">
          <table className={`w-full border-separate border-spacing-0 ${exec ? "min-w-[1400px]" : "min-w-[1060px]"}`} aria-label={t.trad.schedule.title}>
            <thead>
              <tr>
                {[
                  [t.trad.schedule.code, "left"],
                  [t.trad.schedule.name, "left"],
                  [t.trad.schedule.milestone, "left"],
                  [t.trad.schedule.durationCol, "right"],
                  [t.trad.schedule.predecessors, "left"],
                  [t.trad.schedule.plannedStart, "left"],
                  [t.trad.schedule.plannedFinish, "left"],
                  ...(exec
                    ? [
                        [t.trad.exec.actualStart, "left"],
                        [t.trad.exec.actualFinish, "left"],
                        [t.trad.exec.percent, "right"],
                        [t.trad.exec.forecast, "left"],
                      ]
                    : []),
                  [t.trad.schedule.float, "right"],
                  [t.trad.schedule.critical, "left"],
                  [t.trad.schedule.responsible, "left"],
                  [t.trad.schedule.hours, "right"],
                  [t.trad.schedule.cost, "right"],
                  ["", "left"],
                ].map(([h, align], i) => (
                  <th
                    key={i}
                    className={`text-caption font-medium text-text-muted bg-surface-muted px-2 py-2 border-b border-border ${i === COLS - 1 ? "sticky right-0 border-l w-28" : ""} ${align === "right" ? "text-right" : "text-left"}`}
                  >
                    {h || <span className="sr-only">{t.common.actions}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {packages.map((pkg) => {
                const rows = s.tasks.filter((x) => x.wbsNodeId === pkg.id);
                return (
                  <PackageRows
                    key={pkg.id}
                    pkg={pkg}
                    rows={rows}
                    schedule={s}
                    persons={persons.data ?? []}
                    canEdit={canEdit}
                    exec={exec}
                    cols={COLS}
                    version={version}
                    onProgress={setProgressFor}
                    onAudit={setAuditFor}
                    onPatch={patch}
                    onMove={move}
                    onAdd={(kind) => setAdding({ pkg, kind })}
                    onDeps={setDepsFor}
                    onArchive={(task) => void act(() => api("DELETE", `/api/projects/${projectId}/schedule/tasks/${task.id}`), t.common.archived)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <AddTaskDialog
          projectId={projectId}
          pkg={adding.pkg}
          kind={adding.kind}
          onClose={() => setAdding(null)}
          onAdded={() => {
            toast(t.trad.schedule.taskAdded);
            setError(null);
            refresh();
          }}
        />
      )}
      {progressFor && (
        <ProgressDialog
          projectId={projectId}
          task={progressFor}
          onClose={() => setProgressFor(null)}
          onSaved={() => {
            toast(t.trad.exec.progressSaved);
            setError(null);
            refresh();
          }}
        />
      )}
      {auditFor && <CorrectionAuditDialog projectId={projectId} task={auditFor} onClose={() => setAuditFor(null)} />}
      {depsFor && s && s.tasks.some((x) => x.id === depsFor) && (
        <DepsDialog projectId={projectId} taskId={depsFor} schedule={s} canEdit={canEdit} onClose={() => setDepsFor(null)} onChanged={refresh} />
      )}
    </>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface border border-border rounded-lg px-4 py-3 flex flex-col gap-1">
      <span className="text-caption text-text-muted">{label}</span>
      <span className="text-subtitle num">{value}</span>
    </div>
  );
}

function PackageRows({
  pkg,
  rows,
  schedule,
  persons,
  canEdit,
  exec,
  cols: COLS,
  version,
  onProgress,
  onAudit,
  onPatch,
  onMove,
  onAdd,
  onDeps,
  onArchive,
}: {
  pkg: WbsNode;
  rows: SchedTask[];
  schedule: Schedule;
  persons: Person[];
  canEdit: boolean;
  exec: boolean;
  cols: number;
  version: number;
  onProgress: (task: SchedTask) => void;
  onAudit: (task: SchedTask) => void;
  onPatch: (task: SchedTask, body: Record<string, unknown>) => Promise<void>;
  onMove: (task: SchedTask, siblings: SchedTask[], dir: -1 | 1) => void;
  onAdd: (kind: "task" | "milestone") => void;
  onDeps: (taskId: string) => void;
  onArchive: (task: SchedTask) => void;
}) {
  const byId = new Map(schedule.tasks.map((x) => [x.id, x]));
  const cell = "px-2 py-1 text-label border-b border-border group-hover:bg-surface-muted transition-colors duration-150";
  return (
    <>
      <tr>
        <td colSpan={COLS} className="px-3 py-1.5 bg-surface-muted border-b border-border">
          <div className="flex items-center gap-3 text-label font-semibold">
            <span>
              <span className="num text-text-muted mr-2">{pkg.code}</span>
              {pkg.name}
            </span>
            {canEdit && pkg.executionMode !== "agile" && (
              <span className="flex gap-1.5 font-normal">
                <Button size="sm" onClick={() => onAdd("task")}>
                  <Plus size={14} strokeWidth={1.5} aria-hidden />
                  {t.trad.schedule.addTask}
                </Button>
                <Button size="sm" onClick={() => onAdd("milestone")}>
                  <Plus size={14} strokeWidth={1.5} aria-hidden />
                  {t.trad.schedule.addMilestone}
                </Button>
              </span>
            )}
          </div>
        </td>
      </tr>
      {rows.length === 0 && (
        <tr>
          <td colSpan={COLS} className="px-3 py-3 text-text-muted border-b border-border">
            {t.trad.schedule.empty}
          </td>
        </tr>
      )}
      {rows.map((task, i) => {
        const preds = schedule.dependencies
          .filter((d) => d.successorId === task.id)
          .map((d) => depLabel(byId.get(d.predecessorId)?.code ?? "?", d.type, d.lagDays, DEPENDENCY_TYPE_LABELS[d.type]));
        const k = `${task.id}-${version}`;
        return (
          <tr key={task.id} className="group" data-testid="sched-row">
            <td className={`${cell} num text-text-muted whitespace-nowrap`}>{task.code}</td>
            <td className={cell} style={{ minWidth: 220 }}>
              <input
                key={`n-${k}-${task.name}`}
                className={field}
                aria-label={`${t.trad.schedule.name} ${task.code}`}
                defaultValue={task.name}
                disabled={!canEdit}
                onBlur={(e) => e.target.value.trim() && e.target.value !== task.name && void onPatch(task, { name: e.target.value })}
              />
            </td>
            <td className={cell}>
              <div className="flex flex-wrap items-center gap-1">
                {task.kind === "milestone" && <StatusPill tone="accent">{t.trad.schedule.milestone}</StatusPill>}
                {task.isAgileBlock && (
                  <span title={t.trad.schedule.agileBlockHint}>
                    <StatusPill tone="accent">{t.trad.schedule.agileBlock}</StatusPill>
                  </span>
                )}
                {task.reworkOfTaskId && <StatusPill tone="neutral">{t.trad.exec.rework}</StatusPill>}
                {task.corrected && (
                  <button
                    type="button"
                    className="p-0 border-0 bg-transparent cursor-pointer rounded-pill focus-visible:outline-2 focus-visible:outline-accent"
                    title={t.trad.exec.correctedHint}
                    aria-label={`${t.trad.exec.corrected}: ${task.name}. ${t.trad.exec.correctedHint}`}
                    onClick={() => onAudit(task)}
                  >
                    <StatusPill tone="neutral">{t.trad.exec.corrected}</StatusPill>
                  </button>
                )}
              </div>
            </td>
            <td className={`${cell} w-24`}>
              <input
                key={`d-${k}-${task.durationDays}`}
                type="number"
                min={task.kind === "milestone" ? 0 : 1}
                step={1}
                className={`${field} num text-right`}
                aria-label={`${t.trad.schedule.durationCol} ${task.code}`}
                defaultValue={task.durationDays}
                disabled={!canEdit || task.kind === "milestone"}
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value !== "" && v !== task.durationDays) void onPatch(task, { durationDays: v });
                }}
              />
            </td>
            <td className={cell}>
              <div className="flex items-center gap-1 justify-between">
                <span className="num whitespace-nowrap">{preds.length ? preds.join(", ") : "—"}</span>
                <button type="button" className={iconBtn} title={t.trad.schedule.editDeps} aria-label={`${t.trad.schedule.editDeps}: ${task.name}`} onClick={() => onDeps(task.id)}>
                  <Link2 size={16} strokeWidth={1.5} aria-hidden />
                </button>
              </div>
            </td>
            <td className={`${cell} num whitespace-nowrap`}>{task.plannedStart ? fmtDate(task.plannedStart) : "—"}</td>
            <td className={`${cell} num whitespace-nowrap`}>{task.plannedFinish ? fmtDate(task.plannedFinish) : "—"}</td>
            {exec && (
              <>
                <td className={`${cell} num whitespace-nowrap`}>{task.actualStart ? fmtDate(task.actualStart) : "—"}</td>
                <td className={`${cell} num whitespace-nowrap`}>{task.actualFinish ? fmtDate(task.actualFinish) : "—"}</td>
                <td className={`${cell} num text-right`}>{task.percentComplete == null ? "—" : `${fmtNum(task.percentComplete, 0)}%`}</td>
                <td className={`${cell} num whitespace-nowrap`}>{task.forecastFinish ? fmtDate(task.forecastFinish) : "—"}</td>
              </>
            )}
            <td className={`${cell} num text-right`}>{task.totalFloat == null ? "—" : task.totalFloat}</td>
            <td className={cell}>{task.isCritical ? <StatusPill tone="critical">{t.trad.schedule.criticalYes}</StatusPill> : <span className="text-text-muted">—</span>}</td>
            <td className={cell} style={{ minWidth: 130 }}>
              <select
                key={`r-${k}-${task.responsiblePersonId}`}
                className={field}
                aria-label={`${t.trad.schedule.responsible} ${task.code}`}
                defaultValue={task.responsiblePersonId ?? ""}
                disabled={!canEdit}
                onChange={(e) => void onPatch(task, { responsiblePersonId: e.target.value || null })}
              >
                <option value="">{t.trad.schedule.none}</option>
                {persons.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </td>
            <td className={`${cell} w-24`}>
              <input
                key={`h-${k}-${task.plannedHours}`}
                inputMode="decimal"
                className={`${field} num text-right`}
                aria-label={`${t.trad.schedule.hours} ${task.code}`}
                defaultValue={task.plannedHours == null ? "" : fmtNum(task.plannedHours)}
                disabled={!canEdit}
                onBlur={(e) => commitNumber(e.target.value, task.plannedHours, (n) => void onPatch(task, { plannedHours: n }))}
              />
            </td>
            <td className={`${cell} w-28`}>
              <input
                key={`c-${k}-${task.plannedCost}`}
                inputMode="decimal"
                className={`${field} num text-right`}
                aria-label={`${t.trad.schedule.cost} ${task.code}`}
                defaultValue={task.plannedCost == null ? "" : fmtNum(task.plannedCost)}
                disabled={!canEdit}
                onBlur={(e) => commitNumber(e.target.value, task.plannedCost, (n) => void onPatch(task, { plannedCost: n }))}
              />
            </td>
            <td className={`${cell} whitespace-nowrap sticky right-0 bg-surface border-l border-border`}>
              {exec && task.status !== "cancelled" && !task.isAgileBlock && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    className={iconBtn}
                    title={t.trad.exec.logProgress}
                    aria-label={`${t.trad.exec.logProgress}: ${task.name}`}
                    onClick={() => onProgress(task)}
                  >
                    <Gauge size={16} strokeWidth={1.5} aria-hidden />
                  </button>
                </div>
              )}
              {canEdit && (
                <div className="flex justify-end">
                  <button type="button" className={iconBtn} title={t.trad.schedule.moveUp} aria-label={`${t.trad.schedule.moveUp}: ${task.name}`} disabled={i === 0} onClick={() => onMove(task, rows, -1)}>
                    <ChevronUp size={16} strokeWidth={1.5} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    title={t.trad.schedule.moveDown}
                    aria-label={`${t.trad.schedule.moveDown}: ${task.name}`}
                    disabled={i === rows.length - 1}
                    onClick={() => onMove(task, rows, 1)}
                  >
                    <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
                  </button>
                  <button type="button" className={iconBtn} title={t.trad.schedule.archiveTask} aria-label={`${t.trad.schedule.archiveTask}: ${task.name}`} onClick={() => onArchive(task)}>
                    <Archive size={16} strokeWidth={1.5} aria-hidden />
                  </button>
                </div>
              )}
            </td>
          </tr>
        );
      })}
    </>
  );
}

/** "1.234,50" -> 1234.5; vazio -> null. Só envia se mudou. */
function commitNumber(raw: string, current: string | null, send: (n: number | null) => void) {
  const txt = raw.trim();
  const n = txt === "" ? null : Number(txt.replace(/\./g, "").replace(",", "."));
  if (n != null && !Number.isFinite(n)) return;
  if ((n ?? null) === (current == null ? null : Number(current))) return;
  send(n);
}

function AddTaskDialog({
  projectId,
  pkg,
  kind,
  onClose,
  onAdded,
}: {
  projectId: string;
  pkg: WbsNode;
  kind: "task" | "milestone";
  onClose: () => void;
  onAdded: () => void;
}) {
  const [name, setName] = useState("");
  const [days, setDays] = useState("1");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("POST", `/api/projects/${projectId}/schedule/tasks`, {
        wbsNodeId: pkg.id,
        name,
        kind,
        durationDays: kind === "milestone" ? 0 : Number(days),
      });
      onAdded();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }
  return (
    <Dialog open onClose={onClose} title={kind === "milestone" ? t.trad.schedule.addMilestone : t.trad.schedule.addTask} description={`${pkg.code} ${pkg.name}`}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={kind === "milestone" ? t.trad.schedule.newMilestoneName : t.trad.schedule.newTaskName} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        {kind === "task" && <TextField label={t.trad.schedule.durationCol} type="number" min={1} step={1} value={days} onChange={(e) => setDays(e.target.value)} required />}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.trad.wbs.add}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Lançamento de avanço (TRD-09, TRD-11, TRD-04): o servidor valida as datas reais e deriva o status. */
function ProgressDialog({ projectId, task, onClose, onSaved }: { projectId: string; task: SchedTask; onClose: () => void; onSaved: () => void }) {
  const [percent, setPercent] = useState(task.percentComplete == null ? "0" : String(Number(task.percentComplete)));
  const [start, setStart] = useState(task.actualStart ?? "");
  const [finish, setFinish] = useState(task.actualFinish ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("POST", `/api/projects/${projectId}/schedule/tasks/${task.id}/progress`, {
        percent: Number(percent.replace(",", ".")),
        actualStart: start || null,
        actualFinish: finish || null,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }
  return (
    <Dialog open onClose={onClose} title={t.trad.exec.progressTitle} description={t.trad.exec.progressOf(`${task.code} ${task.name}`)}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.trad.exec.percentLabel} type="number" min={0} max={100} step="any" value={percent} onChange={(e) => setPercent(e.target.value)} required className="[&_input]:font-mono" />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={t.trad.exec.actualStart} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          <TextField label={t.trad.exec.actualFinish} type="date" value={finish} onChange={(e) => setFinish(e.target.value)} />
        </div>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.trad.exec.logProgress}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function DepsDialog({
  projectId,
  taskId,
  schedule,
  canEdit,
  onClose,
  onChanged,
}: {
  projectId: string;
  taskId: string;
  schedule: Schedule;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const task = schedule.tasks.find((x) => x.id === taskId)!;
  const deps = schedule.dependencies.filter((d) => d.successorId === taskId);
  const byId = new Map(schedule.tasks.map((x) => [x.id, x]));
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [pred, setPred] = useState("");
  const [type, setType] = useState<DepType>("fs");
  const [lag, setLag] = useState("0");

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      setError(null);
      onChanged();
      return true;
    } catch (e) {
      setError(asRuleError(e));
      onChanged();
      return false;
    }
  }
  const base = `/api/projects/${projectId}/schedule/dependencies`;
  const typeOpts = DEPENDENCY_TYPES.map((k) => ({ value: k, label: t.trad.schedule.depTypes[k] ?? k }));

  return (
    <Dialog open onClose={onClose} title={t.trad.schedule.depsTitle} description={t.trad.schedule.depsOf(`${task.code} ${task.name}`)} width={560}>
      <div className="flex flex-col gap-3">
        {deps.length === 0 && <span className="text-text-muted">{t.trad.schedule.noDeps}</span>}
        {deps.map((d) => (
          <DepRow
            key={`${d.id}-${d.type}-${d.lagDays}`}
            label={`${byId.get(d.predecessorId)?.code ?? "?"} · ${byId.get(d.predecessorId)?.name ?? ""}`}
            type={d.type}
            lag={d.lagDays}
            typeOpts={typeOpts}
            canEdit={canEdit}
            onSave={(ty, lg) => act(() => api("PATCH", `${base}/${d.id}`, { type: ty, lagDays: lg }))}
            onRemove={() => void act(() => api("DELETE", `${base}/${d.id}`))}
          />
        ))}
      </div>
      {canEdit && (
        <form
          className="flex flex-col gap-3 border-t border-border pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => api("POST", base, { predecessorId: pred, successorId: taskId, type, lagDays: Number(lag) || 0 })).then((ok) => {
              if (ok) {
                setPred("");
                setLag("0");
              }
            });
          }}
        >
          <SelectField
            label={t.trad.schedule.predecessor}
            value={pred}
            required
            onChange={(e) => setPred(e.target.value)}
            options={[
              { value: "", label: t.trad.schedule.choosePredecessor },
              ...schedule.tasks.filter((x) => x.id !== taskId).map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` })),
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <SelectField label={t.trad.schedule.depType} value={type} onChange={(e) => setType(e.target.value as DepType)} options={typeOpts} />
            <TextField label={t.trad.schedule.lag} type="number" step={1} value={lag} onChange={(e) => setLag(e.target.value)} className="[&_input]:font-mono" />
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="primary">
              <Plus size={16} strokeWidth={1.5} aria-hidden />
              {t.trad.schedule.addDep}
            </Button>
          </div>
        </form>
      )}
      {error && <BlockedPanel error={error} />}
      <div className="flex justify-end">
        <Button onClick={onClose}>{t.common.close}</Button>
      </div>
    </Dialog>
  );
}

function DepRow({
  label,
  type,
  lag,
  typeOpts,
  canEdit,
  onSave,
  onRemove,
}: {
  label: string;
  type: DepType;
  lag: number;
  typeOpts: { value: string; label: string }[];
  canEdit: boolean;
  onSave: (type: DepType, lag: number) => Promise<boolean>;
  onRemove: () => void;
}) {
  const [ty, setTy] = useState<DepType>(type);
  const [lg, setLg] = useState(String(lag));
  const commit = (nextType: DepType, nextLag: string) => {
    const n = Number(nextLag);
    if (!Number.isInteger(n) || (nextType === type && n === lag)) return;
    void onSave(nextType, n);
  };
  return (
    <div className="grid grid-cols-[1fr_170px_80px_auto] items-center gap-2">
      <span className="truncate" title={label}>
        {label}
      </span>
      <select
        className={field}
        aria-label={t.trad.schedule.depType}
        value={ty}
        disabled={!canEdit}
        onChange={(e) => {
          setTy(e.target.value as DepType);
          commit(e.target.value as DepType, lg);
        }}
      >
        {typeOpts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <input
        type="number"
        step={1}
        className={`${field} num text-right`}
        aria-label={t.trad.schedule.lag}
        value={lg}
        disabled={!canEdit}
        onChange={(e) => setLg(e.target.value)}
        onBlur={() => commit(ty, lg)}
      />
      {canEdit ? (
        <Button size="sm" variant="ghost" onClick={onRemove}>
          {t.trad.schedule.removeDep}
        </Button>
      ) : (
        <span />
      )}
    </div>
  );
}
