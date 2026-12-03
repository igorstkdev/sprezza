// Consulta da auditoria (matriz §2.6: Admin e PMO veem tudo; Gestor só do seu projeto).
import { sql } from "drizzle-orm";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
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
  occurredAt: string;
}

function toEntry(r: AuditRow & { actor_name: string | null }): AuditEntry {
  return {
    id: String(r.id),
    entityType: r.entity_type,
    entityId: r.entity_id,
    action: r.action,
    before: r.before,
    after: r.after,
    reason: r.reason,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name,
    occurredAt: new Date(r.occurred_at).toISOString(),
  };
}

const SELECT = sql`select a.*, p.name as actor_name
  from audit_log a
  left join app_user u on u.id = a.actor_user_id
  left join person p on p.id = u.person_id`;

export async function listAudit(
  tx: Tx,
  f: { entityType?: string | undefined; entityId?: string | undefined; projectId?: string | undefined },
  limit = 200,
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
  const r = await tx.execute<AuditRow & { actor_name: string | null } & Record<string, unknown>>(
    sql`${SELECT} where ${sql.join(where, sql` and `)} order by a.occurred_at desc, a.id desc limit ${limit}`,
  );
  return r.rows.map(toEntry);
}

export async function queryAudit(
  db: Db,
  auth: AuthCtx,
  f: { entityType?: string | undefined; entityId?: string | undefined; projectId?: string | undefined },
): Promise<AuditEntry[]> {
  if (auth.role === "admin" || auth.role === "pmo") {
    return withTx(db, dbCtx(auth), (tx) => listAudit(tx, f));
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
