import { useRef, useState, type FormEvent } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { EXPENSE_CATEGORIES, type RuleErrorBody } from "@sprezza/shared";
import { api, apiUpload } from "../../lib/api";
import { downloadUrl } from "../../lib/documents";
import { asRuleError, fmtBRL, fmtDate, todayIso } from "../../lib/format";
import { useExpenses, useRefreshTrad, useWbs, type Expense } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextField } from "../TextField";
import { useToast } from "../Toast";

/** Despesas do projeto (entram no AC). Quem lança e quando é decisão do servidor. */
export function ExpensesPanel({ projectId }: { projectId: string }) {
  const q = useExpenses(projectId);
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [adding, setAdding] = useState(false);

  async function remove(e: Expense) {
    try {
      await api("DELETE", `/api/projects/${projectId}/expenses/${e.id}`);
      setError(null);
      toast(t.trad.expenses.removed);
    } catch (err) {
      setError(asRuleError(err));
    }
    refresh();
  }

  const columns: ColumnDef<Expense, unknown>[] = [
      { header: t.trad.expenses.date, accessorKey: "spentOn", cell: (c) => <span className="num">{fmtDate(String(c.getValue()))}</span> },
      { header: t.trad.expenses.description, accessorKey: "description" },
      { header: t.trad.expenses.category, accessorKey: "category", cell: (c) => t.trad.expenses.categories[String(c.getValue())] ?? String(c.getValue()) },
      { header: t.trad.expenses.wbs, accessorKey: "wbsCode", cell: (c) => <span className="num text-text-muted">{String(c.getValue() ?? "—")}</span> },
      {
        header: () => <span className="block text-right">{t.trad.expenses.amount}</span>,
        accessorKey: "amount",
        cell: (c) => <span className="num block text-right">{fmtBRL(String(c.getValue()))}</span>,
      },
      {
        header: t.trad.expenses.receipt,
        id: "receipt",
        cell: (c) => <ReceiptCell projectId={projectId} expense={c.row.original} onError={setError} onSaved={() => { setError(null); toast(t.trad.expenses.receiptSaved); refresh(); }} />,
      },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => (
          <div className="flex justify-end">
            <Button size="sm" variant="danger" aria-label={`${t.trad.expenses.remove}: ${c.row.original.description}`} onClick={() => void remove(c.row.original)}>
              {t.common.archive}
            </Button>
          </div>
        ),
      },
  ];

  const total = (q.data ?? []).reduce((s, e) => s + Number(e.amount), 0);
  return (
    <section className="flex flex-col gap-3" aria-label={t.trad.expenses.title}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.trad.expenses.title}</h2>
        <div className="flex items-center gap-4">
          {q.data && q.data.length > 0 && (
            <span className="text-label text-text-muted">
              {t.trad.expenses.total}: <span className="num text-text">{fmtBRL(total)}</span>
            </span>
          )}
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {t.trad.expenses.add}
          </Button>
        </div>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.trad.expenses.hint}</p>
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.trad.expenses.empty} />}
      {adding && (
        <ExpenseDialog
          projectId={projectId}
          onClose={() => setAdding(false)}
          onSaved={() => {
            toast(t.trad.expenses.saved);
            setError(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

/** Comprovante da despesa: link da versão anexada e envio de arquivo (a API decide quem pode). */
function ReceiptCell({ projectId, expense, onError, onSaved }: { projectId: string; expense: Expense; onError: (e: RuleErrorBody) => void; onSaved: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      await apiUpload("POST", `/api/projects/${projectId}/expenses/${expense.id}/attachment`, form);
      onSaved();
    } catch (err) {
      onError(asRuleError(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  const has = expense.documentId != null && expense.documentVersion != null;
  return (
    <div className="flex items-center gap-2">
      {has ? (
        <a
          href={downloadUrl(projectId, expense.documentId!, expense.documentVersion!)}
          download
          className="num text-accent rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
          aria-label={`${t.docs.download}: ${t.trad.expenses.receipt} ${expense.description}`}
        >
          v{expense.documentVersion}
        </a>
      ) : (
        <span className="text-text-muted">—</span>
      )}
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label={`${t.trad.expenses.receipt}: ${expense.description}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => input.current?.click()} aria-label={`${has ? t.trad.expenses.newReceipt : t.trad.expenses.attachReceipt}: ${expense.description}`}>
        {has ? t.trad.expenses.newReceipt : t.trad.expenses.attachReceipt}
      </Button>
    </div>
  );
}

function ExpenseDialog({ projectId, onClose, onSaved }: { projectId: string; onClose: () => void; onSaved: () => void }) {
  const wbs = useWbs(projectId);
  const [f, setF] = useState({ spentOn: todayIso(), amount: "", category: "opex", description: "", wbsNodeId: "" });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const amount = Number(f.amount.trim().replace(/\./g, "").replace(",", "."));
    try {
      await api("POST", `/api/projects/${projectId}/expenses`, {
        spentOn: f.spentOn,
        amount,
        category: f.category,
        description: f.description,
        ...(f.wbsNodeId ? { wbsNodeId: f.wbsNodeId } : {}),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.trad.expenses.add}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.trad.expenses.date} type="date" value={f.spentOn} onChange={set("spentOn")} required />
        <TextField label={t.trad.expenses.amount} inputMode="decimal" value={f.amount} onChange={set("amount")} required className="[&_input]:font-mono [&_input]:text-right" />
        <SelectField label={t.trad.expenses.category} value={f.category} onChange={set("category")} options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: t.trad.expenses.categories[c] ?? c }))} />
        <TextField label={t.trad.expenses.description} value={f.description} onChange={set("description")} required />
        <SelectField
          label={t.trad.expenses.wbs}
          value={f.wbsNodeId}
          onChange={set("wbsNodeId")}
          options={[{ value: "", label: t.trad.expenses.noWbs }, ...(wbs.data ?? []).map((n) => ({ value: n.id, label: `${n.code} · ${n.name}` }))]}
        />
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
