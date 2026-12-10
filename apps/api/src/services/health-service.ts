// Saúde do projeto (§8.1): calculada no servidor, gravada em project_health, e a
// declarada com justificativa (§8), exibidas lado a lado.
//
// Decisões do Igor (09/12/2026), no plano aprovado da fatia 9a:
//   - Prazo/Custo (Tradicional, Híbrido): SPI, CPI e atraso previsto da baseline vigente.
//   - Sprint (Scrum, Híbrido): burndown × ideal no dia; impedimento crítico aberto
//     há mais de 2 dias deixa vermelho; sem sprint em andamento = n_a; no Híbrido,
//     a pior entre os pacotes ágeis.
//   - Riscos e Issues em todos os tipos; Prazo simples (SIM-04) no Simples.
//   - Declaram: Gerente (Tradicional/Híbrido), Responsável (Simples), PO (Scrum) e
//     PMO; justificativa ≥ 15; auditado (trigger da 0023); a calculada continua ao lado.
//   - Projeto encerrado ou cancelado: a saúde fica congelada no último cálculo.
import { sql } from "drizzle-orm";
import { HEALTH_REASON_MIN, type DeclareHealthInput, type HealthLevel, type WithdrawHealthInput } from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import {
  HEALTH_THRESHOLDS,
  costLevel,
  issuesLevel,
  risksLevel,
  scheduleLevelEvm,
  sprintLevel,
  worstLevel,
} from "../lib/health.js";
import { addDays, countWorkdays, type WorkCalendar } from "../lib/workdays.js";
import { evmAt } from "./evm-service.js";
import { loadPolicy } from "./policy-service.js";
import { assertVisible, projectAccess } from "./project-service.js";
import { loadCalendar, orgToday, scheduleLevel } from "./simple-rules-service.js";
import { burndownSeries } from "./sprint-service.js";

export interface ComputedHealth {
  overall: HealthLevel;
  schedule: HealthLevel;
  cost: HealthLevel;
  sprint: HealthLevel;
  risks: HealthLevel;
  issues: HealthLevel;
  computedAt: string | null;
}

export interface HealthDto {
  computed: ComputedHealth;
  declared: { level: HealthLevel; reason: string; byName: string | null; at: string | null } | null;
}

const NA: Omit<ComputedHealth, "computedAt"> = {
  overall: "n_a", schedule: "n_a", cost: "n_a", sprint: "n_a", risks: "n_a", issues: "n_a",
};

/** Prazo simples (SIM-04): tarefas vencidas sobre as não canceladas. */
async function simpleSchedule(tx: Tx, projectId: string, today: string): Promise<HealthLevel> {
  const r = await tx.execute<{ counted: number; overdue: number } & Record<string, unknown>>(
    sql`select count(*) filter (where status <> 'cancelled')::int as counted,
               count(*) filter (where status not in ('completed', 'cancelled') and planned_finish < ${today}::date)::int as overdue
        from task where project_id = ${projectId} and archived_at is null`,
  );
  return scheduleLevel(r.rows[0]!.counted, r.rows[0]!.overdue);
}

/** Prazo e custo pelo EVM da baseline vigente na data. */
async function evmLevels(tx: Tx, projectId: string, today: string, cal: WorkCalendar) {
  const e = await evmAt(tx, projectId, today, cal);
  if (!e) return { schedule: "n_a" as HealthLevel, cost: "n_a" as HealthLevel };
  let delayRatio: number | null = null;
  if (e.baselineFinish && e.forecastFinish) {
    const s = await tx.execute<{ start: string | null } & Record<string, unknown>>(
      sql`select min(bi.planned_start)::text as start from baseline_item bi
          join baseline b on b.id = bi.baseline_id
          where b.project_id = ${projectId} and b.version = ${e.baselineVersion} and bi.task_id is not null`,
    );
    const start = s.rows[0]?.start ?? e.baselineFinish;
    const duration = Math.max(1, countWorkdays(start, e.baselineFinish, cal));
    delayRatio = e.forecastFinish > e.baselineFinish ? countWorkdays(addDays(e.baselineFinish, 1), e.forecastFinish, cal) / duration : 0;
  }
  // Sem trabalho planejado até a data o SPI não existe; sem custo real, o CPI também não.
  const spi = e.pv > 0 && e.spi !== null && Number.isFinite(e.spi) ? e.spi : null;
  const cpi = e.ac > 0 && e.cpi !== null && Number.isFinite(e.cpi) ? e.cpi : null;
  return { schedule: scheduleLevelEvm({ spi, delayRatio }), cost: costLevel(cpi) };
}

/** Sprint em andamento de cada escopo ágil do projeto; a pior vale. */
async function sprintHealth(tx: Tx, projectId: string, today: string): Promise<HealthLevel> {
  const levels = (await sprintLevels(tx, projectId, today)).map((x) => x.level);
  return levels.length ? worstLevel(levels) : "n_a";
}

/** Saúde de cada sprint em andamento (também usada pelo aviso "Sprint Goal em risco", fatia 10). */
export async function sprintLevels(
  tx: Tx,
  projectId: string,
  today: string,
): Promise<{ id: string; scopeId: string; endDate: string; level: HealthLevel }[]> {
  const r = await tx.execute<{
    id: string; scopeId: string; startDate: string; endDate: string; estimation: string | null;
  } & Record<string, unknown>>(
    sql`select s.id, s.agile_scope_id as "scopeId", s.start_date::text as "startDate", s.end_date::text as "endDate",
               a.practices->>'estimation' as estimation
        from sprint s join agile_scope a on a.id = s.agile_scope_id
        where a.project_id = ${projectId} and a.archived_at is null and s.archived_at is null and s.state = 'active'
          and s.start_date is not null and s.end_date is not null`,
  );
  const levels: { id: string; scopeId: string; endDate: string; level: HealthLevel }[] = [];
  for (const sp of r.rows) {
    const unit = (sp.estimation ?? "points") === "none" ? "items" : ((sp.estimation ?? "points") as "points" | "hours");
    const { total, days } = await burndownSeries(tx, sp, unit, today);
    const day = days.filter((d) => d.date <= today).at(-1);
    const imp = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int as n from issue i join organization o on o.id = app_org_id()
          where i.kind = 'impediment' and i.priority = 'critical' and i.archived_at is null
            and i.status in ('open', 'in_progress')
            and (i.agile_scope_id = ${sp.scopeId} or i.sprint_id = ${sp.id})
            and ${today}::date - (i.created_at at time zone o.timezone)::date > ${HEALTH_THRESHOLDS.impedimentDays}::int`,
    );
    levels.push({
      id: sp.id,
      scopeId: sp.scopeId,
      endDate: sp.endDate,
      level: sprintLevel({
        total,
        ideal: day?.ideal ?? total,
        remaining: day?.remaining ?? total,
        criticalImpedimentOverdue: imp.rows[0]!.n > 0,
      }),
    });
  }
  return levels;
}

async function governanceLevels(tx: Tx, projectId: string, today: string) {
  const policy = await loadPolicy(tx);
  const risks = await tx.execute<{ hasPlan: boolean; overdue: boolean } & Record<string, unknown>>(
    sql`select coalesce(btrim(response_plan), '') <> '' as "hasPlan", coalesce(due_date < ${today}::date, false) as overdue
        from risk where project_id = ${projectId} and archived_at is null
          and status in ('identified', 'analyzing', 'planned', 'monitoring')
          and probability * impact >= ${policy.criticalRiskScore}`,
  );
  const issues = await tx.execute<{ overdue: boolean } & Record<string, unknown>>(
    sql`select coalesce(due_date < ${today}::date, false) as overdue
        from issue where project_id = ${projectId} and archived_at is null
          and priority = 'critical' and status in ('open', 'in_progress')`,
  );
  return { risks: risksLevel(risks.rows), issues: issuesLevel(issues.rows) };
}

/** Recalcula e grava a saúde do projeto ativo. Encerrado/cancelado fica congelado. */
export async function recomputeHealth(tx: Tx, projectId: string, today: string): Promise<void> {
  const p = await tx.execute<{ type: string; status: string; phase: string | null; frozen: boolean } & Record<string, unknown>>(
    sql`select type::text as type, status::text as status, phase::text as phase,
               exists (select 1 from project_health h where h.project_id = p.id) and p.status <> 'active' as frozen
        from project p where p.id = ${projectId} and p.archived_at is null`,
  );
  const row = p.rows[0];
  if (!row || row.frozen) return;
  const h = { ...NA };
  const cal = await loadCalendar(tx);
  if (row.type === "simple") h.schedule = await simpleSchedule(tx, projectId, today);
  if (row.type === "traditional" || row.type === "hybrid") Object.assign(h, await evmLevels(tx, projectId, today, cal));
  if (row.type === "scrum" || row.type === "hybrid") h.sprint = await sprintHealth(tx, projectId, today);
  Object.assign(h, await governanceLevels(tx, projectId, today));
  h.overall = worstLevel([h.schedule, h.cost, h.sprint, h.risks, h.issues]);
  await tx.execute(
    sql`insert into project_health (project_id, overall, schedule, cost, sprint, risks, issues, computed_at)
        values (${projectId}, ${h.overall}, ${h.schedule}, ${h.cost}, ${h.sprint}, ${h.risks}, ${h.issues}, now())
        on conflict (project_id) do update
          set overall = excluded.overall, schedule = excluded.schedule, cost = excluded.cost, sprint = excluded.sprint,
              risks = excluded.risks, issues = excluded.issues, computed_at = excluded.computed_at`,
  );
}

/** Recalcula com o "hoje" da organização (gancho depois das escritas). */
export async function refreshHealth(tx: Tx, projectId: string): Promise<void> {
  await recomputeHealth(tx, projectId, await orgToday(tx));
}

async function readHealth(tx: Tx, projectId: string): Promise<HealthDto> {
  const r = await tx.execute<Record<string, unknown>>(
    sql`select h.overall, h.schedule, h.cost, h.sprint, h.risks, h.issues,
               to_json(h.computed_at) #>> '{}' as "computedAt",
               h.declared, h.declared_reason as reason, to_json(h.declared_at) #>> '{}' as "declaredAt",
               (select pe.name from app_user u join person pe on pe.id = u.person_id where u.id = h.declared_by) as "byName"
        from project_health h where h.project_id = ${projectId}`,
  );
  const x = r.rows[0];
  if (!x) return { computed: { ...NA, computedAt: null }, declared: null };
  return {
    computed: {
      overall: x.overall as HealthLevel, schedule: x.schedule as HealthLevel, cost: x.cost as HealthLevel,
      sprint: x.sprint as HealthLevel, risks: x.risks as HealthLevel, issues: x.issues as HealthLevel,
      computedAt: (x.computedAt as string | null) ?? null,
    },
    declared: x.declared
      ? { level: x.declared as HealthLevel, reason: x.reason as string, byName: (x.byName as string | null) ?? null, at: (x.declaredAt as string | null) ?? null }
      : null,
  };
}

export function getHealth(db: Db, auth: AuthCtx, projectId: string): Promise<HealthDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertVisible(await projectAccess(tx, auth, projectId));
    return readHealth(tx, projectId);
  });
}

/** Gerente (Tradicional/Híbrido), Responsável (Simples), PO (Scrum) ou PMO. */
async function assertDeclarer(tx: Tx, auth: AuthCtx, projectId: string): Promise<void> {
  const a = await projectAccess(tx, auth, projectId);
  assertVisible(a);
  // Fatia 9b (revisão): a saúde de projeto encerrado ou cancelado está congelada, inclusive a declarada.
  if (a.status !== "active") {
    const label = a.status === "cancelled" ? "Cancelado" : "Encerrado";
    throw new RuleError(422, "VALIDATION", "A saúde deste projeto está congelada.", [`Projeto ativo (situação atual: ${label})`]);
  }
  if (auth.role === "pmo") return;
  let ok = false;
  if (auth.role !== "viewer") {
    if (a.type === "scrum") {
      const po = await tx.execute<{ po: string | null } & Record<string, unknown>>(
        sql`select product_owner_id as po from agile_scope
            where project_id = ${projectId} and wbs_node_id is null and archived_at is null`,
      );
      ok = po.rows[0]?.po === auth.personId;
    } else {
      ok = a.manages;
    }
  }
  if (!ok) {
    const who = a.type === "scrum" ? "Product Owner" : a.type === "simple" ? "Responsável do projeto" : "Gerente do projeto";
    throw new RuleError(403, "NUC-01", "Só quem responde pelo projeto declara a saúde.", [`Ser ${who} ou PMO`]);
  }
}

export function declareHealth(db: Db, auth: AuthCtx, projectId: string, input: DeclareHealthInput): Promise<HealthDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertDeclarer(tx, auth, projectId);
    assertReason(input.reason, "A saúde declarada precisa de justificativa.");
    await refreshHealth(tx, projectId);
    await tx.execute(
      sql`insert into project_health (project_id, declared, declared_reason, declared_by, declared_at)
          values (${projectId}, ${input.level}, ${input.reason}, ${auth.userId}, now())
          on conflict (project_id) do update
            set declared = excluded.declared, declared_reason = excluded.declared_reason,
                declared_by = excluded.declared_by, declared_at = excluded.declared_at`,
    );
    return readHealth(tx, projectId);
  });
}

function assertReason(reason: string, message: string): void {
  if (reason.length < HEALTH_REASON_MIN) {
    throw new RuleError(422, "VALIDATION", message, [`Justificativa com ao menos ${HEALTH_REASON_MIN} caracteres`]);
  }
}

/** Retirar a declaração: mesmos papéis de quem declara, com justificativa auditada (decisão do Igor, 09/12/2026). */
export function clearDeclaredHealth(db: Db, auth: AuthCtx, projectId: string, input: WithdrawHealthInput): Promise<HealthDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertDeclarer(tx, auth, projectId);
    assertReason(input.reason, "Retirar a saúde declarada precisa de justificativa.");
    await setAuditTag(tx, null, input.reason);
    await tx.execute(
      sql`update project_health set declared = null, declared_reason = null, declared_by = null, declared_at = null
          where project_id = ${projectId}`,
    );
    await setAuditTag(tx, null, null);
    return readHealth(tx, projectId);
  });
}
