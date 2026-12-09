import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { useRefreshGov, useStakeholders, type Stakeholder } from "../../lib/governance";
import { t } from "../../i18n/pt-BR";
import type { Person } from "../../pages/PersonsPage";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { useToast } from "../Toast";

const SCORES = ["1", "2", "3", "4", "5"].map((v) => ({ value: v, label: v }));
const displayName = (s: Stakeholder) => s.personName ?? s.externalName ?? "—";

export function StakeholdersTab({ projectId }: { projectId: string }) {
  const q = useStakeholders(projectId);
  const refresh = useRefreshGov(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [editing, setEditing] = useState<Stakeholder | "new" | null>(null);

  async function archive(s: Stakeholder) {
    try {
      await api("DELETE", `/api/projects/${projectId}/stakeholders/${s.id}`);
      setError(null);
      toast(t.gov.stakeholders.archived);
    } catch (e) {
      setError(asRuleError(e));
    }
    refresh();
  }

  const columns = useMemo<ColumnDef<Stakeholder, unknown>[]>(
    () => [
      { header: t.gov.stakeholders.name, id: "name", cell: (c) => displayName(c.row.original) },
      { header: t.gov.stakeholders.organization, accessorKey: "organization", cell: (c) => c.row.original.organization ?? <span className="text-text-muted">—</span> },
      { header: () => <span className="block text-right">{t.gov.stakeholders.interest}</span>, accessorKey: "interest", cell: (c) => <span className="num block text-right">{c.row.original.interest}</span> },
      { header: () => <span className="block text-right">{t.gov.stakeholders.influence}</span>, accessorKey: "influence", cell: (c) => <span className="num block text-right">{c.row.original.influence}</span> },
      { header: t.gov.stakeholders.strategy, accessorKey: "engagementStrategy", cell: (c) => c.row.original.engagementStrategy ?? <span className="text-text-muted">—</span> },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)} aria-label={`${t.gov.stakeholders.edit}: ${displayName(c.row.original)}`}>
              {t.common.edit}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void archive(c.row.original)} aria-label={`${t.gov.stakeholders.archive}: ${displayName(c.row.original)}`}>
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
        <h2 className="m-0 text-subtitle">{t.gov.stakeholders.title}</h2>
        <Button variant="primary" onClick={() => setEditing("new")}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t.gov.stakeholders.add}
        </Button>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.gov.stakeholders.hint}</p>
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.gov.stakeholders.empty} />}
      {q.data && q.data.length > 0 && <PowerInterestMatrix items={q.data} />}
      {editing && (
        <StakeholderDialog
          projectId={projectId}
          stakeholder={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast(t.gov.stakeholders.saved);
            refresh();
          }}
        />
      )}
    </>
  );
}

/** Matriz poder (influência) × interesse, 5×5. Cada célula mostra quantas partes cabem nela; os nomes estão na lista. */
function PowerInterestMatrix({ items }: { items: Stakeholder[] }) {
  const cell = 56;
  const pad = 32;
  const size = pad + cell * 5;
  const count = (interest: number, influence: number) => items.filter((s) => s.interest === interest && s.influence === influence).length;
  return (
    <figure className="m-0 bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-2 w-fit max-w-full">
      <figcaption className="flex flex-col">
        <span className="text-body font-semibold">{t.gov.stakeholders.matrix}</span>
        <span className="text-caption text-text-muted">{t.gov.stakeholders.matrixHint}</span>
      </figcaption>
      <svg viewBox={`0 0 ${size + 8} ${size + 24}`} width={size + 8} role="img" aria-label={t.gov.stakeholders.matrix} className="max-w-full h-auto">
        {[1, 2, 3, 4, 5].map((interest) =>
          [1, 2, 3, 4, 5].map((influence) => {
            const n = count(interest, influence);
            const x = pad + (interest - 1) * cell;
            const y = (5 - influence) * cell;
            return (
              <g key={`${interest}-${influence}`}>
                <rect x={x} y={y} width={cell} height={cell} className={n > 0 ? "fill-accent-soft stroke-border" : "fill-surface stroke-border"} strokeWidth={1} />
                {n > 0 && (
                  <text x={x + cell / 2} y={y + cell / 2 + 5} textAnchor="middle" className="fill-accent num" fontSize={16} fontWeight={600}>
                    {n}
                  </text>
                )}
              </g>
            );
          }),
        )}
        {[1, 2, 3, 4, 5].map((v) => (
          <g key={v}>
            <text x={pad - 8} y={(5 - v) * cell + cell / 2 + 4} textAnchor="end" className="fill-text-muted num" fontSize={12}>
              {v}
            </text>
            <text x={pad + (v - 1) * cell + cell / 2} y={5 * cell + 16} textAnchor="middle" className="fill-text-muted num" fontSize={12}>
              {v}
            </text>
          </g>
        ))}
        <text x={pad + (cell * 5) / 2} y={5 * cell + 32} textAnchor="middle" className="fill-text-muted" fontSize={12}>
          {t.gov.stakeholders.matrixAxisX}
        </text>
        <text transform={`translate(8 ${(cell * 5) / 2}) rotate(-90)`} textAnchor="middle" className="fill-text-muted" fontSize={12}>
          {t.gov.stakeholders.matrixAxisY}
        </text>
      </svg>
    </figure>
  );
}

function StakeholderDialog({ projectId, stakeholder, onClose, onSaved }: { projectId: string; stakeholder: Stakeholder | null; onClose: () => void; onSaved: () => void }) {
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [kind, setKind] = useState<"person" | "external">(stakeholder && !stakeholder.personId ? "external" : "person");
  const [f, setF] = useState({
    personId: stakeholder?.personId ?? "",
    externalName: stakeholder?.externalName ?? "",
    organization: stakeholder?.organization ?? "",
    interest: String(stakeholder?.interest ?? 3),
    influence: String(stakeholder?.influence ?? 3),
    engagementStrategy: stakeholder?.engagementStrategy ?? "",
  });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      ...(kind === "person" ? { personId: f.personId || null, externalName: null } : { personId: null, externalName: f.externalName || null }),
      organization: f.organization || null,
      interest: Number(f.interest),
      influence: Number(f.influence),
      engagementStrategy: f.engagementStrategy || null,
    };
    try {
      if (stakeholder) await api("PATCH", `/api/projects/${projectId}/stakeholders/${stakeholder.id}`, body);
      else await api("POST", `/api/projects/${projectId}/stakeholders`, body);
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={stakeholder ? t.gov.stakeholders.edit : t.gov.stakeholders.add} width={600}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5">
          <legend className="p-0 mb-1.5 text-label">{t.gov.stakeholders.kind}</legend>
          <div className="flex gap-4">
            {(["person", "external"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                <input type="radio" name="stakeholder-kind" className="size-4 accent-[var(--accent)]" checked={kind === k} onChange={() => setKind(k)} />
                {k === "person" ? t.gov.stakeholders.person : t.gov.stakeholders.external}
              </label>
            ))}
          </div>
        </fieldset>
        {kind === "person" ? (
          <SelectField
            label={t.gov.stakeholders.person}
            value={f.personId}
            onChange={set("personId")}
            required
            options={[{ value: "", label: t.gov.stakeholders.choosePerson }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField label={t.gov.stakeholders.externalName} value={f.externalName} onChange={set("externalName")} required autoFocus />
            <TextField label={t.gov.stakeholders.organization} value={f.organization} onChange={set("organization")} />
          </div>
        )}
        {kind === "person" && <TextField label={t.gov.stakeholders.organization} value={f.organization} onChange={set("organization")} />}
        <div className="grid grid-cols-2 gap-3">
          <SelectField label={t.gov.stakeholders.interest} value={f.interest} onChange={set("interest")} options={SCORES} />
          <SelectField label={t.gov.stakeholders.influence} value={f.influence} onChange={set("influence")} options={SCORES} />
        </div>
        <TextAreaField label={t.gov.stakeholders.strategy} value={f.engagementStrategy} onChange={set("engagementStrategy")} />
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
