// Visibilidade de projetos (USR-05) e criação (fatia 3: só o tipo Simples).
import { sql, type SQL } from "drizzle-orm";
import type { HealthLevel, ProjectInput } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { evaluateOverload } from "./allocation-service.js";
import { evaluateOverdue, orgToday, recomputeSimpleHealth } from "./simple-rules-service.js";

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  phase: string | null;
  startDate: string | null;
  endDate: string | null;
  /** Saúde calculada (§8.1); null enquanto o tipo não tem cálculo. */
  health: { overall: HealthLevel; schedule: HealthLevel } | null;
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
  p.start_date as "startDate", p.end_date as "endDate",
  (select json_build_object('overall', h.overall, 'schedule', h.schedule)
     from project_health h where h.project_id = p.id) as health`;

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

export interface ProjectAccess {
  id: string;
  type: string;
  status: string;
  visible: boolean;
  member: boolean;
  /** Gerente ou Responsável do projeto. */
  manages: boolean;
}

/** Projeto existe (404) e o que o usuário pode nele. */
export async function projectAccess(tx: Tx, auth: AuthCtx, projectId: string): Promise<ProjectAccess> {
  const r = await tx.execute<ProjectAccess & Record<string, unknown>>(
    sql`select p.id, p.type::text as type, p.status::text as status, ${visibleTo(auth)} as visible,
          exists (select 1 from project_member m where m.project_id = p.id
                    and m.person_id = ${auth.personId} and m.archived_at is null) as member,
          exists (select 1 from project_member m where m.project_id = p.id and m.person_id = ${auth.personId}
                    and m.role in ('project_manager', 'responsible') and m.archived_at is null) as manages
        from project p where p.id = ${projectId} and p.archived_at is null`,
  );
  const row = r.rows[0];
  if (!row) throw notFound("Projeto");
  return row;
}

/**
 * Decisão do Igor (04/12/2026): no Simples, PMO e Responsável do projeto
 * editam tudo (inclusive importar), seja qual for o perfil global do
 * Responsável — menos o Leitor, que só consulta.
 */
export async function assertResponsible(tx: Tx, auth: AuthCtx, projectId: string): Promise<ProjectAccess> {
  const a = await projectAccess(tx, auth, projectId);
  if (auth.role === "pmo" || (auth.role !== "viewer" && a.manages)) return a;
  throw new RuleError(403, "NUC-01", "Só o PMO ou o Responsável do projeto importa tarefas.", [
    "Ser Responsável do projeto",
  ]);
}

export function assertVisible(a: ProjectAccess): void {
  if (!a.visible) {
    throw new RuleError(403, "USR-05", "Você não tem acesso a este projeto.", ["Ser membro do projeto"]);
  }
}

/**
 * Criação de projeto (§2.6: PMO e Gestor). Fatia 3: só o tipo Simples.
 * Decisão do Igor (04/12/2026): o Gestor que cria vira Responsável; o PMO indica o Responsável.
 */
export function createProject(db: Db, auth: AuthCtx, input: ProjectInput) {
  assertCan(auth, "createProject");
  if (input.type !== "simple") {
    throw new RuleError(422, "VALIDATION", "Por enquanto só é possível criar projetos do tipo Simples.", [
      "Tipo Simples (Tradicional, Scrum e Híbrido chegam nas próximas versões)",
    ]);
  }
  const responsible = auth.role === "manager" ? auth.personId : input.responsiblePersonId;
  if (!responsible) {
    throw new RuleError(422, "VALIDATION", "Indique quem é o Responsável do projeto.", ["Responsável do projeto"]);
  }
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new RuleError(422, "VALIDATION", "Período do projeto inválido.", ["Término em ou após o início"]);
  }
  return withTx(db, dbCtx(auth), async (tx) => {
    const p = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select id from person where id = ${responsible} and archived_at is null and active`,
    );
    if (!p.rows[0]) {
      throw new RuleError(422, "VALIDATION", "O Responsável precisa ser uma pessoa ativa do cadastro.", [
        "Responsável do projeto",
      ]);
    }
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into project (code, name, type, manager_person_id, department, description, start_date, end_date)
          values (${input.code}, ${input.name}, ${input.type}, ${responsible}, ${input.department ?? null},
                  ${input.description ?? null}, ${input.startDate ?? null}, ${input.endDate ?? null})
          returning id`,
    );
    const id = r.rows[0]!.id;
    await tx.execute(
      sql`insert into project_member (project_id, person_id, role) values (${id}, ${responsible}, 'responsible')`,
    );
    await recomputeSimpleHealth(tx, id, await orgToday(tx));
    const out = await tx.execute<ProjectSummary & Record<string, unknown>>(
      sql`select ${COLUMNS} from project p where p.id = ${id}`,
    );
    return out.rows[0]!;
  });
}

/**
 * NUC-08: arquivar o projeto. PMO ou Gerente/Responsável. Pendência da
 * fatia 2: a sobrecarga das pessoas alocadas é reavaliada; alertas de
 * tarefas vencidas se resolvem.
 */
export function archiveProject(db: Db, auth: AuthCtx, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertManagesProject(tx, auth, id, "arquiva o projeto");
    await tx.execute(sql`update project set archived_at = now() where id = ${id}`);
    const people = await tx.execute<{ person_id: string } & Record<string, unknown>>(
      sql`select distinct person_id from project_member where project_id = ${id} and archived_at is null`,
    );
    for (const p of people.rows) await evaluateOverload(tx, p.person_id);
    const tasks = await tx.execute<{ id: string } & Record<string, unknown>>(sql`select id from task where project_id = ${id}`);
    await evaluateOverdue(tx, tasks.rows.map((t) => t.id), await orgToday(tx));
    return { id, archived: true };
  });
}
