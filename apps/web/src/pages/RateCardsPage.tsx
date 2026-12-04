// Valor/hora por pessoa ou cargo, com vigência (só PMO). A sobreposição é recusada pelo servidor.
import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { asRuleError, fmtBRL, fmtDate } from "../lib/format";
import { PageHeader } from "../layout/AppLayout";
import { DataGrid } from "../components/DataGrid";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";

interface RateCard {
  id: string;
  personId: string | null;
  personName: string | null;
  jobTitle: string | null;
  hourlyRate: string;
  validFrom: string;
  validTo: string | null;
}

export function RateCardsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [editing, setEditing] = useState<RateCard | "new" | null>(null);

  const cards = useQuery({ queryKey: ["rate-cards"], queryFn: () => api<RateCard[]>("GET", "/api/rate-cards") });

  const archive = useMutation({
    mutationFn: (id: string) => api("DELETE", `/api/rate-cards/${id}`),
    onSuccess: () => {
      setError(null);
      toast(t.common.archived);
      void qc.invalidateQueries({ queryKey: ["rate-cards"] });
    },
    onError: (e) => setError(asRuleError(e)),
  });

  const columns = useMemo<ColumnDef<RateCard, unknown>[]>(
    () => [
      {
        header: t.rateCards.target,
        id: "target",
        cell: (c) => c.row.original.personName ?? c.row.original.jobTitle,
      },
      {
        header: t.rateCards.scope,
        id: "scope",
        cell: (c) => <StatusPill tone="neutral">{c.row.original.personId ? t.rateCards.person : t.rateCards.jobTitle}</StatusPill>,
      },
      {
        header: () => <span className="block text-right">{t.rateCards.rate}</span>,
        accessorKey: "hourlyRate",
        cell: (c) => <span className="num block text-right">{fmtBRL(String(c.getValue()))}</span>,
      },
      { header: t.rateCards.validFrom, accessorKey: "validFrom", cell: (c) => <span className="num">{fmtDate(String(c.getValue()))}</span> },
      {
        header: t.rateCards.validTo,
        accessorKey: "validTo",
        cell: (c) => (c.getValue() ? <span className="num">{fmtDate(String(c.getValue()))}</span> : <span className="text-text-muted">{t.common.openEnded}</span>),
      },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)}>
              {t.common.edit}
            </Button>
            <Button size="sm" variant="danger" onClick={() => archive.mutate(c.row.original.id)}>
              {t.common.archive}
            </Button>
          </div>
        ),
      },
    ],
    [archive],
  );

  return (
    <>
      <PageHeader
        title={t.rateCards.title}
        subtitle={t.rateCards.subtitle}
        actions={
          <Button variant="primary" onClick={() => setEditing("new")}>
            {t.rateCards.new}
          </Button>
        }
      />
      {error && <BlockedPanel error={error} />}
      {cards.error && <BlockedPanel error={asRuleError(cards.error)} />}
      {cards.data && <DataGrid data={cards.data} columns={columns} empty={t.rateCards.empty} />}
      {editing && <RateCardDialog card={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function RateCardDialog({ card, onClose }: { card: RateCard | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), enabled: !card });
  const [mode, setMode] = useState<"person" | "job">("person");
  const [personId, setPersonId] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [rate, setRate] = useState(card?.hourlyRate ?? "");
  const [validFrom, setValidFrom] = useState(card?.validFrom ?? "");
  const [validTo, setValidTo] = useState(card?.validTo ?? "");
  const [error, setError] = useState<RuleErrorBody | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      if (card) {
        await api("PATCH", `/api/rate-cards/${card.id}`, { hourlyRate: Number(rate), validFrom, validTo: validTo || null });
      } else {
        await api("POST", "/api/rate-cards", {
          ...(mode === "person" ? { personId } : { jobTitle: jobTitle.trim() }),
          hourlyRate: Number(rate),
          validFrom,
          ...(validTo ? { validTo } : {}),
        });
      }
      toast(t.common.saved);
      void qc.invalidateQueries({ queryKey: ["rate-cards"] });
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={card ? t.rateCards.edit : t.rateCards.new} description={card ? (card.personName ?? card.jobTitle ?? undefined) : undefined}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {!card && (
          <>
            <div role="group" aria-label={t.rateCards.scope} className="flex gap-2">
              <Button variant={mode === "person" ? "primary" : "secondary"} aria-pressed={mode === "person"} onClick={() => setMode("person")}>
                {t.rateCards.person}
              </Button>
              <Button variant={mode === "job" ? "primary" : "secondary"} aria-pressed={mode === "job"} onClick={() => setMode("job")}>
                {t.rateCards.jobTitle}
              </Button>
            </div>
            {mode === "person" ? (
              <SelectField
                label={t.rateCards.person}
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                required
                options={[{ value: "", label: t.rateCards.choosePerson }, ...(persons.data ?? []).map((p) => ({ value: p.id, label: p.name }))]}
              />
            ) : (
              <TextField label={t.rateCards.jobTitle} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} required />
            )}
          </>
        )}
        <TextField label={t.rateCards.rate} type="number" step="0.01" min="0" value={rate} onChange={(e) => setRate(e.target.value)} required className="[&_input]:num" />
        <TextField label={t.rateCards.validFrom} type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} required />
        <TextField label={t.rateCards.validTo} type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} hint={t.common.openEnded} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {card ? t.common.save : t.rateCards.create}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
