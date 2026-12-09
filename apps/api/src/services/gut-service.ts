// Matriz GUT (§7.3): prioriza issues e riscos por Gravidade × Urgência ×
// Tendência (cartão do Quadro Operacional na fatia 11). O score é coluna gerada
// no banco, nunca digitado. Mesmos papéis dos registros de governança.
import { sql } from "drizzle-orm";
import type { GutEntity, GutInput } from "@sprezza/shared";
import { withTx, type Db } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { notFound } from "../lib/errors.js";
import { governanceEditor } from "./governance-service.js";

export function setGut(db: Db, auth: AuthCtx, projectId: string, entityType: GutEntity, entityId: string, input: GutInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "a matriz GUT");
    const table = entityType === "risk" ? "risk" : "issue";
    const e = await tx.execute(
      sql`select 1 from ${sql.identifier(table)} where id = ${entityId} and project_id = ${projectId} and archived_at is null`,
    );
    if (!e.rows.length) throw notFound(entityType === "risk" ? "Risco" : "Issue");
    const r = await tx.execute<{ gravity: number; urgency: number; trend: number; score: number } & Record<string, unknown>>(
      sql`insert into gut_score (project_id, entity_type, entity_id, gravity, urgency, trend)
          values (${projectId}, ${entityType}, ${entityId}, ${input.gravity}, ${input.urgency}, ${input.trend})
          on conflict (entity_type, entity_id)
          do update set gravity = excluded.gravity, urgency = excluded.urgency, trend = excluded.trend, archived_at = null
          returning gravity, urgency, trend, score`,
    );
    return { entityType, entityId, ...r.rows[0]! };
  });
}
