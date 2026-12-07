// Riscos (§7.1), versão mínima da fatia 5a, e revisão de riscos (TRD-03).
//   TRD-12 Risco com score ≥ limite da política precisa de dono e plano de resposta.
//
// Decisão do Igor (05/12/2026): "Revisar riscos" é ação do Gerente (ou do PMO),
// auditada; qualquer mudança em risco depois dela exige nova revisão.
//
// Escolhas de implementação (para revisão): Gerente, PMO e membros do projeto
// (exceto Leitor) criam e editam riscos; risco fechado não conta para a TRD-12.
// Risco ocorrido → issue (FER-01) fica para a fatia 8.
import { sql } from "drizzle-orm";
import type { RiskInput, RiskUpdate } from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { isProjectMember, loadPolicy } from "./policy-service.js";
import { assertPerson } from "./task-service.js";
import { assertNotClosed, tradEditable, tradReadable } from "./traditional-service.js";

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
}

async function selectRisks(tx: Tx, projectId: string, id?: string): Promise<RiskDto[]> {
  const policy = await loadPolicy(tx);
  const r = await tx.execute<Omit<RiskDto, "critical"> & Record<string, unknown>>(
    sql`select r.id, r.code, r.title, r.description, r.category, r.probability, r.impact, r.score,
          r.strategy::text as strategy, r.response_plan as "responsePlan", r.trigger,
          r.owner_person_id as "ownerPersonId", pe.name as "ownerName", r.due_date::text as "dueDate", r.status::text as status,
          r.transferred_to as "transferredTo"
        from risk r left join person pe on pe.id = r.owner_person_id
        where r.project_id = ${projectId} and r.archived_at is null ${id ? sql`and r.id = ${id}` : sql``}
        order by r.score desc, r.code`,
  );
  return r.rows.map((x) => ({ ...x, critical: x.score >= policy.criticalRiskScore }));
}

/** Gerente, PMO e membros (Leitor nunca). */
async function riskEditor(tx: Tx, auth: AuthCtx, projectId: string) {
  const a = await tradReadable(tx, auth, projectId, true);
  if (auth.role !== "viewer" && (auth.role === "pmo" || a.isManager || (await isProjectMember(tx, projectId, auth.personId)))) {
    assertNotClosed(a);
    return a;
  }
  throw new RuleError(403, "NUC-01", "Só o PMO, o Gerente e os membros do projeto registram riscos.", ["Ser membro do projeto"]);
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

export function listRisks(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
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
      risks: await selectRisks(tx, projectId),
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
    const n = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int + 1 as n from risk where project_id = ${projectId}`,
    );
    const code = `R-${String(n.rows[0]!.n).padStart(3, "0")}`;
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
    return (await selectRisks(tx, projectId, r.rows[0]!.id))[0]!;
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
    return (await selectRisks(tx, projectId, id))[0]!;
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
