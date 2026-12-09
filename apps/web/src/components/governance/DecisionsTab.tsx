import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, X } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtDate, todayIso } from "../../lib/format";
import { useDecisions, useRefreshGov, type Decision } from "../../lib/governance";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";

export function DecisionsTab({ projectId }: { projectId: string }) {
  const q = useDecisions(projectId);
  const refresh = useRefreshGov(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [editing, setEditing] = useState<Decision | "new" | null>(null);

  async function archive(d: Decision) {
    try {
      await api("DELETE", `/api/projects/${projectId}/decisions/${d.id}`);
      setError(null);
      toast(t.gov.decisions.archived);
    } catch (e) {
      setError(asRuleError(e));
    }
    refresh();
  }

  const columns = useMemo<ColumnDef<Decision, unknown>[]>(
    () => [
      { header: t.gov.decisions.code, accessorKey: "code", cell: (c) => <span className="num text-text-muted">{String(c.getValue())}</span> },
      { header: t.gov.decisions.decisionTitle, accessorKey: "title" },
      { header: t.gov.decisions.decidedOn, accessorKey: "decidedOn", cell: (c) => <span className="num">{fmtDate(c.row.original.decidedOn)}</span> },
      { header: t.gov.decisions.decidedBy, accessorKey: "decidedByName", cell: (c) => c.row.original.decidedByName ?? <span className="text-text-muted">—</span> },
      {
        header: t.gov.decisions.origin,
        id: "origin",
        cell: (c) =>
          c.row.original.fromChangeRequest ? (
            <span className="flex items-center gap-2">
              <span className="num">{c.row.original.changeRequestCode}</span>
              <StatusPill tone="accent">{t.gov.decisions.fromCr}</StatusPill>
            </span>
          ) : (
            <span className="text-text-muted">{t.gov.decisions.manual}</span>
          ),
      },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) =>
          c.row.original.fromChangeRequest ? null : (
            <div className="flex justify-end gap-1">
              <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)} aria-label={`${t.gov.decisions.edit}: ${c.row.original.code}`}>
                {t.common.edit}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void archive(c.row.original)} aria-label={`${t.gov.decisions.archive}: ${c.row.original.code}`}>
                {t.common.archive}
              </Button>
            </div>
          ),
      },
    ],
    [],
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.gov.decisions.title}</h2>
        <Button variant="primary" onClick={() => setEditing("new")}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t.gov.decisions.add}
        </Button>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.gov.decisions.hint}</p>
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.gov.decisions.empty} />}
      {editing && (
        <DecisionDialog
          projectId={projectId}
          decision={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast(t.gov.decisions.saved);
            refresh();
          }}
        />
      )}
    </>
  );
}

function DecisionDialog({ projectId, decision, onClose, onSaved }: { projectId: string; decision: Decision | null; onClose: () => void; onSaved: () => void }) {
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [f, setF] = useState({
    title: decision?.title ?? "",
    context: decision?.context ?? "",
    decision: decision?.decision ?? "",
    rationale: decision?.rationale ?? "",
    decidedByPersonId: decision?.decidedByPersonId ?? "",
    decidedOn: decision?.decidedOn ?? todayIso(),
    impact: decision?.impact ?? "",
  });
  const [options, setOptions] = useState<string[]>(decision?.options ?? []);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      title: f.title,
      context: f.context || null,
      options: options.map((o) => o.trim()).filter(Boolean),
      decision: f.decision,
      rationale: f.rationale || null,
      decidedByPersonId: f.decidedByPersonId || null,
      decidedOn: f.decidedOn,
      impact: f.impact || null,
    };
    try {
      if (decision) await api("PATCH", `/api/projects/${projectId}/decisions/${decision.id}`, body);
      else await api("POST", `/api/projects/${projectId}/decisions`, body);
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={decision ? t.gov.decisions.edit : t.gov.decisions.add} description={decision?.code} width={680}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.gov.decisions.decisionTitle} value={f.title} onChange={set("title")} required autoFocus />
        <TextAreaField label={t.gov.decisions.context} value={f.context} onChange={set("context")} />
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          <legend className="p-0 mb-1.5 text-label">{t.gov.decisions.options}</legend>
          {options.map((o, i) => (
            <div key={i} className="flex items-end gap-1.5">
              <TextField
                className="flex-1"
                label={t.gov.decisions.option(i + 1)}
                value={o}
                onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
              />
              <Button size="sm" variant="ghost" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label={`${t.gov.decisions.removeOption} ${i + 1}`}>
                <X size={16} strokeWidth={1.5} aria-hidden />
              </Button>
            </div>
          ))}
          <Button size="sm" className="w-fit" onClick={() => setOptions([...options, ""])}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {t.gov.decisions.addOption}
          </Button>
        </fieldset>
        <TextAreaField label={t.gov.decisions.decision} value={f.decision} onChange={set("decision")} required />
        <TextAreaField label={t.gov.decisions.rationale} value={f.rationale} onChange={set("rationale")} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            label={t.gov.decisions.decidedBy}
            value={f.decidedByPersonId}
            onChange={set("decidedByPersonId")}
            options={[{ value: "", label: t.gov.decisions.noPerson }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
          <TextField label={t.gov.decisions.decidedOn} type="date" value={f.decidedOn} onChange={set("decidedOn")} required />
        </div>
        <TextAreaField label={t.gov.decisions.impact} value={f.impact} onChange={set("impact")} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.common.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
