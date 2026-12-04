// Visibilidade de projetos (USR-05). Criação e ciclo de vida vêm nas fatias 3+.
import { sql, type SQL } from "drizzle-orm";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  phase: string | null;
  startDate: string | null;
  endDate: string | null;
}

/** PMO vê todos; os demais, só onde são membros; Leitor também onde tem escopo concedido. */
function visibleTo(auth: AuthCtx): SQL {
  if (auth.role === "pmo") return sql`true`;
  const member = sql`exists (select 1 from project_member m
      where m.project_id = p.id and m.person_id = ${auth.personId} and m.archived_at is null)`;
  if (auth.role !== "viewer") return member;
  return sql`(${member} or exists (select 1 from viewer_scope v
      left join program pr on pr.id = p.program_id
      where v.user_id = ${auth.userId} and v.archived_at is null
        and (v.project_id = p.id or v.program_id = p.program_id or v.portfolio_id = pr.portfolio_id)))`;
}

const COLUMNS = sql`p.id, p.code, p.name, p.type, p.status, p.phase,
  p.start_date as "startDate", p.end_date as "endDate"`;

export function listProjects(db: Db, auth: AuthCtx): Promise<ProjectSummary[]> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<ProjectSummary & Record<string, unknown>>(
      sql`select ${COLUMNS} from project p where p.archived_at is null and ${visibleTo(auth)} order by p.code`,
    );
    return r.rows;
  });
}

/**
 * O projeto existe (404) e quem age é PMO ou Gerente/Responsável dele (403).
 * Mesmo critério da auditoria do Gestor (decisão do Igor, 03/12/2026).
 */
export async function assertManagesProject(tx: Tx, auth: AuthCtx, projectId: string, what: string): Promise<void> {
  const r = await tx.execute<{ manages: boolean } & Record<string, unknown>>(
    sql`select exists (select 1 from project_member m
          where m.project_id = p.id and m.person_id = ${auth.personId}
            and m.role in ('project_manager', 'responsible') and m.archived_at is null) as manages
        from project p where p.id = ${projectId} and p.archived_at is null`,
  );
  const row = r.rows[0];
  if (!row) throw notFound("Projeto");
  if (auth.role === "pmo" || (auth.role === "manager" && row.manages)) return;
  throw new RuleError(403, "NUC-01", `Só o PMO ou o Gerente/Responsável do projeto ${what}.`, [
    auth.role === "manager" ? "Ser Gerente ou Responsável do projeto" : "Perfil PMO ou Gestor",
  ]);
}

export function getProject(db: Db, auth: AuthCtx, id: string): Promise<ProjectSummary> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<ProjectSummary & { visible: boolean } & Record<string, unknown>>(
      sql`select ${COLUMNS}, ${visibleTo(auth)} as visible from project p where p.id = ${id} and p.archived_at is null`,
    );
    const row = r.rows[0];
    if (!row) throw notFound("Projeto");
    if (!row.visible) {
      throw new RuleError(403, "USR-05", "Você não tem acesso a este projeto.", ["Ser membro do projeto"]);
    }
    const { visible: _v, ...project } = row;
    return project as ProjectSummary;
  });
}
