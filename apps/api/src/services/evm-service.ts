// EVM do Tradicional (§4.5) e snapshot semanal (TRD-16), alerta de tarefa parada (TRD-17).
//
// Decisões do Igor (05/12/2026):
//   - PV linear por dia útil, somado por semana; BAC = soma do custo planejado das tarefas da baseline;
//   - AC = custo das horas apontadas (NUC-07) + despesas;
//   - índices e valores agregados visíveis a quem vê o projeto;
//   - snapshot: semana de segunda a domingo, gravado na primeira varredura depois
//     do domingo; semana perdida gravada depois com late = true; imutável;
//   - TRD-17: atualização = avanço ou horas; limite em dias úteis; alerta ao
//     responsável da tarefa (ou ao Gerente).
//
// Escolhas de implementação (para revisão): o EV usa o % atual das tarefas da
// baseline vigente; tarefas fora da baseline (sem CR) não entram no EV.
import { sql } from "drizzle-orm";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { computeEvm, pvCumulativeAt, weekStartOf, type EvmResult } from "../lib/evm.js";
import { addDays, countWorkdays, type WorkCalendar } from "../lib/workdays.js";
import { raiseAlert, resolveAlert } from "./alert-service.js";
import { baselinePvTasks } from "./baseline-service.js";
import { loadPolicy } from "./policy-service.js";
import { STALE } from "./progress-service.js";
import { recomputeForecast } from "./schedule-service.js";
import { loadCalendar, orgToday } from "./simple-rules-service.js";
import { tradReadable } from "./traditional-service.js";

export interface EvmDto extends EvmResult {
  statusDate: string;
  baselineVersion: number;
  baselineFinish: string | null;
  forecastFinish: string | null;
}

async function currentBaseline(tx: Tx, projectId: string) {
  const r = await tx.execute<{ id: string; version: number } & Record<string, unknown>>(
    sql`select id, version from baseline where project_id = ${projectId} order by version desc limit 1`,
  );
  return r.rows[0] ?? null;
}

/** EVM do projeto na data de status (inclusive), com a baseline vigente. */
export async function evmAt(tx: Tx, projectId: string, statusDate: string, cal: WorkCalendar): Promise<EvmDto | null> {
  const b = await currentBaseline(tx, projectId);
  if (!b) return null;
  const pvTasks = await baselinePvTasks(tx, b.id);
  const items = await tx.execute<{ budget: number; percent: number } & Record<string, unknown>>(
    sql`select coalesce(bi.planned_cost, 0)::float8 as budget, coalesce(t.percent_complete, 0)::float8 as percent
        from baseline_item bi join task t on t.id = bi.task_id
        where bi.baseline_id = ${b.id} and (bi.snapshot->>'kind') is distinct from 'milestone'`,
  );
  const ac = await tx.execute<{ ac: number } & Record<string, unknown>>(
    sql`select (coalesce((select sum(cost) from time_entry where project_id = ${projectId} and archived_at is null
                            and work_date <= ${statusDate}::date), 0)
             + coalesce((select sum(amount) from expense where project_id = ${projectId} and archived_at is null
                            and spent_on <= ${statusDate}::date), 0))::float8 as ac`,
  );
  const f = await tx.execute<{ bf: string | null; ff: string | null } & Record<string, unknown>>(
    sql`select (select max(planned_finish)::text from baseline_item where baseline_id = ${b.id} and task_id is not null) as bf,
               (select max(c.forecast_finish)::text from cpm_result c join task t on t.id = c.task_id
                 where t.project_id = ${projectId} and t.archived_at is null and t.status <> 'cancelled') as ff`,
  );
  const bac = pvTasks.reduce((s, t) => s + (t.milestone ? 0 : t.cost), 0);
  const r = computeEvm({ bac, pv: pvCumulativeAt(pvTasks, cal, statusDate), ac: ac.rows[0]!.ac, items: items.rows });
  return { ...r, statusDate, baselineVersion: b.version, baselineFinish: f.rows[0]!.bf, forecastFinish: f.rows[0]!.ff };
}

export function getEvm(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    const today = await orgToday(tx);
    return (await evmAt(tx, projectId, today, await loadCalendar(tx))) ?? { baselineVersion: null };
  });
}

export function listSnapshots(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    const s = await tx.execute<Record<string, unknown>>(
      sql`select week_start::text as "weekStart", baseline_version as "baselineVersion",
            bac::float8 as bac, pv::float8 as pv, ev::float8 as ev, ac::float8 as ac, sv::float8 as sv, cv::float8 as cv,
            spi::float8 as spi, cpi::float8 as cpi, eac_cpi::float8 as "eacCpi", eac_additive::float8 as "eacAdditive",
            eac_composite::float8 as "eacComposite", etc::float8 as etc, vac::float8 as vac, tcpi::float8 as tcpi,
            forecast_finish::text as "forecastFinish", late, to_json(created_at) #>> '{}' as "createdAt"
          from evm_snapshot where project_id = ${projectId} order by week_start`,
    );
    const b = await currentBaseline(tx, projectId);
    const pv = b
      ? await tx.execute<Record<string, unknown>>(
          sql`select period_start::text as "weekStart", pv_cumulative::float8 as "pvCumulative"
              from baseline_pv where baseline_id = ${b.id} order by period_start`,
        )
      : { rows: [] };
    return { snapshots: s.rows, pvCurve: pv.rows, baselineVersion: b?.version ?? null };
  });
}

/**
 * TRD-16: grava os snapshots das semanas de Execução já fechadas (domingo <
 * hoje) que ainda não existem. Idempotente; nunca altera um snapshot gravado.
 */
export async function writeWeeklySnapshots(tx: Tx, projectId: string, startedOn: string, today: string, cal: WorkCalendar) {
  const done = await tx.execute<{ w: string } & Record<string, unknown>>(
    sql`select week_start::text as w from evm_snapshot where project_id = ${projectId}`,
  );
  const have = new Set(done.rows.map((x) => x.w));
  for (let w = weekStartOf(startedOn); addDays(w, 6) < today; w = addDays(w, 7)) {
    if (have.has(w)) continue;
    const sunday = addDays(w, 6);
    const e = await evmAt(tx, projectId, sunday, cal);
    if (!e) return;
    await tx.execute(
      sql`insert into evm_snapshot (project_id, week_start, baseline_version, bac, pv, ev, ac, sv, cv, spi, cpi,
                                    eac_cpi, eac_additive, eac_composite, etc, vac, tcpi, forecast_finish, late)
          values (${projectId}, ${w}, ${e.baselineVersion}, ${e.bac}, ${e.pv}, ${e.ev}, ${e.ac}, ${e.sv}, ${e.cv},
                  ${e.spi}, ${e.cpi}, ${e.eacCpi}, ${e.eacAdditive}, ${e.eacComposite}, ${e.etc}, ${e.vac}, ${e.tcpi},
                  ${e.forecastFinish}, ${today > addDays(w, 7)})
          on conflict (project_id, week_start) do nothing`,
    );
  }
}

/** TRD-17: tarefa em andamento sem avanço nem horas há mais dias úteis que o limite. */
export async function evaluateStaleTasks(tx: Tx, today: string, cal: WorkCalendar) {
  const policy = await loadPolicy(tx);
  const r = await tx.execute<{
    id: string; code: string; name: string; projectId: string; last: string | null; owner: string | null; inProgress: boolean;
  } & Record<string, unknown>>(
    sql`select t.id, t.code, t.name, t.project_id as "projectId",
          coalesce(t.last_progress_on, t.actual_start)::text as last,
          coalesce(t.responsible_person_id, p.manager_person_id) as owner,
          (t.status = 'in_progress' and t.archived_at is null and not t.is_agile_block
             and p.archived_at is null and p.status = 'active') as "inProgress"
        from task t join project p on p.id = t.project_id
        where p.type in ('traditional', 'hybrid')
          and ((t.status = 'in_progress' and t.archived_at is null and not t.is_agile_block)
               or t.id in (select entity_id from alert where rule_code = ${STALE} and resolved_at is null and archived_at is null))`,
  );
  for (const t of r.rows) {
    const idle = t.inProgress && t.last ? countWorkdays(addDays(t.last, 1), today, cal) : 0;
    if (t.inProgress && idle > policy.staleTaskDays) {
      await raiseAlert(tx, {
        ruleCode: STALE,
        severity: "warning",
        title: `Tarefa ${t.code} ${t.name} sem atualização há ${idle} dias úteis (limite ${policy.staleTaskDays})`,
        entityType: "task",
        entityId: t.id,
        projectId: t.projectId,
        ownerPersonId: t.owner,
      });
    } else {
      await resolveAlert(tx, STALE, t.id);
    }
  }
}

/** Parte do Tradicional na varredura diária, por organização. */
export async function sweepTraditional(tx: Tx, today: string) {
  const cal = await loadCalendar(tx);
  const projects = await tx.execute<{ id: string; started: string | null } & Record<string, unknown>>(
    sql`select id, execution_started_on::text as started from project
        where type in ('traditional', 'hybrid') and archived_at is null and status = 'active' and phase in ('execution', 'closing')`,
  );
  for (const p of projects.rows) {
    await recomputeForecast(tx, p.id, today);
    if (p.started) await writeWeeklySnapshots(tx, p.id, p.started, today, cal);
  }
  await evaluateStaleTasks(tx, today, cal);
}
