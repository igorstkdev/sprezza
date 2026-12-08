import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { DEPENDENCY_TYPES, WBS_KINDS, WBS_KIND_LABELS, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtBRL } from "../../lib/format";
import { useSchedule, useWbs, type ChangeRequest, type CrOp } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";

type OpType = CrOp["op"];
const OP_TYPES: OpType[] = ["update_task", "create_task", "cancel_task", "cancel_deliverable", "add_dependency", "remove_dependency", "create_wbs_node", "update_wbs_node", "set_execution_mode"];
/** Estado de um formulário de operação: tudo texto; vira número só ao salvar. */
interface OpState {
  op: OpType;
  v: Record<string, string>;
}
const NONE = "__none";
const PARENT_KIND = { phase: null, deliverable: "phase", work_package: "deliverable" } as const;

function hydrate(op: CrOp): OpState {
  const v: Record<string, string> = {};
  for (const [k, val] of Object.entries(op)) {
    if (k === "op") continue;
    if (val === null || val === undefined) v[k] = k === "responsiblePersonId" ? NONE : "";
    else v[k] = String(val);
  }
  return { op: op.op, v };
}

const num = (s: string | undefined) => (s == null || s.trim() === "" ? undefined : Number(s.trim().replace(/\./g, "").replace(",", ".")));
const person = (s: string | undefined) => (s === NONE ? null : s ? s : undefined);
const text = (s: string | undefined) => (s && s.trim() ? s : undefined);

function toOp(o: OpState): CrOp {
  const v = o.v;
  const out: Record<string, unknown> = { op: o.op };
  const put = (k: string, val: unknown) => {
    if (val !== undefined) out[k] = val;
  };
  switch (o.op) {
    case "update_task":
      put("taskId", v.taskId);
      put("name", text(v.name));
      put("durationDays", num(v.durationDays));
      put("plannedHours", num(v.plannedHours));
      put("plannedCost", num(v.plannedCost));
      put("responsiblePersonId", person(v.responsiblePersonId));
      break;
    case "create_task":
      put("wbsNodeId", v.wbsNodeId);
      put("name", v.name);
      put("kind", v.kind || "task");
      put("durationDays", v.kind === "milestone" ? 0 : (num(v.durationDays) ?? 1));
      put("plannedHours", num(v.plannedHours));
      put("plannedCost", num(v.plannedCost));
      put("responsiblePersonId", person(v.responsiblePersonId));
      put("reworkOfTaskId", v.reworkOfTaskId || undefined);
      break;
    case "cancel_task":
      put("taskId", v.taskId);
      break;
    case "cancel_deliverable":
      put("wbsNodeId", v.wbsNodeId);
      break;
    case "add_dependency":
      put("predecessorId", v.predecessorId);
      put("successorId", v.successorId);
      put("type", v.type || "fs");
      put("lagDays", num(v.lagDays) ?? 0);
      break;
    case "remove_dependency":
      put("dependencyId", v.dependencyId);
      break;
    case "create_wbs_node":
      put("kind", v.kind || "phase");
      put("parentId", v.parentId ? v.parentId : null);
      put("name", v.name);
      put("responsiblePersonId", person(v.responsiblePersonId));
      put("acceptanceCriteria", text(v.acceptanceCriteria));
      put("dictionary", text(v.dictionary));
      break;
    case "set_execution_mode":
      put("wbsNodeId", v.wbsNodeId);
      put("mode", v.mode || "agile");
      if ((v.mode || "agile") === "agile") {
        put("durationDays", num(v.durationDays));
        put("plannedHours", num(v.plannedHours));
        put("plannedCost", num(v.plannedCost));
      }
      break;
    case "update_wbs_node":
      put("wbsNodeId", v.wbsNodeId);
      put("name", text(v.name));
      put("responsiblePersonId", person(v.responsiblePersonId));
      put("acceptanceCriteria", text(v.acceptanceCriteria));
      put("dictionary", text(v.dictionary));
      break;
  }
  return out as unknown as CrOp;
}

function defaults(op: OpType): OpState {
  const v: Record<string, string> =
    op === "create_task" ? { kind: "task", durationDays: "1" } : op === "add_dependency" ? { type: "fs", lagDays: "0" } : op === "create_wbs_node" ? { kind: "work_package" } : op === "set_execution_mode" ? { mode: "agile" } : {};
  return { op, v };
}

/** Editor da change request: texto + lista de operações. O impacto vem do servidor ao salvar. */
export function CrEditor({
  projectId,
  cr,
  initialOps,
  onClose,
  onSaved,
}: {
  projectId: string;
  cr: ChangeRequest | null;
  initialOps?: CrOp[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const schedule = useSchedule(projectId);
  const wbs = useWbs(projectId);
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [f, setF] = useState({
    title: cr?.title ?? "",
    description: cr?.description ?? "",
    justification: cr?.justification ?? "",
    alternatives: cr?.alternatives ?? "",
  });
  const [ops, setOps] = useState<OpState[]>(() => (cr?.operations ?? initialOps ?? []).map(hydrate));
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);

  const tasks = (schedule.data?.tasks ?? []).filter((x) => x.status !== "cancelled");
  const completed = tasks.filter((x) => x.status === "completed");
  const nodes = wbs.data ?? [];
  const deps = schedule.data?.dependencies ?? [];
  const taskName = (id: string) => {
    const x = schedule.data?.tasks.find((y) => y.id === id);
    return x ? `${x.code} ${x.name}` : "?";
  };

  const setOp = (i: number, k: string, val: string) => setOps(ops.map((o, j) => (j === i ? { ...o, v: { ...o.v, [k]: val } } : o)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const body = {
      title: f.title,
      description: f.description,
      justification: f.justification,
      alternatives: f.alternatives || null,
      operations: ops.map(toOp),
    };
    try {
      if (cr) await api("PATCH", `/api/projects/${projectId}/change-requests/${cr.id}`, body);
      else await api("POST", `/api/projects/${projectId}/change-requests`, body);
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={cr ? `${t.trad.cr.edit} ${cr.code}` : t.trad.cr.new} width={800}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.trad.cr.crTitle} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required autoFocus />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <TextAreaField label={t.trad.cr.description} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} required />
          <TextAreaField label={t.trad.cr.justification} value={f.justification} onChange={(e) => setF({ ...f, justification: e.target.value })} required />
        </div>
        <TextAreaField label={t.trad.cr.alternatives} value={f.alternatives} onChange={(e) => setF({ ...f, alternatives: e.target.value })} />

        <fieldset className="m-0 p-0 border-0 flex flex-col gap-3">
          <legend className="p-0 mb-1 text-label font-semibold">{t.trad.cr.operations}</legend>
          {ops.length === 0 && <span className="text-text-muted">{t.trad.cr.noOps}</span>}
          {ops.map((o, i) => {
            // Itens criados por operações anteriores desta CR, citados por "new:<índice>".
            const earlier = ops.slice(0, i).flatMap((p, j) => (p.op === "create_task" || p.op === "create_wbs_node" ? [{ j, p }] : []));
            const newTasks = earlier.filter((x) => x.p.op === "create_task").map((x) => ({ value: `new:${x.j}`, label: `${t.trad.cr.f.newRef(x.j)}: ${x.p.v.name ?? ""}` }));
            const newNodes = (kind: string) =>
              earlier.filter((x) => x.p.op === "create_wbs_node" && x.p.v.kind === kind).map((x) => ({ value: `new:${x.j}`, label: `${t.trad.cr.f.newRef(x.j)}: ${x.p.v.name ?? ""}` }));
            const taskOpts = [{ value: "", label: t.trad.cr.f.choose }, ...tasks.map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` }))];
            const taskOptsNew = [...taskOpts, ...newTasks];
            const personOpts = [
              { value: "", label: t.trad.cr.f.keep },
              { value: NONE, label: t.trad.schedule.none },
              ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name })),
            ];
            const nodeOpts = (kind: string) =>
              nodes.filter((n) => n.kind === kind).map((n) => ({ value: n.id, label: `${n.code} · ${n.name}` }));
            const g = (k: string) => o.v[k] ?? "";
            const on = (k: string) => (e: { target: { value: string } }) => setOp(i, k, e.target.value);
            const numField = (k: string, label: string) => (
              <TextField label={label} inputMode="decimal" value={g(k)} onChange={on(k)} className="[&_input]:font-mono [&_input]:text-right" />
            );
            return (
              <div key={i} className="bg-surface-muted border border-border rounded-lg p-3 flex flex-col gap-3" data-testid="cr-op">
                <div className="flex items-end gap-3">
                  <div className="grow">
                    <SelectField
                      label={`${t.trad.cr.opType} ${i + 1}`}
                      value={o.op}
                      onChange={(e) => setOps(ops.map((x, j) => (j === i ? defaults(e.target.value as OpType) : x)))}
                      options={OP_TYPES.map((k) => ({ value: k, label: t.trad.cr.opLabels[k] ?? k }))}
                    />
                  </div>
                  <Button variant="ghost" aria-label={`${t.trad.cr.removeOp} ${i + 1}`} onClick={() => setOps(ops.filter((_, j) => j !== i))}>
                    <X size={16} strokeWidth={1.5} aria-hidden />
                  </Button>
                </div>

                {o.op === "update_task" && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-3">
                      <SelectField label={t.trad.cr.f.task} value={g("taskId")} onChange={on("taskId")} options={taskOpts} required />
                    </div>
                    <TextField label={t.trad.cr.f.name} value={g("name")} onChange={on("name")} />
                    {numField("durationDays", t.trad.cr.f.duration)}
                    <SelectField label={t.trad.cr.f.responsible} value={g("responsiblePersonId")} onChange={on("responsiblePersonId")} options={personOpts} />
                    {numField("plannedHours", t.trad.cr.f.hours)}
                    {numField("plannedCost", t.trad.cr.f.cost)}
                  </div>
                )}
                {o.op === "create_task" && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <SelectField
                        label={t.trad.cr.f.choosePackage}
                        value={g("wbsNodeId")}
                        onChange={on("wbsNodeId")}
                        required
                        options={[{ value: "", label: t.trad.cr.f.choose }, ...nodeOpts("work_package"), ...newNodes("work_package")]}
                      />
                    </div>
                    <SelectField
                      label={t.trad.cr.f.kind}
                      value={g("kind") || "task"}
                      onChange={on("kind")}
                      options={[
                        { value: "task", label: t.trad.cr.f.kindTask },
                        { value: "milestone", label: t.trad.cr.f.kindMilestone },
                      ]}
                    />
                    <TextField label={t.trad.cr.f.name} value={g("name")} onChange={on("name")} required className="sm:col-span-2" />
                    {g("kind") !== "milestone" ? numField("durationDays", t.trad.cr.f.duration) : <span />}
                    {numField("plannedHours", t.trad.cr.f.hours)}
                    {numField("plannedCost", t.trad.cr.f.cost)}
                    <SelectField label={t.trad.cr.f.responsible} value={g("responsiblePersonId")} onChange={on("responsiblePersonId")} options={personOpts.slice(1)} />
                    <div className="sm:col-span-3">
                      <SelectField
                        label={t.trad.cr.f.rework}
                        value={g("reworkOfTaskId")}
                        onChange={on("reworkOfTaskId")}
                        options={[{ value: "", label: t.trad.cr.f.reworkNone }, ...completed.map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` }))]}
                      />
                    </div>
                  </div>
                )}
                {o.op === "cancel_task" && <SelectField label={t.trad.cr.f.task} value={g("taskId")} onChange={on("taskId")} options={taskOpts} required />}
                {o.op === "cancel_deliverable" && (
                  <SelectField
                    label={t.trad.cr.f.deliverable}
                    value={g("wbsNodeId")}
                    onChange={on("wbsNodeId")}
                    required
                    options={[
                      { value: "", label: t.trad.cr.f.choose },
                      ...nodes.filter((n) => n.kind === "deliverable" && n.deliverableStatus === "open").map((n) => ({ value: n.id, label: `${n.code} · ${n.name}` })),
                    ]}
                  />
                )}
                {o.op === "add_dependency" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <SelectField label={t.trad.cr.f.predecessor} value={g("predecessorId")} onChange={on("predecessorId")} options={taskOptsNew} required />
                    <SelectField label={t.trad.cr.f.successor} value={g("successorId")} onChange={on("successorId")} options={taskOptsNew} required />
                    <SelectField
                      label={t.trad.cr.f.depType}
                      value={g("type") || "fs"}
                      onChange={on("type")}
                      options={DEPENDENCY_TYPES.map((k) => ({ value: k, label: t.trad.schedule.depTypes[k] ?? k }))}
                    />
                    <TextField label={t.trad.cr.f.lag} type="number" step={1} value={g("lagDays")} onChange={on("lagDays")} className="[&_input]:font-mono" />
                  </div>
                )}
                {o.op === "remove_dependency" && (
                  <SelectField
                    label={t.trad.cr.f.dependency}
                    value={g("dependencyId")}
                    onChange={on("dependencyId")}
                    required
                    options={[
                      { value: "", label: t.trad.cr.f.choose },
                      ...deps.map((d) => ({ value: d.id, label: `${taskName(d.predecessorId)} → ${taskName(d.successorId)}` })),
                    ]}
                  />
                )}
                {o.op === "create_wbs_node" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <SelectField
                      label={t.trad.cr.f.nodeKind}
                      value={g("kind") || "phase"}
                      onChange={(e) => setOps(ops.map((x, j) => (j === i ? { ...x, v: { ...x.v, kind: e.target.value, parentId: "" } } : x)))}
                      options={WBS_KINDS.map((k) => ({ value: k, label: WBS_KIND_LABELS[k] }))}
                    />
                    {PARENT_KIND[(g("kind") || "phase") as keyof typeof PARENT_KIND] ? (
                      <SelectField
                        label={t.trad.cr.f.parent}
                        value={g("parentId")}
                        onChange={on("parentId")}
                        required
                        options={[
                          { value: "", label: t.trad.cr.f.choose },
                          ...nodeOpts(PARENT_KIND[(g("kind") || "phase") as keyof typeof PARENT_KIND]!),
                          ...newNodes(PARENT_KIND[(g("kind") || "phase") as keyof typeof PARENT_KIND]!),
                        ]}
                      />
                    ) : (
                      <span />
                    )}
                    <TextField label={t.trad.cr.f.name} value={g("name")} onChange={on("name")} required />
                    <SelectField label={t.trad.cr.f.responsible} value={g("responsiblePersonId")} onChange={on("responsiblePersonId")} options={personOpts.slice(1)} />
                    <TextField label={t.trad.cr.f.acceptance} value={g("acceptanceCriteria")} onChange={on("acceptanceCriteria")} />
                    <TextField label={t.trad.cr.f.dictionary} value={g("dictionary")} onChange={on("dictionary")} />
                  </div>
                )}
                {o.op === "set_execution_mode" && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <SelectField
                        label={t.trad.cr.f.modePackage}
                        value={g("wbsNodeId")}
                        onChange={on("wbsNodeId")}
                        required
                        options={[{ value: "", label: t.trad.cr.f.choose }, ...nodeOpts("work_package")]}
                      />
                    </div>
                    <SelectField
                      label={t.trad.cr.f.modeLabel}
                      value={g("mode") || "agile"}
                      onChange={on("mode")}
                      options={[
                        { value: "agile", label: t.trad.cr.f.modeAgile },
                        { value: "predictive", label: t.trad.cr.f.modePredictive },
                      ]}
                    />
                    {(g("mode") || "agile") === "agile" && (
                      <>
                        {numField("durationDays", t.trad.cr.f.duration)}
                        {numField("plannedHours", t.trad.cr.f.hours)}
                        {numField("plannedCost", t.trad.cr.f.cost)}
                      </>
                    )}
                  </div>
                )}
                {o.op === "update_wbs_node" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <SelectField
                        label={t.trad.cr.f.node}
                        value={g("wbsNodeId")}
                        onChange={on("wbsNodeId")}
                        required
                        options={[{ value: "", label: t.trad.cr.f.choose }, ...nodes.map((n) => ({ value: n.id, label: `${n.code} · ${n.name}` }))]}
                      />
                    </div>
                    <TextField label={t.trad.cr.f.name} value={g("name")} onChange={on("name")} />
                    <SelectField label={t.trad.cr.f.responsible} value={g("responsiblePersonId")} onChange={on("responsiblePersonId")} options={personOpts} />
                    <TextField label={t.trad.cr.f.acceptance} value={g("acceptanceCriteria")} onChange={on("acceptanceCriteria")} />
                    <TextField label={t.trad.cr.f.dictionary} value={g("dictionary")} onChange={on("dictionary")} />
                  </div>
                )}
              </div>
            );
          })}
          <Button size="sm" className="w-fit" onClick={() => setOps([...ops, defaults("update_task")])}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {t.trad.cr.addOp}
          </Button>
        </fieldset>

        {cr && (
          <p className="m-0 text-label text-text-muted">
            {t.trad.cr.impact}: <span className="num text-text">{t.trad.cr.impactDays(cr.impactDays)} · {fmtBRL(cr.impactCost)}</span>. {t.trad.cr.impactNote}
          </p>
        )}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
