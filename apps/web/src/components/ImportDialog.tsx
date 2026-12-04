import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { IMPORT_FIELDS, IMPORT_FIELD_LABELS, type ImportField, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { asRuleError } from "../lib/format";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { BlockedPanel } from "./BlockedPanel";
import { useToast } from "./Toast";
import { t } from "../i18n/pt-BR";

interface Preview {
  headers: string[];
  rows: string[][];
}
type Mapping = Partial<Record<ImportField, number>>;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

// Ordem de teste importa: campos mais específicos primeiro; cada coluna alimenta um campo só.
const GUESS: [ImportField, (h: string) => boolean][] = [
  ["code", (h) => h === "#" || h === "id" || h === "n" || h === "no" || h.startsWith("codigo") || h.startsWith("cod")],
  ["after", (h) => /depois|predecess|antecess|dependen/.test(h)],
  ["responsible", (h) => h.includes("responsavel")],
  ["start", (h) => h.includes("inicio")],
  ["finish", (h) => h.includes("termino") || h === "fim" || h.startsWith("fim ")],
  ["status", (h) => h.includes("status") || h.includes("situacao")],
  ["percent", (h) => h.includes("%") || h.includes("percent") || h.includes("avanco")],
  ["group", (h) => h.includes("grupo") || h.includes("fase")],
  ["notes", (h) => /observ|nota|comentario/.test(h)],
  ["name", (h) => /tarefa|nome|atividade/.test(h)],
];

export function suggestMapping(headers: string[]): Mapping {
  const out: Mapping = {};
  const used = new Set<number>();
  for (const [field, test] of GUESS) {
    const i = headers.findIndex((h, idx) => !used.has(idx) && test(norm(h)));
    if (i >= 0) {
      out[field] = i;
      used.add(i);
    }
  }
  return out;
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Importar planilha em 3 passos: ler → mapear colunas → conferir e importar. */
export function ImportDialog({
  projectId,
  onClose,
  onImported,
}: {
  projectId: string;
  onClose: () => void;
  onImported: (adjusted: number) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RuleErrorBody | null>(null);

  const fail = (message: string): RuleErrorBody => ({ code: "VALIDATION", message, missing: [] });

  async function read() {
    setError(null);
    if (!file && !text.trim()) return setError(fail(t.import.pickSource));
    setBusy(true);
    try {
      const body = file ? { fileName: file.name, fileBase64: await toBase64(file) } : { text };
      const p = await api<Preview>("POST", `/api/projects/${projectId}/import/preview`, body);
      if (p.rows.length === 0) return setError(fail(t.import.noRows));
      setPreview(p);
      setMapping(suggestMapping(p.headers));
      setStep(2);
    } catch (e) {
      setError(asRuleError(e));
    } finally {
      setBusy(false);
    }
  }

  function toStep3() {
    setError(null);
    if (mapping.name === undefined) return setError(fail(t.import.nameRequired));
    setStep(3);
  }

  async function confirm() {
    if (!preview) return;
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ created: number; adjusted: number }>("POST", `/api/projects/${projectId}/import`, { rows: preview.rows, mapping });
      toast(t.simple.imported(r.created));
      void qc.invalidateQueries({ queryKey: ["tasks", projectId] });
      void qc.invalidateQueries({ queryKey: ["alerts"] });
      void qc.invalidateQueries({ queryKey: ["projects"] });
      onImported(r.adjusted ?? 0);
      onClose();
    } catch (e) {
      setError(asRuleError(e));
    } finally {
      setBusy(false);
    }
  }

  const mapped = IMPORT_FIELDS.filter((f) => mapping[f] !== undefined);
  const shown = preview?.rows.slice(0, 5) ?? [];
  const stepName = [t.import.step1, t.import.step2, t.import.step3][step - 1];

  return (
    <Dialog open onClose={onClose} title={t.import.title} description={`${t.import.step(step)} · ${stepName}`} width={760}>
      <div className="flex flex-col gap-4">
        {step === 1 && (
          <>
            <label className="flex flex-col gap-1.5 text-label">
              {t.import.pasteLabel}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={8}
                className="num px-3 py-2 rounded-md border border-border-strong bg-surface text-text font-normal focus:outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-label">
              {t.import.fileLabel}
              <input
                type="file"
                accept=".xlsx,.csv,text/csv"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-label file:mr-3 file:h-8 file:px-3 file:rounded-md file:border file:border-border-strong file:bg-surface file:text-text file:cursor-pointer"
              />
            </label>
          </>
        )}

        {step === 2 && preview && (
          <>
            <p className="m-0 text-text-muted">{t.import.mapHint}</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              {IMPORT_FIELDS.map((f) => (
                <label key={f} className="flex flex-col gap-1.5 text-label">
                  <span>
                    {IMPORT_FIELD_LABELS[f]}
                    {f === "name" && (
                      <span aria-hidden className="text-critical ml-0.5">
                        *
                      </span>
                    )}
                  </span>
                  <select
                    value={mapping[f] ?? ""}
                    onChange={(e) =>
                      setMapping((m) => {
                        const next = { ...m };
                        if (e.target.value === "") delete next[f];
                        else next[f] = Number(e.target.value);
                        return next;
                      })
                    }
                    className="h-10 px-3 rounded-md border border-border-strong bg-surface text-text font-normal focus:outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft"
                  >
                    <option value="">{t.import.skip}</option>
                    {preview.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {t.import.column(i + 1, h)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </>
        )}

        {step === 3 && preview && (
          <>
            <p className="m-0 text-text-muted">{t.import.previewHint(shown.length, preview.rows.length)}</p>
            <div className="border border-border rounded-md overflow-auto max-h-72">
              <table className="w-full border-separate border-spacing-0 text-label">
                <thead>
                  <tr>
                    {mapped.map((f) => (
                      <th key={f} className="text-left text-caption font-medium text-text-muted bg-surface-muted px-2 py-1.5 border-b border-border whitespace-nowrap">
                        {IMPORT_FIELD_LABELS[f]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => (
                    <tr key={i}>
                      {mapped.map((f) => (
                        <td key={f} className="px-2 py-1.5 border-b border-border whitespace-nowrap">
                          {r[mapping[f]!] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {error && <BlockedPanel error={error} />}

        <div className="flex justify-between gap-2.5">
          <div>
            {step > 1 && (
              <Button
                onClick={() => {
                  setError(null);
                  setStep((s) => (s - 1) as 1 | 2);
                }}
              >
                {t.import.back}
              </Button>
            )}
          </div>
          <div className="flex gap-2.5">
            <Button onClick={onClose}>{t.common.cancel}</Button>
            {step === 1 && (
              <Button variant="primary" onClick={read} disabled={busy}>
                {busy ? t.import.reading : t.import.read}
              </Button>
            )}
            {step === 2 && (
              <Button variant="primary" onClick={toStep3}>
                {t.import.next}
              </Button>
            )}
            {step === 3 && preview && (
              <Button variant="primary" onClick={confirm} disabled={busy}>
                {busy ? t.import.importing : t.import.confirm(preview.rows.length)}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
