// Varredura diária (SIM-03, SIM-04; TRD-16 e TRD-17 na fatia 5a; saúde e aderência na 9a): quando o dia vira, tarefas que venceram
// sem nenhuma escrita precisam do alerta e a saúde muda. Roda em cada
// organização, no fuso dela, sem usuário no contexto (auditoria sem ator).
// Idempotente: rodar duas vezes no mesmo dia não abre alerta repetido.
import { sql } from "drizzle-orm";
import { withTx, type Db } from "../db/client.js";
import { sweepTraditional } from "./evm-service.js";
import { sweepAdherence } from "./adherence-service.js";
import { recomputeHealth } from "./health-service.js";
import { evaluateOverdue, orgToday, OVERDUE } from "./simple-rules-service.js";
import { sweepNotifications } from "./notification-sweep.js";

export interface SweepOptions {
  /** Só nos testes: simula o dia. */
  today?: string;
  /** Só nos testes: limita a varredura a estas organizações. */
  orgIds?: string[];
  /** Só nos testes: o instante (status report da segunda, §9.2). Com `today` e sem `now`, não há status report. */
  now?: string;
}

export async function runDailySweep(db: Db, opts: SweepOptions = {}): Promise<{ orgs: number }> {
  const orgs = await db.execute<{ id: string } & Record<string, unknown>>(sql`select sweep_org_ids() as id`);
  const only = opts.orgIds ? new Set(opts.orgIds) : null;
  for (const { id: orgId } of orgs.rows) {
    if (only && !only.has(orgId)) continue;
    await withTx(db, { orgId }, async (tx) => {
      const today = opts.today ?? (await orgToday(tx));
      const tasks = await tx.execute<{ id: string } & Record<string, unknown>>(
        sql`select t.id from task t join project p on p.id = t.project_id
            where p.type = 'simple' and t.archived_at is null and p.archived_at is null
              and t.planned_finish < ${today}::date and t.status not in ('completed', 'cancelled')
            union
            select a.entity_id from alert a
            where a.rule_code = ${OVERDUE} and a.resolved_at is null and a.archived_at is null`,
      );
      await evaluateOverdue(tx, tasks.rows.map((t) => t.id), today);
      // Fatia 5a: previsão, snapshot semanal de EVM (TRD-16) e tarefa parada (TRD-17).
      await sweepTraditional(tx, today);
      // Fatia 9a: saúde de todos os projetos (§8.1) e Índice de Aderência do dia (§8.4).
      const projects = await tx.execute<{ id: string } & Record<string, unknown>>(
        sql`select id from project where archived_at is null`,
      );
      for (const p of projects.rows) await recomputeHealth(tx, p.id, today);
      await sweepAdherence(tx, today);
      // Fatia 10: avisos da §9.2 que dependem do dia (e o status report da segunda).
      const now = opts.now ?? (opts.today ? null : new Date().toISOString());
      await sweepNotifications(tx, today, now);
    });
  }
  return { orgs: orgs.rows.length };
}

/**
 * Agenda a varredura: ao subir e a cada 15 minutos. Cada execução só muda o
 * que mudou, então a virada do dia é percebida em até 15 minutos em qualquer fuso.
 */
export function scheduleDailySweep(db: Db, log: { error: (o: object, m: string) => void }): () => void {
  const run = () => runDailySweep(db).catch((err: unknown) => log.error({ err }, "Varredura diária falhou"));
  void run();
  const timer = setInterval(run, 15 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
