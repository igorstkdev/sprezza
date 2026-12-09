import { useState, type FormEvent } from "react";
import { Download, Paperclip } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { downloadUrl, fmtInstantDate, useDocuments, useGates, useRefreshDocs, type GateDto } from "../../lib/documents";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";

/** Gates G1 a G4 do projeto Tradicional/Híbrido. Evidência só se acrescenta e nunca bloqueia o avanço. */
export function GatesPanel({ projectId }: { projectId: string }) {
  const q = useGates(projectId);
  const [attaching, setAttaching] = useState<GateDto | null>(null);
  const toast = useToast();
  const refresh = useRefreshDocs(projectId);

  return (
    <section className="flex flex-col gap-3" aria-label={t.gates.title}>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-subtitle">{t.gates.title}</h2>
        <p className="m-0 text-caption text-text-muted">{t.gates.hint}</p>
      </div>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {(q.data ?? []).map((g) => (
          <div key={g.id} className="bg-surface border border-border rounded-lg px-4 py-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-label font-semibold">{t.gates.names[g.gate] ?? g.gate}</h3>
              <StatusPill tone={g.status === "approved" ? "good" : "warn"}>{g.status === "approved" ? t.gates.approved : t.gates.pending}</StatusPill>
            </div>
            {g.status === "approved" && g.approvedAt && (
              <p className="m-0 text-caption text-text-muted">{t.gates.approvedBy(g.approvedByName ?? "—", fmtInstantDate(g.approvedAt))}</p>
            )}
            <div className="flex flex-col gap-1">
              <span className="text-caption text-text-muted">{t.gates.evidence}</span>
              {g.evidence.length === 0 ? (
                <span className="text-label text-text-muted">{t.gates.noEvidence}</span>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col gap-1">
                  {g.evidence.map((ev) => (
                    <li key={ev.id} className="flex items-center justify-between gap-3 text-label">
                      <span>
                        {ev.title} <span className="num text-text-muted">v{ev.currentVersion}</span>
                        {ev.archived && <span className="text-text-muted"> · {t.gates.archivedDoc}</span>}
                      </span>
                      <a
                        href={downloadUrl(projectId, ev.id, ev.currentVersion)}
                        download
                        aria-label={t.docs.downloadVersion(ev.title, ev.currentVersion)}
                        className="inline-flex items-center gap-1 text-accent rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
                      >
                        <Download size={16} strokeWidth={1.5} aria-hidden />
                        {t.docs.download}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <Button size="sm" onClick={() => setAttaching(g)} aria-label={`${t.gates.attach}: ${t.gates.names[g.gate] ?? g.gate}`}>
                <Paperclip size={16} strokeWidth={1.5} aria-hidden />
                {t.gates.attach}
              </Button>
            </div>
          </div>
        ))}
      </div>
      {attaching && (
        <AttachDialog
          projectId={projectId}
          gate={attaching}
          onClose={() => setAttaching(null)}
          onSaved={() => {
            toast(t.gates.attached);
            refresh();
          }}
        />
      )}
    </section>
  );
}

function AttachDialog({ projectId, gate, onClose, onSaved }: { projectId: string; gate: GateDto; onClose: () => void; onSaved: () => void }) {
  const docs = useDocuments(projectId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const already = new Set(gate.evidence.map((e) => e.id));
  const available = (docs.data ?? []).filter((d) => !already.has(d.id));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", `/api/projects/${projectId}/gates/${gate.gate}/evidence`, { documentIds: [...picked] });
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.gates.attachTitle} description={`${t.gates.names[gate.gate] ?? gate.gate}. ${t.gates.attachHint}`} width={520}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {docs.error && <BlockedPanel error={asRuleError(docs.error)} />}
        {docs.data && available.length === 0 && <p className="m-0 text-text-muted">{t.gates.noDocs}</p>}
        <ul className="m-0 p-0 list-none flex flex-col gap-1.5 max-h-72 overflow-y-auto">
          {available.map((d) => (
            <li key={d.id}>
              <label className="flex items-center gap-2.5 text-label cursor-pointer">
                <input
                  type="checkbox"
                  checked={picked.has(d.id)}
                  onChange={(e) => {
                    const n = new Set(picked);
                    if (e.target.checked) n.add(d.id);
                    else n.delete(d.id);
                    setPicked(n);
                  }}
                  className="size-4 accent-accent"
                />
                <span>
                  {d.title} <span className="num text-text-muted">v{d.currentVersion}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy || picked.size === 0}>
            {t.gates.attachConfirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
