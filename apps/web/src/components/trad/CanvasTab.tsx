import { Fragment, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { useCanvas, type CanvasDto, type CanvasTextKey } from "../../lib/documents";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { TextAreaField, TextField } from "../TextField";
import { useToast } from "../Toast";

type Col = "why" | "what" | "who" | "how" | "when";
const COLUMNS: { key: Col; blocks: CanvasTextKey[] }[] = [
  { key: "why", blocks: ["justifications", "smartObjective", "benefits"] },
  { key: "what", blocks: ["product", "requirements"] },
  { key: "who", blocks: ["stakeholders", "team"] },
  { key: "how", blocks: ["assumptions", "deliverableGroups", "constraints"] },
  { key: "when", blocks: ["risks", "costs"] },
];

/** Project Model Canvas. `simple` = registro (sem gerar TAP). A API decide quem edita e quem gera o rascunho. */
export function CanvasTab({ projectId, simple = false }: { projectId: string; simple?: boolean }) {
  const q = useCanvas(projectId);
  if (q.error) return <BlockedPanel error={asRuleError(q.error)} />;
  if (!q.data) return <span className="text-text-muted">{t.common.loading}</span>;
  return <CanvasForm key={JSON.stringify(q.data)} projectId={projectId} canvas={q.data} simple={simple} />;
}

function CanvasForm({ projectId, canvas, simple }: { projectId: string; canvas: CanvasDto; simple: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const b = canvas.blocks;
  const [text, setText] = useState<Record<CanvasTextKey, string>>(() => {
    const o = {} as Record<CanvasTextKey, string>;
    for (const c of COLUMNS) for (const k of c.blocks) o[k] = b[k] ?? "";
    return o;
  });
  const [timeline, setTimeline] = useState<{ name: string; date: string }[]>(b.timeline ?? []);
  const [cost, setCost] = useState(b.costEstimate == null ? "" : String(b.costEstimate).replace(".", ","));
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = canvas.canEdit;

  async function save(e: FormEvent) {
    e.preventDefault();
    const n = cost.trim() === "" ? null : Number(cost.replace(/\./g, "").replace(",", "."));
    const body: Record<string, unknown> = { timeline, costEstimate: n != null && Number.isFinite(n) ? n : null };
    for (const k of Object.keys(text) as CanvasTextKey[]) body[k] = text[k].trim() === "" ? null : text[k];
    setBusy(true);
    try {
      await api("PUT", `/api/projects/${projectId}/canvas`, body);
      setError(null);
      toast(t.canvas.saved);
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["canvas", projectId] });
    }
  }

  async function generate() {
    setBusy(true);
    try {
      const r = await api<{ filled: string[] }>("POST", `/api/projects/${projectId}/canvas/generate-charter`);
      setError(null);
      toast(t.canvas.generated(r.filled.length));
      void qc.invalidateQueries({ queryKey: ["charter", projectId] });
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.canvas.title}</h2>
        <div className="flex gap-2.5">
          {!simple && canvas.canGenerateCharter && (
            <Button disabled={busy} onClick={() => void generate()}>
              {t.canvas.generate}
            </Button>
          )}
          {editable && (
            <Button variant="primary" type="submit" disabled={busy}>
              {t.canvas.save}
            </Button>
          )}
        </div>
      </div>
      <p className="m-0 text-caption text-text-muted">{simple ? t.canvas.simpleHint : t.canvas.hint}</p>
      {!editable && <p className="m-0 text-text-muted">{t.canvas.readOnly}</p>}
      {error && <BlockedPanel error={error} />}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 items-start">
        {COLUMNS.map((c) => (
          <section key={c.key} className="flex flex-col gap-3" aria-label={t.canvas.columns[c.key]}>
            <h3 className="m-0 text-label font-semibold text-text-muted">{t.canvas.columns[c.key]}</h3>
            {c.blocks.map((k) => (
              <Fragment key={k}>
              <div className="bg-surface border border-border rounded-lg p-3">
                <TextAreaField
                  label={t.canvas.blocks[k] ?? k}
                  value={text[k]}
                  readOnly={!editable}
                  rows={4}
                  onChange={(e) => setText({ ...text, [k]: e.target.value })}
                />
                {k === "costs" && (
                  <div className="mt-3">
                    {editable ? (
                      <TextField
                        label={t.canvas.costEstimate}
                        inputMode="decimal"
                        value={cost}
                        onChange={(e) => setCost(e.target.value)}
                        className="[&_input]:font-mono [&_input]:tabular-nums [&_input]:text-right"
                      />
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        <span className="text-label">{t.canvas.costEstimate}</span>
                        <span className="num">{b.costEstimate == null ? "—" : String(b.costEstimate).replace(".", ",")}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            {k === "risks" && (
              <fieldset className="m-0 bg-surface border border-border rounded-lg p-3 flex flex-col gap-2 min-w-0">
                <legend className="px-1 text-label">{t.canvas.timeline}</legend>
                {timeline.length === 0 && <span className="text-text-muted text-label">{t.canvas.noTimeline}</span>}
                {timeline.map((m, i) => (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    <TextField
                      className="grow min-w-32"
                      label={t.canvas.timelineName}
                      value={m.name}
                      readOnly={!editable}
                      onChange={(e) => setTimeline(timeline.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                    />
                    <TextField
                      label={t.canvas.timelineDate}
                      type="date"
                      value={m.date}
                      readOnly={!editable}
                      onChange={(e) => setTimeline(timeline.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))}
                    />
                    {editable && (
                      <Button size="md" variant="ghost" aria-label={t.canvas.removeTimeline} onClick={() => setTimeline(timeline.filter((_, j) => j !== i))}>
                        <X size={16} strokeWidth={1.5} aria-hidden />
                      </Button>
                    )}
                  </div>
                ))}
                {editable && (
                  <Button size="sm" className="w-fit" onClick={() => setTimeline([...timeline, { name: "", date: "" }])}>
                    <Plus size={16} strokeWidth={1.5} aria-hidden />
                    {t.canvas.addTimeline}
                  </Button>
                )}
              </fieldset>
            )}
              </Fragment>
            ))}
          </section>
        ))}
      </div>
    </form>
  );
}
