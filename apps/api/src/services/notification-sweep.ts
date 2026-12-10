// Fatia 10 (§9.2): avisos que dependem do dia, gerados na varredura de cada
// organização (sem usuário no contexto). Cada aviso tem chave própria, então
// rodar a varredura várias vezes não repete nada.
//   - prazo em X dias (X do projeto, padrão 2): uma vez por tarefa e data;
//   - tarefa vencida (Tradicional/Híbrido; no Simples vem do alerta SIM-03);
//   - fim da sprint em até 2 dias com o Sprint Goal em risco: uma vez por sprint;
//   - Review aguardando registro na data de término: uma vez por sprint;
//   - issue crítica vencida: uma vez por issue e prazo;
//   - aprovações pendentes (lembrete diário) e status report da segunda.
import { sql } from "drizzle-orm";
import { SPRINT_GOAL_RISK_DAYS } from "@sprezza/shared";
import type { Tx } from "../db/client.js";
import { dueSoonUntil, statusReportDue } from "../lib/notify-time.js";
import { evaluateApprovals } from "./approval-signals.js";
import { dueSoonDays } from "./automation-service.js";
import { sprintLevels } from "./health-service.js";
import { notify, projectManagers } from "./notification-service.js";
import { sendStatusReports } from "./status-report-service.js";

export async function sweepNotifications(tx: Tx, today: string, now: string | null): Promise<void> {
  const projects = await tx.execute<{ id: string; type: string } & Record<string, unknown>>(
    sql`select id, type::text as type from project where archived_at is null and status = 'active'`,
  );
  for (const p of projects.rows) {
    await dueSoonAndOverdue(tx, p.id, p.type, today);
    if (p.type === "scrum" || p.type === "hybrid") await sprintNotices(tx, p.id, today);
    await criticalIssuesOverdue(tx, p.id, today);
    await evaluateApprovals(tx, p.id, today);
  }
  if (!now) return;
  const local = await tx.execute<{ d: string; h: number } & Record<string, unknown>>(
    sql`select (${now}::timestamptz at time zone o.timezone)::date::text as d,
               extract(hour from (${now}::timestamptz at time zone o.timezone))::int as h
        from organization o where o.id = app_org_id()`,
  );
  const l = local.rows[0];
  if (l && statusReportDue(l.d, l.h)) await sendStatusReports(tx, l.d);
}

async function dueSoonAndOverdue(tx: Tx, projectId: string, type: string, today: string) {
  const until = dueSoonUntil(today, await dueSoonDays(tx, projectId));
  const tasks = await tx.execute<{ id: string; code: string; name: string; finish: string; responsible: string } & Record<string, unknown>>(
    sql`select id, code, name, planned_finish::text as finish, responsible_person_id as responsible
        from task where project_id = ${projectId} and archived_at is null and responsible_person_id is not null
          and status not in ('completed', 'cancelled') and planned_finish is not null
          and planned_finish <= ${until}::date
          ${type === "simple" ? sql`and planned_finish >= ${today}::date` : sql``}`,
  );
  for (const t of tasks.rows) {
    const overdue = t.finish < today;
    await notify(tx, {
      kind: overdue ? "overdue" : "due_soon",
      title: overdue ? `Tarefa ${t.code} ${t.name} venceu em ${br(t.finish)}` : `Tarefa ${t.code} ${t.name} vence em ${br(t.finish)}`,
      projectId,
      entityType: "task",
      entityId: t.id,
      payload: { plannedFinish: t.finish },
      dedupeKey: `${overdue ? "overdue" : "due_soon"}:${t.id}:${t.finish}`,
      personIds: [t.responsible],
      excludeActor: false,
    });
  }
}

const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Pessoas do Scrum Team de um escopo ágil: PO, SM e Developers. */
async function scopeTeam(tx: Tx, scopeId: string): Promise<{ po: string | null; sm: string | null; devs: string[] }> {
  const r = await tx.execute<{ po: string | null; sm: string | null; project: string; package: string | null } & Record<string, unknown>>(
    sql`select product_owner_id as po, scrum_master_id as sm, project_id as project, wbs_node_id as package
        from agile_scope where id = ${scopeId}`,
  );
  const s = r.rows[0]!;
  const devs = await tx.execute<{ p: string } & Record<string, unknown>>(
    s.package
      ? sql`select person_id as p from agile_scope_member where agile_scope_id = ${scopeId} and archived_at is null`
      : sql`select person_id as p from project_member where project_id = ${s.project} and role = 'developer' and archived_at is null`,
  );
  return { po: s.po, sm: s.sm, devs: devs.rows.map((d) => d.p) };
}

async function sprintNotices(tx: Tx, projectId: string, today: string) {
  for (const sp of await sprintLevels(tx, projectId, today)) {
    const left = Math.round((Date.parse(`${sp.endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    if (left > 0 && left <= SPRINT_GOAL_RISK_DAYS && sp.level !== "green" && sp.level !== "n_a") {
      const team = await scopeTeam(tx, sp.scopeId);
      await notify(tx, {
        kind: "sprint_goal_risk",
        title: `A sprint termina em ${left} ${left === 1 ? "dia" : "dias"} com o Sprint Goal em risco`,
        projectId,
        entityType: "sprint",
        entityId: sp.id,
        payload: { endDate: sp.endDate, level: sp.level },
        dedupeKey: `sprint_goal_risk:${sp.id}`,
        personIds: [team.po, team.sm, ...team.devs],
        excludeActor: false,
      });
    }
  }
  // Review aguardando registro: a partir do dia do término, sprint em andamento ou em Review sem registro.
  const waiting = await tx.execute<{ id: string; scopeId: string; endDate: string } & Record<string, unknown>>(
    sql`select s.id, s.agile_scope_id as "scopeId", s.end_date::text as "endDate"
        from sprint s join agile_scope a on a.id = s.agile_scope_id
        where a.project_id = ${projectId} and s.archived_at is null and s.state in ('active', 'review')
          and s.end_date <= ${today}::date
          and not exists (select 1 from sprint_event e where e.sprint_id = s.id and e.kind = 'review' and e.archived_at is null)`,
  );
  for (const sp of waiting.rows) {
    const team = await scopeTeam(tx, sp.scopeId);
    await notify(tx, {
      kind: "review_pending",
      title: `A sprint terminou em ${br(sp.endDate)} e a Review ainda não foi registrada`,
      projectId,
      entityType: "sprint",
      entityId: sp.id,
      payload: { endDate: sp.endDate },
      dedupeKey: `review_pending:${sp.id}`,
      personIds: [team.sm, team.po],
      excludeActor: false,
    });
  }
}

async function criticalIssuesOverdue(tx: Tx, projectId: string, today: string) {
  const r = await tx.execute<{ id: string; code: string; title: string; due: string; owner: string | null } & Record<string, unknown>>(
    sql`select id, code, title, due_date::text as due, owner_person_id as owner from issue
        where project_id = ${projectId} and archived_at is null and priority = 'critical'
          and status in ('open', 'in_progress') and due_date < ${today}::date`,
  );
  if (!r.rows.length) return;
  const managers = await projectManagers(tx, projectId);
  for (const i of r.rows) {
    await notify(tx, {
      kind: "issue_critical_overdue",
      title: `Issue crítica ${i.code} ${i.title} venceu em ${br(i.due)}`,
      projectId,
      entityType: "issue",
      entityId: i.id,
      payload: { dueDate: i.due },
      dedupeKey: `issue_critical_overdue:${i.id}:${i.due}`,
      personIds: [i.owner, ...managers],
      excludeActor: false,
    });
  }
}
