// Fatia 10 (§9.2): status report semanal do projeto para o patrocinador,
// "gerado a partir dos indicadores, sem texto inventado". Decisão do Igor
// (10/12/2026): segunda-feira a partir das 8h no fuso da organização, projetos
// ativos com Patrocinador, no sistema e por e-mail; um por semana ISO.
// O conteúdo é só o que o servidor já calculou: saúde por dimensão (e a
// declarada), índices do último snapshot de EVM, término previsto, marcos,
// riscos e issues abertos. Valores em reais ficam de fora (custo de horas só o
// PMO vê — decisão de 03/12/2026).
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client.js";
import { isoWeekKey } from "../lib/notify-time.js";
import { notify } from "./notification-service.js";

export interface StatusReport {
  week: string;
  health: { overall: string; schedule: string; cost: string; sprint: string; risks: string; issues: string };
  /** Só o nível declarado: a justificativa é texto livre e fica na tela do projeto. */
  declared: { level: string } | null;
  progress: { weekStart: string | null; spi: number | null; cpi: number | null; percentEarned: number | null; forecastFinish: string | null; plannedFinish: string | null };
  milestones: { code: string; name: string; plannedFinish: string | null; forecastFinish: string | null; status: string }[];
  risks: { open: number; critical: number };
  issues: { open: number; critical: number; criticalOverdue: number };
}

export async function buildStatusReport(tx: Tx, projectId: string, today: string): Promise<StatusReport> {
  const h = await tx.execute<Record<string, unknown>>(
    sql`select overall, schedule, cost, sprint, risks, issues, declared
        from project_health where project_id = ${projectId}`,
  );
  const hr = h.rows[0] ?? {};
  const lvl = (k: string) => (hr[k] as string | undefined) ?? "n_a";
  const evm = await tx.execute<Record<string, unknown>>(
    sql`select week_start::text as "weekStart", spi::float8 as spi, cpi::float8 as cpi,
               case when bac > 0 then (ev / bac * 100)::float8 end as "percentEarned", forecast_finish::text as "forecastFinish"
        from evm_snapshot where project_id = ${projectId} order by week_start desc limit 1`,
  );
  const plan = await tx.execute<{ plannedFinish: string | null } & Record<string, unknown>>(
    sql`select max(planned_finish)::text as "plannedFinish" from task where project_id = ${projectId} and archived_at is null`,
  );
  const ms = await tx.execute<StatusReport["milestones"][number] & Record<string, unknown>>(
    sql`select t.code, t.name, t.planned_finish::text as "plannedFinish", c.forecast_finish::text as "forecastFinish", t.status::text as status
        from task t left join cpm_result c on c.task_id = t.id
        where t.project_id = ${projectId} and t.archived_at is null and t.kind = 'milestone'
        order by t.planned_finish nulls last, t.code`,
  );
  const risks = await tx.execute<{ open: number; critical: number } & Record<string, unknown>>(
    sql`select count(*)::int as open,
               count(*) filter (where r.probability * r.impact >= coalesce(pol.critical_risk_score, 15))::int as critical
        from risk r left join org_policy pol on pol.org_id = app_org_id()
        where r.project_id = ${projectId} and r.archived_at is null and r.status in ('identified', 'analyzing', 'planned', 'monitoring')`,
  );
  const issues = await tx.execute<{ open: number; critical: number; criticalOverdue: number } & Record<string, unknown>>(
    sql`select count(*)::int as open, count(*) filter (where priority = 'critical')::int as critical,
               count(*) filter (where priority = 'critical' and due_date < ${today}::date)::int as "criticalOverdue"
        from issue where project_id = ${projectId} and archived_at is null and status in ('open', 'in_progress')`,
  );
  const e = evm.rows[0] ?? {};
  return {
    week: isoWeekKey(today),
    health: { overall: lvl("overall"), schedule: lvl("schedule"), cost: lvl("cost"), sprint: lvl("sprint"), risks: lvl("risks"), issues: lvl("issues") },
    declared: hr.declared ? { level: hr.declared as string } : null,
    progress: {
      weekStart: (e.weekStart as string | undefined) ?? null,
      spi: (e.spi as number | undefined) ?? null,
      cpi: (e.cpi as number | undefined) ?? null,
      percentEarned: (e.percentEarned as number | undefined) ?? null,
      forecastFinish: (e.forecastFinish as string | undefined) ?? null,
      plannedFinish: plan.rows[0]?.plannedFinish ?? null,
    },
    milestones: ms.rows,
    risks: risks.rows[0]!,
    issues: issues.rows[0]!,
  };
}

/** Segunda a partir das 8h: um relatório por projeto e semana ao patrocinador. */
export async function sendStatusReports(tx: Tx, today: string): Promise<void> {
  const projects = await tx.execute<{ id: string; code: string; name: string; sponsor: string } & Record<string, unknown>>(
    sql`select id, code, name, sponsor_person_id as sponsor from project
        where archived_at is null and status = 'active' and sponsor_person_id is not null`,
  );
  const week = isoWeekKey(today);
  for (const p of projects.rows) {
    const report = await buildStatusReport(tx, p.id, today);
    await notify(tx, {
      kind: "status_report",
      title: `Status report ${week}: ${p.code} ${p.name}`,
      projectId: p.id,
      entityType: "project",
      entityId: p.id,
      payload: report as unknown as Record<string, unknown>,
      dedupeKey: `status_report:${p.id}:${week}`,
      personIds: [p.sponsor],
      excludeActor: false,
    });
  }
}
