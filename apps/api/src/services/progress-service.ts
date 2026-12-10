// Avanço físico da tarefa do Tradicional (§4.5, §4.6).
//   TRD-04 Execução só abre com baseline aprovada: avanço antes do G2 é recusado.
//   TRD-09 Avanço > 0% exige início real; 100% exige término real.
//   TRD-11 Tarefa concluída não reabre; retrabalho vira nova tarefa (por CR).
//   TRD-17 Lançar avanço é atualização: resolve o alerta de tarefa parada.
//
// Decisão do Igor (05/12/2026): lançam o Gerente, o PMO e o responsável da
// tarefa; o status é derivado — início real → em andamento; término real com
// 100% → concluída.
//
// Escolhas de implementação (para revisão): término real exige 100%; datas
// reais não podem ser futuras; término real não antes do início real.
import { sql } from "drizzle-orm";
import { PROJECT_PHASE_LABELS, type ProgressInput } from "@sprezza/shared";
import { setAuditTag, withTx, type Db } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { brDate } from "../lib/format.js";
import { resolveAlert } from "./alert-service.js";
import { getSchedule, getTask, lockSchedule, recomputeForecast } from "./schedule-service.js";
import { orgToday } from "./simple-rules-service.js";
import { tradReadable } from "./traditional-service.js";
import { afterTaskWrite } from "./task-signals.js";

export const STALE = "TRD-17";

export function recordProgress(db: Db, auth: AuthCtx, projectId: string, taskId: string, input: ProgressInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    await lockSchedule(tx, projectId);
    await getTask(tx, projectId, taskId);
    const r = await tx.execute<{
      status: string; percent: number | null; actualStart: string | null; actualFinish: string | null; responsible: string | null;
      block: boolean;
    } & Record<string, unknown>>(
      sql`select status::text as status, percent_complete::float8 as percent, actual_start::text as "actualStart",
            actual_finish::text as "actualFinish", responsible_person_id as responsible, is_agile_block as block
          from task where id = ${taskId}`,
    );
    const cur = r.rows[0]!;
    if (cur.block) {
      throw new RuleError(422, "HIB-03", "O avanço do pacote ágil é calculado pelos itens Feitos do backlog do pacote.", [
        "Concluir itens do Product Backlog do pacote",
      ]);
    }
    const allowed =
      auth.role !== "viewer" && (auth.role === "pmo" || a.isManager || (!!cur.responsible && cur.responsible === auth.personId));
    if (!allowed) {
      throw new RuleError(403, "NUC-01", "Só o Gerente, o PMO e o responsável da tarefa lançam avanço.", [
        "Ser o Gerente do projeto ou o responsável da tarefa",
      ]);
    }
    if (a.phase === "closing" || a.phase === "closed") {
      // Decisão do Igor (07/12/2026): depois do G3 o avanço fecha.
      throw new RuleError(422, "VALIDATION", "O avanço só é lançado na Execução.", [
        `Projeto na Execução (fase atual: ${PROJECT_PHASE_LABELS[a.phase]})`,
      ]);
    }
    if (a.phase !== "execution") {
      throw new RuleError(422, "TRD-04", "O avanço só é lançado na Execução, depois da baseline aprovada.", [
        "Baseline aprovada pelo patrocinador e projeto na Execução",
      ]);
    }
    if (a.status !== "active") {
      throw new RuleError(422, "VALIDATION", "Projeto encerrado ou cancelado não recebe avanço.", ["Projeto ativo"]);
    }
    if (cur.status === "completed") {
      throw new RuleError(422, "TRD-11", "Tarefa concluída não reabre nem muda de avanço.", [
        "Retrabalho como nova tarefa vinculada, por change request",
      ]);
    }
    if (cur.status === "cancelled") {
      throw new RuleError(422, "VALIDATION", "Tarefa cancelada não recebe avanço.", ["Tarefa não cancelada"]);
    }

    const next = {
      percent: input.percent ?? cur.percent ?? 0,
      actualStart: input.actualStart !== undefined ? input.actualStart : cur.actualStart,
      actualFinish: input.actualFinish !== undefined ? input.actualFinish : cur.actualFinish,
    };
    const today = await orgToday(tx);
    const bad: string[] = [];
    if (next.actualStart && next.actualStart > today) bad.push(`Início real até hoje (${brDate(today)})`);
    if (next.actualFinish && next.actualFinish > today) bad.push(`Término real até hoje (${brDate(today)})`);
    if (next.actualStart && next.actualFinish && next.actualFinish < next.actualStart) bad.push("Término real em ou após o início real");
    if (next.actualFinish && !next.actualStart) bad.push("Início real");
    if (bad.length) throw new RuleError(422, "VALIDATION", "Datas reais inválidas.", bad);

    const missing: string[] = [];
    if (next.percent > 0 && !next.actualStart) missing.push("Início real");
    if (next.percent >= 100 && !next.actualFinish) missing.push("Término real");
    if (next.actualFinish && next.percent < 100) missing.push("100% concluído");
    if (missing.length) {
      throw new RuleError(422, "TRD-09", "O avanço precisa das datas reais.", missing);
    }

    const status = next.actualFinish ? "completed" : next.actualStart ? "in_progress" : "not_started";
    const changed =
      next.percent !== (cur.percent ?? 0) || next.actualStart !== cur.actualStart || next.actualFinish !== cur.actualFinish;
    if (!changed) {
      // Nada mudou: não conta como atualização (TRD-17).
      throw new RuleError(422, "VALIDATION", "Nada a lançar: o avanço informado é igual ao atual.", [
        "Percentual ou data real diferente do atual",
      ]);
    }
    if (status !== cur.status) await setAuditTag(tx, "state_change", null);
    await tx.execute(
      sql`update task set percent_complete = ${next.percent}, actual_start = ${next.actualStart},
            actual_finish = ${next.actualFinish}, status = ${status}, last_progress_on = ${today}
          where id = ${taskId}`,
    );
    if (status !== cur.status) await setAuditTag(tx, null, null);
    await resolveAlert(tx, STALE, taskId);
    await afterTaskWrite(tx, projectId, taskId, { responsible: cur.responsible, status: cur.status });
    await recomputeForecast(tx, projectId, today);
    const t = await tx.execute<Record<string, unknown>>(
      sql`select id, status::text as status, percent_complete::text as "percentComplete",
            actual_start::text as "actualStart", actual_finish::text as "actualFinish"
          from task where id = ${taskId}`,
    );
    return { task: t.rows[0]! };
  }).then(async (out) => ({ ...out, schedule: await getSchedule(db, auth, projectId) }));
}
