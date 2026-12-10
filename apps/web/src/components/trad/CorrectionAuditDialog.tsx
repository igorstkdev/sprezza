import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { asRuleError, auditActor } from "../../lib/format";
import { t } from "../../i18n/pt-BR";
import type { SchedTask } from "../../lib/traditional";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";

interface AuditEntry {
  id: string;
  entityType: string;
  entityId: string | null;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  actorName: string | null;
  /** AUT-03: escrita feita por automação. */
  automationName?: string | null;
  occurredAt: string;
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

/**
 * COR-04: abre o registro de auditoria da correção (não há tela de auditoria própria; o
 * endpoint /api/audit é filtrado pela tarefa). Quem não vê a auditoria recebe a recusa do servidor.
 */
export function CorrectionAuditDialog({ projectId, task, onClose }: { projectId: string; task: SchedTask; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["audit", "task", task.id],
    queryFn: () => api<AuditEntry[]>("GET", `/api/audit?projectId=${projectId}&entityType=task&entityId=${task.id}`),
    retry: false,
  });
  const entry = q.data?.find((e) => e.id === task.correctionAuditId) ?? q.data?.find((e) => e.action === "correction" && e.entityId === task.id);
  const changed = entry ? Object.keys({ ...entry.before, ...entry.after }).filter((k) => show(entry.before?.[k]) !== show(entry.after?.[k])) : [];

  return (
    <Dialog open onClose={onClose} title={t.trad.exec.auditTitle} description={`${task.code} ${task.name}`} width={560}>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && !entry && <p className="m-0 text-text-muted">{t.trad.exec.auditEmpty}</p>}
      {entry && (
        <div className="flex flex-col gap-3" data-testid="correction-audit">
          <p className="m-0 text-label text-text-muted">{t.trad.exec.auditBy(auditActor(entry), new Date(entry.occurredAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }))}</p>
          {entry.reason && (
            <p className="m-0">
              <span className="text-text-muted">{t.trad.exec.auditReason}: </span>
              {entry.reason}
            </p>
          )}
          {changed.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-label">{t.trad.exec.auditChanges}</span>
              <ul className="m-0 pl-5 flex flex-col gap-1">
                {changed.map((k) => (
                  <li key={k}>
                    <span className="num text-text-muted">{k}</span>: <span className="num">{show(entry.before?.[k])}</span> → <span className="num">{show(entry.after?.[k])}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="flex justify-end">
        <Button onClick={onClose}>{t.common.close}</Button>
      </div>
    </Dialog>
  );
}
