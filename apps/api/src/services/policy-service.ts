// Política da organização (§2.5, modelo `org_policy`). Só endurece regras.
// Sem linha gravada, valem os padrões do modelo.
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client.js";

export interface OrgPolicy {
  criticalRiskScore: number;
  staleTaskDays: number;
  /** Null = sem limite: toda CR vai ao patrocinador (decisão do Igor, 05/12/2026). */
  crSponsorThreshold: number | null;
}

export async function loadPolicy(tx: Tx): Promise<OrgPolicy> {
  const r = await tx.execute<{ crs: number; std: number; thr: string | null } & Record<string, unknown>>(
    sql`select critical_risk_score as crs, stale_task_days as std, cr_sponsor_threshold::text as thr
        from org_policy where org_id = app_org_id()`,
  );
  const p = r.rows[0];
  return {
    criticalRiskScore: p?.crs ?? 15,
    staleTaskDays: p?.std ?? 5,
    crSponsorThreshold: p?.thr === null || p?.thr === undefined ? null : Number(p.thr),
  };
}

/** Membro ativo do projeto (qualquer papel). */
export async function isProjectMember(tx: Tx, projectId: string, personId: string): Promise<boolean> {
  const r = await tx.execute(
    sql`select 1 from project_member where project_id = ${projectId} and person_id = ${personId} and archived_at is null limit 1`,
  );
  return r.rows.length > 0;
}
