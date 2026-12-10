// Regras automáticas do Projeto Simples que não dependem de quem age:
//   SIM-03 tarefa vencida e não concluída gera alerta (responsável e gestor);
//   SIM-04 saúde "Prazo simples" calculada (§8.1), sem EVM.
// Rodam a cada escrita de tarefa e na varredura diária (sweep-service).
//
// Decisões do Igor (04/12/2026): um alerta por tarefa; dono = responsável da
// tarefa ou, sem ele, o Responsável do projeto, que também vê o alerta.
// Canceladas ficam fora da conta da saúde; projeto sem tarefas = n_a; a geral é
// a pior das dimensões aplicáveis (fatia 9a: prazo simples, riscos e issues).
//
// Escolhas de implementação (para revisão): vencida = término < hoje no fuso
// da organização e categoria fora de concluída/cancelada; só em projeto ativo.
import { sql } from "drizzle-orm";
import type { HealthLevel } from "@sprezza/shared";
import type { Tx } from "../db/client.js";
import { brDate } from "../lib/format.js";
import type { WorkCalendar } from "../lib/workdays.js";
import { raiseAlert, resolveAlert } from "./alert-service.js";
import { recomputeHealth } from "./health-service.js";

export const OVERDUE = "SIM-03";

/** Hoje no fuso da organização do contexto. */
export async function orgToday(tx: Tx): Promise<string> {
  const r = await tx.execute<{ d: string } & Record<string, unknown>>(
    sql`select (now() at time zone o.timezone)::date::text as d from organization o where o.id = app_org_id()`,
  );
  return r.rows[0]!.d;
}

export async function loadCalendar(tx: Tx): Promise<WorkCalendar> {
  const c = await tx.execute<{ workdays: number[] } & Record<string, unknown>>(
    sql`select workdays from work_calendar where org_id = app_org_id()`,
  );
  const h = await tx.execute<{ d: string } & Record<string, unknown>>(
    sql`select date::text as d from holiday where archived_at is null`,
  );
  return {
    workdays: c.rows[0]?.workdays ?? [1, 2, 3, 4, 5],
    holidays: new Set(h.rows.map((r) => r.d)),
  };
}

/** SIM-03: abre, atualiza ou resolve o alerta de cada tarefa. */
export async function evaluateOverdue(tx: Tx, taskIds: readonly string[], today: string): Promise<void> {
  if (!taskIds.length) return;
  const ids = sql.join(taskIds.map((id) => sql`${id}::uuid`), sql`, `);
  const r = await tx.execute<
    {
      id: string;
      name: string;
      finish: string | null;
      overdue: boolean;
      project_id: string;
      owner: string | null;
    } & Record<string, unknown>
  >(
    sql`select t.id, t.name, t.planned_finish::text as finish, t.project_id,
          (t.archived_at is null and p.archived_at is null and p.status = 'active' and p.type = 'simple'
            and t.planned_finish is not null and t.planned_finish < ${today}::date
            and t.status not in ('completed', 'cancelled')) as overdue,
          coalesce(t.responsible_person_id,
            (select m.person_id from project_member m
              where m.project_id = p.id and m.archived_at is null and m.role in ('responsible', 'project_manager')
              order by m.role = 'responsible' desc, m.created_at limit 1),
            p.manager_person_id) as owner
        from task t join project p on p.id = t.project_id
        where t.id in (${ids})`,
  );
  for (const t of r.rows) {
    if (!t.overdue) {
      await resolveAlert(tx, OVERDUE, t.id);
      continue;
    }
    await raiseAlert(tx, {
      ruleCode: OVERDUE,
      severity: "warning",
      title: `Tarefa vencida: ${t.name} (término ${brDate(t.finish!)})`,
      entityType: "task",
      entityId: t.id,
      projectId: t.project_id,
      ownerPersonId: t.owner,
    });
  }
}

/** Faixas do §8.1 "Prazo simples": nenhuma vencida, até 10%, mais de 10%. */
export function scheduleLevel(counted: number, overdue: number): HealthLevel {
  if (counted === 0) return "n_a";
  if (overdue === 0) return "green";
  return overdue * 10 <= counted ? "amber" : "red";
}

/**
 * SIM-04: recalcula a saúde do projeto Simples. Desde a fatia 9a a conta de
 * todas as dimensões mora em health-service (Prazo simples + Riscos + Issues).
 */
export async function recomputeSimpleHealth(tx: Tx, projectId: string, today: string): Promise<void> {
  const r = await tx.execute<{ type: string } & Record<string, unknown>>(sql`select type::text as type from project where id = ${projectId}`);
  if (r.rows[0]?.type !== "simple") return;
  await recomputeHealth(tx, projectId, today);
}
