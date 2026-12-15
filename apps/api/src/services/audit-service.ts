// Consulta da auditoria (matriz §2.6: Admin e PMO veem tudo; Gestor só do seu projeto).
import { sql } from "drizzle-orm";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertVisible, projectAccess } from "./project-service.js";
import { isAdmin, isGroupPmo, isPmo, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { can } from "@sprezza/shared";
import type { AuditRow } from "../db/schema.js";

export interface AuditEntry {
  id: string;
  entityType: string;
  entityId: string | null;
  action: AuditRow["action"];
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  actorUserId: string | null;
  actorName: string | null;
  /** AUT-03: escrita feita por automação (o ator é quem a configurou). */
  automationId: string | null;
  automationName: string | null;
  occurredAt: string;
}

/**
 * Decisão do Igor (03/12/2026): valor/hora e custo só o PMO vê — inclusive na
 * auditoria. Para os demais perfis, esses campos saem do antes/depois.
 */
const COST_FIELDS = ["hourly_rate", "hourly_rate_applied", "cost"];
function redact(v: Record<string, unknown> | null, showCosts: boolean) {
  if (!v || showCosts) return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !COST_FIELDS.includes(k)));
}

function toEntry(r: AuditRow & { actor_name: string | null; automation_name: string | null }, showCosts: boolean): AuditEntry {
  return {
    id: String(r.id),
    entityType: r.entity_type,
    entityId: r.entity_id,
    action: r.action,
    before: redact(r.before, showCosts),
    after: redact(r.after, showCosts),
    reason: r.reason,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name,
    automationId: r.actor_automation_id,
    automationName: r.automation_name,
    occurredAt: new Date(r.occurred_at).toISOString(),
  };
}

const SELECT = sql`select a.*, p.name as actor_name, au.name as automation_name
  from audit_log a
  left join app_user u on u.id = a.actor_user_id
  left join person p on p.id = u.person_id
  left join automation au on au.id = a.actor_automation_id`;

export async function listAudit(
  tx: Tx,
  f: { entityType?: string | undefined; entityId?: string | undefined; projectId?: string | undefined },
  limit = 200,
  showCosts = false,
): Promise<AuditEntry[]> {
  const where = [sql`true`];
  if (f.entityType) where.push(sql`a.entity_type = ${f.entityType}`);
  if (f.entityId) where.push(sql`a.entity_id = ${f.entityId}`);
  if (f.projectId) {
    where.push(
      sql`((a.entity_type = 'project' and a.entity_id = ${f.projectId})
        or coalesce(a.after, a.before)->>'project_id' = ${f.projectId})`,
    );
  }
  const r = await tx.execute<AuditRow & { actor_name: string | null; automation_name: string | null } & Record<string, unknown>>(
    sql`${SELECT} where ${sql.join(where, sql` and `)} order by a.occurred_at desc, a.id desc limit ${limit}`,
  );
  return r.rows.map((row) => toEntry(row, showCosts));
}

export async function queryAudit(
  db: Db,
  auth: AuthCtx,
  f: { entityType?: string | undefined; entityId?: string | undefined; projectId?: string | undefined },
): Promise<AuditEntry[]> {
  if (isAdmin(auth) || isGroupPmo(auth)) {
    return withTx(db, dbCtx(auth), (tx) => listAudit(tx, f, 200, can(auth.role, "viewCosts")));
  }
  if (isPmo(auth)) {
    // GRP-01: o PMO de empresa vê a auditoria dos projetos da empresa dele.
    if (!f.projectId) {
      throw new RuleError(403, "GRP-01", "O PMO de empresa vê a auditoria dos projetos da empresa dele.", ["Informar o projeto"]);
    }
    return withTx(db, dbCtx(auth), async (tx) => {
      assertVisible(await projectAccess(tx, auth, f.projectId!));
      return listAudit(tx, { projectId: f.projectId }, 200, can(auth.role, "viewCosts"));
    });
  }
  if (auth.role === "manager") {
    if (!f.projectId) {
      throw new RuleError(403, "AUTH", "O Gestor vê a auditoria dos seus projetos.", ["Informar o projeto"]);
    }
    return withTx(db, dbCtx(auth), async (tx) => {
      const own = await tx.execute(
        sql`select 1 from project_member
            where project_id = ${f.projectId} and person_id = ${auth.personId}
              and role in ('project_manager', 'responsible') and archived_at is null`,
      );
      if (!own.rowCount) {
        throw new RuleError(403, "AUTH", "O Gestor vê a auditoria dos seus projetos.", [
          "Ser Gerente ou Responsável do projeto",
        ]);
      }
      return listAudit(tx, { projectId: f.projectId });
    });
  }
  throw new RuleError(403, "AUTH", "Seu perfil não permite ver a auditoria.", [
    "Perfil Administrador, PMO ou Gestor",
  ]);
}
