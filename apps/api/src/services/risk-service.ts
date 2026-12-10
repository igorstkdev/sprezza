// Riscos (§7.1), versão mínima da fatia 5a, e revisão de riscos (TRD-03).
//   TRD-12 Risco com score ≥ limite da política precisa de dono e plano de resposta.
//
// Decisão do Igor (05/12/2026): "Revisar riscos" é ação do Gerente (ou do PMO),
// auditada; qualquer mudança em risco depois dela exige nova revisão.
//
// Fatia 8a (decisões do Igor, 08/12/2026): riscos em todos os tipos de projeto;
// PMO, Gerente/Responsável e membros (exceto Leitor) criam e editam; a TRD-12
// vale em todos os tipos; risco fechado ou transferido não conta para ela.
//   FER-01 Marcar risco como ocorrido cria uma issue vinculada. Os dados da issue
//          (título, prioridade, responsável, prazo) vêm com a marcação; a TRD-13
//          vale para ela. Cada passagem para "ocorrido" gera uma issue.
import { sql } from "drizzle-orm";
import type { OccurrenceIssueInput, RiskInput, RiskUpdate } from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { governanceEditor, governanceReadable, gutColumns, nextProjectCode, type GutDto } from "./governance-service.js";
import { insertIssue } from "./issue-service.js";
import { loadPolicy } from "./policy-service.js";
import { assertPerson } from "./task-service.js";
import { assertNotClosed, tradEditable } from "./traditional-service.js";
import { emitAutomationEvent } from "./automation-events.js";
import { notify, projectManagers } from "./notification-service.js";

/** §9.2 "risco que virou crítico": avisa o dono e o Gerente/Responsável; gatilho do motor. */
async function afterRiskWrite(tx: Tx, projectId: string, after: RiskDto, wasCritical: boolean) {
  const open = after.status !== "closed" && after.status !== "transferred";
  if (!after.critical || wasCritical || !open) return;
  await notify(tx, {
    kind: "risk_critical",
    title: `Risco ${after.code} ${after.title} virou crítico (score ${after.score})`,
    projectId,
    entityType: "risk",
    entityId: after.id,
    payload: { score: after.score },
    personIds: [after.ownerPersonId, ...(await projectManagers(tx, projectId))],
  });
  await emitAutomationEvent(tx, { projectId, kind: "risk_became_critical", entityType: "risk", entityId: after.id, name: after.title });
}

export interface RiskDto {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string | null;
  probability: number;
  impact: number;
  score: number;
  strategy: string | null;
  responsePlan: string | null;
  trigger: string | null;
  ownerPersonId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  status: string;
  /** Fatia 5b: destino do risco transferido. */
  transferredTo: string | null;
  /** Score ≥ limite da política. */
  critical: boolean;
  gut: GutDto | null;
  /** FER-01: issues geradas (ou vinculadas) a este risco. */
  linkedIssues: { id: string; code: string; status: string }[];
}

async function selectRisks(tx: Tx, projectId: string, id?: string, order: "default" | "gut" = "default"): Promise<RiskDto[]> {
  const policy = await loadPolicy(tx);
  const r = await tx.execute<Omit<RiskDto, "critical"> & Record<string, unknown>>(
    sql`select r.id, r.code, r.title, r.description, r.category, r.probability, r.impact, r.score,
          r.strategy::text as strategy, r.response_plan as "responsePlan", r.trigger,
          r.owner_person_id as "ownerPersonId", pe.name as "ownerName", r.due_date::text as "dueDate", r.status::text as status,
          r.transferred_to as "transferredTo", ${gutColumns},
          coalesce((select json_agg(json_build_object('id', i.id, 'code', i.code, 'status', i.status) order by i.code)
                    from issue i where i.risk_id = r.id and i.archived_at is null), '[]'::json) as "linkedIssues"
        from risk r left join person pe on pe.id = r.owner_person_id
        left join gut_score g on g.entity_type = 'risk' and g.entity_id = r.id and g.archived_at is null
        where r.project_id = ${projectId} and r.archived_at is null ${id ? sql`and r.id = ${id}` : sql``}
        order by ${order === "gut" ? sql`g.score desc nulls last,` : sql``} r.score desc, r.code`,
  );
  return r.rows.map((x) => ({ ...x, critical: x.score >= policy.criticalRiskScore }));
}

const riskEditor = (tx: Tx, auth: AuthCtx, projectId: string) => governanceEditor(tx, auth, projectId, "riscos");

/**
 * FER-01: o risco passou a ocorrido → issue vinculada, na mesma transação
 * (a TRD-13 da issue recusa a marcação inteira).
 */
async function raiseOccurrenceIssue(
  tx: Tx, projectId: string, riskId: string, category: string | null, data: OccurrenceIssueInput | undefined,
) {
  if (!data) {
    throw new RuleError(422, "FER-01", "Marcar o risco como ocorrido cria uma issue: informe os dados dela.", [
      "Dados da issue gerada (título e prioridade)",
    ]);
  }
  await insertIssue(tx, projectId, {
    kind: "issue", title: data.title, description: data.description ?? null, priority: data.priority,
    ownerPersonId: data.ownerPersonId ?? null, dueDate: data.dueDate ?? null, category, riskId,
  });
}

/** TRD-12 sobre o estado final do risco. */
async function assertCriticalHasOwnerAndPlan(
  tx: Tx,
  r: { probability: number; impact: number; status: string; ownerPersonId: string | null; responsePlan: string | null },
) {
  const policy = await loadPolicy(tx);
  if (r.status === "closed" || r.status === "transferred" || r.probability * r.impact < policy.criticalRiskScore) return;
  const missing: string[] = [];
  if (!r.ownerPersonId) missing.push("Dono do risco");
  if (!r.responsePlan?.trim()) missing.push("Plano de resposta");
  if (missing.length) {
    throw new RuleError(
      422,
      "TRD-12",
      `Risco com score ${r.probability * r.impact} (limite da política: ${policy.criticalRiskScore}) precisa de dono e plano de resposta.`,
      missing,
    );
  }
}

export function listRisks(db: Db, auth: AuthCtx, projectId: string, order: "default" | "gut" = "default") {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    const review = await tx.execute<{ at: string | null; by: string | null } & Record<string, unknown>>(
      sql`select to_json(rv.reviewed_at) #>> '{}' as at, pe.name as by
          from risk_review rv left join app_user u on u.id = rv.reviewed_by left join person pe on pe.id = u.person_id
          where rv.project_id = ${projectId} and rv.archived_at is null order by rv.reviewed_at desc limit 1`,
    );
    const stale = await tx.execute<{ stale: boolean } & Record<string, unknown>>(
      sql`select not coalesce((select max(reviewed_at) from risk_review where project_id = ${projectId})
                  >= coalesce((select max(updated_at) from risk where project_id = ${projectId}), '-infinity'::timestamptz), false) as stale`,
    );
    return {
      risks: await selectRisks(tx, projectId, undefined, order),
      lastReview: review.rows[0] ? { reviewedAt: review.rows[0].at, reviewedByName: review.rows[0].by } : null,
      reviewNeeded: stale.rows[0]!.stale,
    };
  });
}

/** Fatia 5b (decisão do Igor, 07/12/2026): risco transferido diz para onde foi. */
function assertTransferTarget(status: string, transferredTo: string | null | undefined) {
  if (status === "transferred" && !transferredTo?.trim()) {
    throw new RuleError(422, "VALIDATION", "Risco transferido precisa dizer para onde foi.", ["Para onde foi transferido"]);
  }
}

export function createRisk(db: Db, auth: AuthCtx, projectId: string, input: RiskInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await riskEditor(tx, auth, projectId);
    await assertPerson(tx, input.ownerPersonId);
    assertTransferTarget(input.status ?? "identified", input.transferredTo);
    await assertCriticalHasOwnerAndPlan(tx, {
      probability: input.probability, impact: input.impact, status: input.status ?? "identified",
      ownerPersonId: input.ownerPersonId ?? null, responsePlan: input.responsePlan ?? null,
    });
    const code = await nextProjectCode(tx, "risk", projectId, "R");
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into risk (project_id, code, title, description, category, probability, impact, strategy, response_plan,
                            trigger, owner_person_id, due_date, cost_impact, schedule_impact_days, residual_probability,
                            residual_impact, status, transferred_to)
          values (${projectId}, ${code}, ${input.title}, ${input.description ?? null}, ${input.category ?? null},
                  ${input.probability}, ${input.impact}, ${input.strategy ?? null}, ${input.responsePlan ?? null},
                  ${input.trigger ?? null}, ${input.ownerPersonId ?? null}, ${input.dueDate ?? null},
                  ${input.costImpact ?? null}, ${input.scheduleImpactDays ?? null}, ${input.residualProbability ?? null},
                  ${input.residualImpact ?? null}, ${input.status ?? "identified"}, ${input.transferredTo?.trim() || null})
          returning id`,
    );
    const id = r.rows[0]!.id;
    if ((input.status ?? "identified") === "occurred") {
      await raiseOccurrenceIssue(tx, projectId, id, input.category ?? null, input.occurrenceIssue);
    }
    const created = (await selectRisks(tx, projectId, id))[0]!;
    await afterRiskWrite(tx, projectId, created, false);
    return created;
  });
}

export function updateRisk(db: Db, auth: AuthCtx, projectId: string, id: string, input: RiskUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await riskEditor(tx, auth, projectId);
    const cur = (await selectRisks(tx, projectId, id))[0];
    if (!cur) throw notFound("Risco");
    if (input.ownerPersonId !== undefined) await assertPerson(tx, input.ownerPersonId);
    const next = {
      probability: input.probability ?? cur.probability,
      impact: input.impact ?? cur.impact,
      status: input.status ?? cur.status,
      ownerPersonId: input.ownerPersonId !== undefined ? input.ownerPersonId ?? null : cur.ownerPersonId,
      responsePlan: input.responsePlan !== undefined ? input.responsePlan ?? null : cur.responsePlan,
    };
    assertTransferTarget(next.status, input.transferredTo !== undefined ? input.transferredTo : cur.transferredTo);
    await assertCriticalHasOwnerAndPlan(tx, next);
    const cols: [keyof RiskUpdate, string][] = [
      ["title", "title"], ["description", "description"], ["category", "category"], ["probability", "probability"],
      ["impact", "impact"], ["strategy", "strategy"], ["responsePlan", "response_plan"], ["trigger", "trigger"],
      ["ownerPersonId", "owner_person_id"], ["dueDate", "due_date"], ["costImpact", "cost_impact"],
      ["scheduleImpactDays", "schedule_impact_days"], ["residualProbability", "residual_probability"],
      ["residualImpact", "residual_impact"], ["status", "status"], ["transferredTo", "transferred_to"],
    ];
    const set = cols
      .filter(([k]) => input[k] !== undefined)
      .map(([k, c]) => sql`${sql.identifier(c)} = ${input[k] ?? null}`);
    if (set.length) await tx.execute(sql`update risk set ${sql.join(set, sql`, `)} where id = ${id}`);
    if (next.status === "occurred" && cur.status !== "occurred") {
      const category = input.category !== undefined ? input.category ?? null : cur.category;
      await raiseOccurrenceIssue(tx, projectId, id, category, input.occurrenceIssue);
    }
    const updated = (await selectRisks(tx, projectId, id))[0]!;
    await afterRiskWrite(tx, projectId, updated, cur.critical && cur.status !== "closed" && cur.status !== "transferred");
    return updated;
  });
}

/** TRD-03: o Gerente (ou o PMO) registra a revisão dos riscos. Auditada. */
export function reviewRisks(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertNotClosed(await tradEditable(tx, auth, projectId, "revisa os riscos", true));
    await setAuditTag(tx, "method_action", null);
    const r = await tx.execute<{ at: string } & Record<string, unknown>>(
      // clock_timestamp (depois do lock do projeto): posterior a qualquer edição de risco já confirmada.
      sql`insert into risk_review (project_id, reviewed_by, reviewed_at) values (${projectId}, ${auth.userId}, clock_timestamp())
          returning to_json(reviewed_at) #>> '{}' as at`,
    );
    await setAuditTag(tx, null, null);
    return { projectId, reviewedAt: r.rows[0]!.at };
  });
}
