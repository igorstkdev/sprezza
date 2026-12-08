import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Archive, BookOpen, ChevronDown, ChevronUp, Pencil, Plus } from "lucide-react";
import { WBS_KIND_LABELS, type ProjectPhase, type RuleErrorBody, type WbsKind } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtBRL, fmtDate, fmtNum } from "../../lib/format";
import { useSession } from "../../lib/session";
import { useCanEditPlan, useRefreshTrad, useWbs, type WbsNode } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { ExecutionModeDialog } from "./ExecutionModeDialog";
import { useToast } from "../Toast";

const CHILD_KIND: Record<WbsKind, WbsKind | null> = { phase: "deliverable", deliverable: "work_package", work_package: null };
const DEPTH: Record<WbsKind, number> = { phase: 0, deliverable: 1, work_package: 2 };
const ADD_LABEL: Record<WbsKind, string> = {
  phase: t.trad.wbs.addPhase,
  deliverable: t.trad.wbs.addDeliverable,
  work_package: t.trad.wbs.addWorkPackage,
};
const iconBtn =
  "inline-flex items-center justify-center size-7 rounded-sm border border-transparent bg-transparent text-text-muted cursor-pointer " +
  "transition-colors duration-150 ease-out hover:enabled:bg-surface-muted hover:enabled:text-text disabled:opacity-40 disabled:cursor-not-allowed";

type Dlg = { mode: "mode"; node: WbsNode } | { mode: "add"; kind: WbsKind; parent: WbsNode | null } | { mode: "rename"; node: WbsNode } | { mode: "dict"; node: WbsNode };

export function WbsTab({ projectId, phase, hybrid = false }: { projectId: string; phase: ProjectPhase; hybrid?: boolean }) {
  const wbs = useWbs(projectId);
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const canEdit = useCanEditPlan(projectId);
  const { session } = useSession();
  const personId = session?.user.personId;
  const nodes = wbs.data ?? [];

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      setError(null);
      if (done) toast(done);
    } catch (e) {
      setError(asRuleError(e));
    }
    refresh();
  }

  const siblings = (n: WbsNode) => nodes.filter((x) => x.parentId === n.parentId);
  function move(n: WbsNode, dir: -1 | 1) {
    const sib = siblings(n);
    const i = sib.findIndex((x) => x.id === n.id);
    const j = i + dir;
    if (j < 0 || j >= sib.length) return;
    // Subir: logo depois do irmão que está duas posições acima (ou primeiro). Descer: depois do irmão de baixo.
    const after = dir === -1 ? (i - 2 >= 0 ? sib[i - 2]!.id : null) : sib[j]!.id;
    void act(() => api("POST", `/api/projects/${projectId}/wbs/${n.id}/move`, { afterNodeId: after }));
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.trad.wbs.title}</h2>
        {canEdit && (
          <Button variant="primary" onClick={() => setDlg({ mode: "add", kind: "phase", parent: null })}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {t.trad.wbs.addPhase}
          </Button>
        )}
      </div>
      {phase === "initiation" && (
        <div className="bg-accent-soft border border-border rounded-lg px-4 py-3 text-text">{t.trad.wbs.initiationBlocked}</div>
      )}
      {error && <BlockedPanel error={error} />}
      {wbs.error && <BlockedPanel error={asRuleError(wbs.error)} />}
      {wbs.data && (
        <div className="relative bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                {[t.trad.wbs.code, t.trad.wbs.name, t.trad.wbs.kind, t.trad.wbs.responsible, t.trad.wbs.hours, t.trad.wbs.cost, t.trad.wbs.tasks, ""].map((h, i) => (
                  <th
                    key={i}
                    className={`text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border ${i >= 4 && i <= 6 ? "text-right" : "text-left"}`}
                  >
                    {h || <span className="sr-only">{t.trad.wbs.actions}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {nodes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-text-muted">
                    {t.trad.wbs.empty}
                  </td>
                </tr>
              ) : (
                nodes.map((n) => {
                  const sib = siblings(n);
                  const idx = sib.findIndex((x) => x.id === n.id);
                  const child = CHILD_KIND[n.kind];
                  const cell = "px-3 py-1.5 text-label border-b border-border group-last:border-b-0 group-hover:bg-surface-muted transition-colors duration-150";
                  return (
                    <tr key={n.id} className="group" data-testid="wbs-row">
                      <td className={`${cell} num text-text-muted whitespace-nowrap`}>{n.code}</td>
                      <td className={cell} style={{ paddingLeft: 12 + DEPTH[n.kind] * 24, minWidth: 320 + DEPTH[n.kind] * 24 }}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={n.kind === "work_package" ? "" : "font-medium"}>{n.name}</span>
                          {n.kind === "deliverable" && n.deliverableStatus === "open" && <StatusPill tone="warn">{t.trad.wbs.acceptOpen}</StatusPill>}
                          {n.kind === "deliverable" && n.deliverableStatus === "accepted" && (
                            <StatusPill tone="good">{t.trad.wbs.acceptedBy(n.acceptedByName ?? "—", fmtDate(n.acceptedAt))}</StatusPill>
                          )}
                          {n.kind === "deliverable" && n.deliverableStatus === "cancelled" && <StatusPill tone="critical">{t.trad.wbs.cancelledBy(n.cancelledByCrCode ?? "CR")}</StatusPill>}
                          {hybrid && n.kind === "work_package" && n.executionMode === "agile" && <StatusPill tone="accent">{t.trad.wbs.agile}</StatusPill>}
                          {n.kind === "work_package" && n.packageCompleted && <StatusPill tone="good">{t.trad.wbs.completed}</StatusPill>}
                          {n.kind === "deliverable" && n.deliverableStatus === "open" && personId && n.accountablePersonId === personId && (
                            <Button size="sm" onClick={() => void act(() => api("POST", `/api/projects/${projectId}/wbs/${n.id}/accept`), t.trad.wbs.accepted)}>
                              {t.trad.wbs.accept}
                            </Button>
                          )}
                          {hybrid && canEdit && n.kind === "work_package" && (
                            <Button size="sm" variant="ghost" data-testid="wbs-execution-mode" onClick={() => setDlg({ mode: "mode", node: n })}>
                              {n.executionMode === "agile" ? t.trad.wbs.setPredictive : t.trad.wbs.setAgile}
                            </Button>
                          )}
                          {canEdit && child && (
                            <Button size="sm" variant="ghost" onClick={() => setDlg({ mode: "add", kind: child, parent: n })}>
                              <Plus size={14} strokeWidth={1.5} aria-hidden />
                              {ADD_LABEL[child]}
                            </Button>
                          )}
                        </div>
                      </td>
                      <td className={cell}>
                        <StatusPill tone={n.kind === "phase" ? "accent" : "neutral"}>{WBS_KIND_LABELS[n.kind]}</StatusPill>
                      </td>
                      <td className={`${cell} text-text-muted`}>{n.responsibleName ?? "—"}</td>
                      <td className={`${cell} num text-right`}>{fmtNum(n.plannedHours)}</td>
                      <td className={`${cell} num text-right`}>{fmtBRL(n.plannedCost)}</td>
                      <td className={`${cell} num text-right`}>{n.taskCount}</td>
                      <td className={`${cell} whitespace-nowrap`}>
                        <div className="flex justify-end gap-0.5">
                          <button type="button" className={iconBtn} title={t.trad.wbs.dictionary} aria-label={`${t.trad.wbs.dictionary}: ${n.name}`} onClick={() => setDlg({ mode: "dict", node: n })}>
                            <BookOpen size={16} strokeWidth={1.5} aria-hidden />
                          </button>
                          {canEdit && (
                            <>
                              <button type="button" className={iconBtn} title={t.trad.wbs.rename} aria-label={`${t.trad.wbs.rename}: ${n.name}`} onClick={() => setDlg({ mode: "rename", node: n })}>
                                <Pencil size={16} strokeWidth={1.5} aria-hidden />
                              </button>
                              <button type="button" className={iconBtn} title={t.trad.wbs.moveUp} aria-label={`${t.trad.wbs.moveUp}: ${n.name}`} disabled={idx <= 0} onClick={() => move(n, -1)}>
                                <ChevronUp size={16} strokeWidth={1.5} aria-hidden />
                              </button>
                              <button
                                type="button"
                                className={iconBtn}
                                title={t.trad.wbs.moveDown}
                                aria-label={`${t.trad.wbs.moveDown}: ${n.name}`}
                                disabled={idx >= sib.length - 1}
                                onClick={() => move(n, 1)}
                              >
                                <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
                              </button>
                              <button
                                type="button"
                                className={iconBtn}
                                title={t.trad.wbs.archive}
                                aria-label={`${t.trad.wbs.archive}: ${n.name}`}
                                onClick={() => void act(() => api("DELETE", `/api/projects/${projectId}/wbs/${n.id}`), t.trad.wbs.archived)}
                              >
                                <Archive size={16} strokeWidth={1.5} aria-hidden />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {dlg?.mode === "add" && (
        <NameDialog
          title={ADD_LABEL[dlg.kind]}
          description={dlg.parent ? `${dlg.parent.code} ${dlg.parent.name}` : undefined}
          submitLabel={t.trad.wbs.add}
          onClose={() => setDlg(null)}
          onSubmit={(name) =>
            api("POST", `/api/projects/${projectId}/wbs`, { kind: dlg.kind, name, ...(dlg.parent ? { parentId: dlg.parent.id } : {}) }).then(() => {
              toast(t.trad.wbs.added);
              refresh();
            })
          }
        />
      )}
      {dlg?.mode === "rename" && (
        <NameDialog
          title={t.trad.wbs.rename}
          description={`${dlg.node.code} · ${WBS_KIND_LABELS[dlg.node.kind]}`}
          initial={dlg.node.name}
          submitLabel={t.common.save}
          onClose={() => setDlg(null)}
          onSubmit={(name) =>
            api("PATCH", `/api/projects/${projectId}/wbs/${dlg.node.id}`, { name }).then(() => {
              toast(t.common.saved);
              refresh();
            })
          }
        />
      )}
      {dlg?.mode === "mode" && (
        <ExecutionModeDialog
          projectId={projectId}
          node={dlg.node}
          onClose={() => setDlg(null)}
          onDone={() => {
            toast(t.trad.wbs.modeDone);
            setError(null);
            refresh();
          }}
        />
      )}
      {dlg?.mode === "dict" && <DictionaryDialog projectId={projectId} node={dlg.node} canEdit={canEdit} onClose={() => setDlg(null)} onSaved={refresh} />}
    </>
  );
}

function NameDialog({
  title,
  description,
  initial = "",
  submitLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  description?: string;
  initial?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await onSubmit(name);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }
  return (
    <Dialog open onClose={onClose} title={title} description={description}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.trad.wbs.newNodeName} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Dicionário da EAP: descrição, responsável e critério de aceite do nó. */
function DictionaryDialog({ projectId, node, canEdit, onClose, onSaved }: { projectId: string; node: WbsNode; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [dictionary, setDictionary] = useState(node.dictionary ?? "");
  const [acceptance, setAcceptance] = useState(node.acceptanceCriteria ?? "");
  const [responsible, setResponsible] = useState(node.responsiblePersonId ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("PATCH", `/api/projects/${projectId}/wbs/${node.id}`, {
        dictionary,
        acceptanceCriteria: acceptance,
        responsiblePersonId: responsible || null,
      });
      toast(t.common.saved);
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }
  return (
    <Dialog open onClose={onClose} title={t.trad.wbs.dictionaryTitle} description={`${node.code} ${node.name} · ${WBS_KIND_LABELS[node.kind]}`} width={520}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextAreaField label={t.trad.wbs.description} value={dictionary} readOnly={!canEdit} onChange={(e) => setDictionary(e.target.value)} />
        <SelectField
          label={t.trad.wbs.responsible}
          value={responsible}
          disabled={!canEdit}
          onChange={(e) => setResponsible(e.target.value)}
          options={[{ value: "", label: t.trad.wbs.none }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
        />
        <TextAreaField label={t.trad.wbs.acceptance} value={acceptance} readOnly={!canEdit} onChange={(e) => setAcceptance(e.target.value)} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{canEdit ? t.common.cancel : t.common.close}</Button>
          {canEdit && (
            <Button variant="primary" type="submit">
              {t.common.save}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
