// Índice de Aderência ao Processo (§8.4) e COR-05.
//
// Decisão do Igor (09/12/2026): parte de 100 nos últimos 30 dias e desconta o
// peso de cada ocorrência, mínimo 0, uma linha por projeto e dia (varredura).
// Ocorrências (plano aprovado da 9a):
//   - correção de registro do projeto ou de um registro dele (COR-05);
//   - alerta do projeto que ficou mais de 5 dias sem reconhecer nem resolver;
//   - tarefa parada (alerta TRD-17 aberto na janela);
//   - timebox estourado (alerta SCR-20 aberto na janela);
//   - tentativa bloqueada repetida: da 3ª em diante na mesma regra, mesmo usuário e projeto.
// Pesos padrão em @sprezza/shared; o PMO ajusta em org_policy.adherence_weights.
import { sql } from "drizzle-orm";
import {
  ADHERENCE_DEFAULT_WEIGHTS,
  ADHERENCE_IGNORED_ALERT_DAYS,
  ADHERENCE_REPEATED_BLOCK_FROM,
  ADHERENCE_WINDOW_DAYS,
  type AdherenceWeights,
  type AdherenceWeightsInput,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { adherenceScore, type AdherenceBreakdown } from "../lib/health.js";
import { addDays } from "../lib/workdays.js";
import { assertVisible, projectAccess } from "./project-service.js";

export interface AdherenceDto {
  score: number;
  scoreDate: string;
  breakdown: AdherenceBreakdown;
  computedAt: string;
}

export async function loadAdherenceWeights(tx: Tx): Promise<AdherenceWeights> {
  const r = await tx.execute<{ w: Partial<AdherenceWeights> | null } & Record<string, unknown>>(
    sql`select adherence_weights as w from org_policy where org_id = app_org_id()`,
  );
  return { ...ADHERENCE_DEFAULT_WEIGHTS, ...(r.rows[0]?.w ?? {}) };
}

export function getAdherenceWeights(db: Db, auth: AuthCtx): Promise<AdherenceWeights> {
  return withTx(db, dbCtx(auth), (tx) => loadAdherenceWeights(tx));
}

/** Só o PMO define a política (§2.6). Pesos não informados ficam como estão. */
export function setAdherenceWeights(db: Db, auth: AuthCtx, input: AdherenceWeightsInput): Promise<AdherenceWeights> {
  assertCan(auth, "managePolicy");
  return withTx(db, dbCtx(auth), async (tx) => {
    const next = { ...(await loadAdherenceWeights(tx)), ...input };
    await tx.execute(
      sql`insert into org_policy (org_id, adherence_weights) values (app_org_id(), ${JSON.stringify(next)}::jsonb)
          on conflict (org_id) do update set adherence_weights = excluded.adherence_weights`,
    );
    return next;
  });
}

/** Conta as ocorrências da janela que termina em `today` (inclusive), no fuso da organização. */
export async function computeAdherence(tx: Tx, projectId: string, today: string) {
  const from = addDays(today, -(ADHERENCE_WINDOW_DAYS - 1));
  const local = (col: string) => sql.raw(`(${col} at time zone o.timezone)::date`);
  const r = await tx.execute<{
    corrections: number; ignoredAlerts: number; staleTasks: number; timeboxOverruns: number; repeatedBlocks: number;
  } & Record<string, unknown>>(
    sql`select
          (select count(*)::int from audit_log l
            where l.action = 'correction'
              and l.occurred_at >= (${from}::date - 1)::timestamp at time zone 'UTC'
              and ${local("l.occurred_at")} between ${from}::date and ${today}::date
              and case when l.entity_type = 'project' then l.entity_id
                       else nullif(coalesce(l.after, l.before)->>'project_id', '')::uuid end = ${projectId}) as corrections,
          (select count(*)::int from alert a
            where a.project_id = ${projectId} and a.archived_at is null
              and ${local("a.opened_at")} + ${ADHERENCE_IGNORED_ALERT_DAYS + 1}::int between ${from}::date and ${today}::date
              and (a.acknowledged_at is null or ${local("a.acknowledged_at")} > ${local("a.opened_at")} + ${ADHERENCE_IGNORED_ALERT_DAYS}::int)
              and (a.resolved_at is null or ${local("a.resolved_at")} > ${local("a.opened_at")} + ${ADHERENCE_IGNORED_ALERT_DAYS}::int)) as "ignoredAlerts",
          (select count(*)::int from alert a
            where a.project_id = ${projectId} and a.archived_at is null and a.rule_code = 'TRD-17'
              and ${local("a.opened_at")} between ${from}::date and ${today}::date) as "staleTasks",
          (select count(*)::int from alert a
            where a.project_id = ${projectId} and a.archived_at is null and a.rule_code = 'SCR-20'
              and ${local("a.opened_at")} between ${from}::date and ${today}::date) as "timeboxOverruns",
          (select coalesce(sum(greatest(n - ${ADHERENCE_REPEATED_BLOCK_FROM - 1}, 0)), 0)::int from (
             select count(*) as n from blocked_attempt b
             where b.project_id = ${projectId} and ${local("b.occurred_at")} between ${from}::date and ${today}::date
             group by b.user_id, b.rule_code) g) as "repeatedBlocks"
        from organization o where o.id = app_org_id()`,
  );
  return adherenceScore(r.rows[0]!, await loadAdherenceWeights(tx));
}

/**
 * Grava o índice do dia de cada projeto ativo (na varredura). O dia corrente é
 * recalculado; um dia já sucedido por outro não muda (trigger da 0023).
 */
export async function sweepAdherence(tx: Tx, today: string): Promise<void> {
  const projects = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`select id from project where archived_at is null and status = 'active'`,
  );
  for (const p of projects.rows) {
    const { score, breakdown } = await computeAdherence(tx, p.id, today);
    await tx.execute(
      sql`insert into adherence_score (project_id, score_date, score, breakdown, computed_at)
          values (${p.id}, ${today}::date, ${score}, ${JSON.stringify(breakdown)}::jsonb, now())
          on conflict (project_id, score_date) do update
            set score = excluded.score, breakdown = excluded.breakdown, computed_at = excluded.computed_at
            where not exists (select 1 from adherence_score b
                              where b.project_id = excluded.project_id and b.score_date > excluded.score_date)`,
    );
  }
}

/** Último índice gravado do projeto (cabeçalho do projeto); null antes da primeira varredura. */
export function getAdherence(db: Db, auth: AuthCtx, projectId: string): Promise<AdherenceDto | null> {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertVisible(await projectAccess(tx, auth, projectId));
    const r = await tx.execute<{ score: string; scoreDate: string; breakdown: AdherenceBreakdown; computedAt: string } & Record<string, unknown>>(
      sql`select score::text as score, score_date::text as "scoreDate", breakdown, to_json(computed_at) #>> '{}' as "computedAt"
          from adherence_score where project_id = ${projectId} order by score_date desc limit 1`,
    );
    const x = r.rows[0];
    return x ? { ...x, score: Number(x.score) } : null;
  });
}

/**
 * §8.4: guarda a recusa de regra de método num projeto. Chamado pelo
 * tratador de erro da API, fora da transação que foi desfeita.
 */
export async function recordBlockedAttempt(db: Db, auth: AuthCtx, projectId: string, ruleCode: string): Promise<void> {
  await withTx(db, dbCtx(auth), (tx) =>
    tx.execute(
      sql`insert into blocked_attempt (project_id, user_id, rule_code)
          select p.id, ${auth.userId}, ${ruleCode} from project p where p.id = ${projectId}`,
    ),
  );
}
