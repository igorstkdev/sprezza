// Visibilidade de projetos (USR-05) e criação (Simples na fatia 3, Tradicional na fatia 4).
import { ensureGates } from "./gate-service.js";
import { sql, type SQL } from "drizzle-orm";
import type { HealthLevel, ProjectInput } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { isGroupPmo, isPmo, assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { textArray } from "../lib/format.js";
import { evaluateOverload } from "./allocation-service.js";
import { createScrum } from "./scrum-service.js";
import { setLeadCompany } from "./company-service.js";
import { evaluateOverdue, orgToday, recomputeSimpleHealth } from "./simple-rules-service.js";

export interface CompanyRef {
  id: string;
  name: string;
  shortName: string;
}

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  phase: string | null;
  startDate: string | null;
  endDate: string | null;
  sponsorPersonId: string | null;
  sponsorName: string | null;
  managerPersonId: string | null;
  managerName: string | null;
  promotedFromSimpleAt: string | null;
  /** Fatia 9b: programa (e portfólio dele), definido pelo PMO. */
  programId: string | null;
  programName: string | null;
  portfolioName: string | null;
  /** GRP-02: empresa líder e participantes (vazio fora de grupo). */
  companyId: string | null;
  company: CompanyRef | null;
  participants: CompanyRef[];
  /** Saúde calculada (§8.1); null enquanto o tipo não tem cálculo. */
  health: {
    overall: HealthLevel; schedule: HealthLevel; cost: HealthLevel; sprint: HealthLevel;
    risks: HealthLevel; issues: HealthLevel; declared: HealthLevel | null;
  } | null;
}

/** GRP-01: o projeto é da empresa (líder ou participante). */
export function ofCompany(companyId: string, alias = sql`p`): SQL {
  return sql`(${alias}.company_id = ${companyId} or exists (select 1 from project_company pc
      where pc.project_id = ${alias}.id and pc.company_id = ${companyId} and pc.archived_at is null))`;
}

/**
 * PMO do grupo vê todos; PMO de empresa, os da empresa dele (GRP-01) e onde é membro;
 * os demais, só onde são membros; Leitor também onde tem escopo concedido.
 */
export function visibleTo(auth: AuthCtx): SQL {
  const member = sql`exists (select 1 from project_member m
      where m.project_id = p.id and m.person_id = ${auth.personId} and m.archived_at is null)`;
  if (isPmo(auth)) return isGroupPmo(auth) ? sql`true` : sql`(${ofCompany(auth.companyScope!)} or ${member})`;
  if (auth.role !== "viewer") return member;
  return sql`(${member} or exists (select 1 from viewer_scope v
      left join program pr on pr.id = p.program_id
      where v.user_id = ${auth.userId} and v.archived_at is null
        and (v.project_id = p.id or v.program_id = p.program_id or v.portfolio_id = pr.portfolio_id)))`;
}

const COLUMNS = sql`p.id, p.code, p.name, p.type, p.status, p.phase,
  p.start_date::text as "startDate", p.end_date::text as "endDate",
  p.sponsor_person_id as "sponsorPersonId", (select name from person where id = p.sponsor_person_id) as "sponsorName",
  p.manager_person_id as "managerPersonId", (select name from person where id = p.manager_person_id) as "managerName",
  p.promoted_from_simple_at as "promotedFromSimpleAt",
  p.program_id as "programId", (select name from program where id = p.program_id) as "programName",
  (select f.name from program g join portfolio f on f.id = g.portfolio_id where g.id = p.program_id) as "portfolioName",
  (select json_build_object('overall', h.overall, 'schedule', h.schedule, 'cost', h.cost, 'sprint', h.sprint,
            'risks', h.risks, 'issues', h.issues, 'declared', h.declared)
     from project_health h where h.project_id = p.id) as health,
  p.company_id as "companyId",
  (select json_build_object('id', c.id, 'name', c.name, 'shortName', c.short_name) from company c where c.id = p.company_id) as company,
  coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'shortName', c.short_name) order by c.short_name)
     from project_company pc join company c on c.id = pc.company_id
     where pc.project_id = p.id and pc.archived_at is null), '[]'::json) as participants`;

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
  const r = await tx.execute<{ manages: boolean; visible: boolean } & Record<string, unknown>>(
    sql`select exists (select 1 from project_member m
          where m.project_id = p.id and m.person_id = ${auth.personId}
            and m.role in ('project_manager', 'responsible') and m.archived_at is null) as manages,
          ${visibleTo(auth)} as visible
        from project p where p.id = ${projectId} and p.archived_at is null`,
  );
  const row = r.rows[0];
  if (!row) throw notFound("Projeto");
  if ((isPmo(auth) && row.visible) || (auth.role === "manager" && row.manages)) return;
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
  if (pmoOn(auth, a) || (auth.role !== "viewer" && a.manages)) return a;
  throw new RuleError(403, "NUC-01", "Só o PMO ou o Responsável do projeto importa tarefas.", [
    "Ser Responsável do projeto",
  ]);
}

/** Poderes de PMO neste projeto: PMO/Proprietário que vê o projeto (GRP-01). */
export function pmoOn(auth: AuthCtx, a: { visible: boolean }): boolean {
  return isPmo(auth) && a.visible;
}

export function assertVisible(a: ProjectAccess): void {
  if (!a.visible) {
    throw new RuleError(403, "USR-05", "Você não tem acesso a este projeto.", ["Ser membro do projeto"]);
  }
}

/** Decisão do Igor (04/12/2026): patrocinador e gerente são pessoas diferentes. */
export function assertDistinctRoles(sponsor: string | null | undefined, manager: string | null | undefined): void {
  if (sponsor && manager && sponsor === manager) {
    throw new RuleError(422, "VALIDATION", "Patrocinador e gerente precisam ser pessoas diferentes.", [
      "Patrocinador diferente do gerente do projeto",
    ]);
  }
}

/** Pessoa ativa do cadastro, ou recusa com o rótulo do campo. */
export async function assertActivePerson(tx: Tx, personId: string, label: string): Promise<void> {
  const p = await tx.execute(sql`select 1 from person where id = ${personId} and archived_at is null and active`);
  if (!p.rows[0]) {
    throw new RuleError(422, "VALIDATION", `${label}: escolha uma pessoa ativa do cadastro.`, [label]);
  }
}

export async function insertedSummary(tx: Tx, id: string): Promise<ProjectSummary> {
  const out = await tx.execute<ProjectSummary & Record<string, unknown>>(sql`select ${COLUMNS} from project p where p.id = ${id}`);
  return out.rows[0]!;
}

/**
 * Criação de projeto (§2.6: PMO e Gestor).
 * Simples (decisão do Igor, 04/12/2026): o Gestor que cria vira Responsável; o PMO indica.
 * Tradicional (fatia 4): patrocinador, gerente e início obrigatórios; nasce na
 * Iniciação com o TAP em rascunho. O Gestor que cria vira o Gerente.
 * Scrum (fatia 6): PO e SM obrigatórios (SCR-01), Developers opcionais.
 * Híbrido chega na fatia 7.
 */
export function createProject(db: Db, auth: AuthCtx, input: ProjectInput) {
  assertCan(auth, "createProject");
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new RuleError(422, "VALIDATION", "Período do projeto inválido.", ["Término em ou após o início"]);
  }
  // Fatia 7: o Híbrido nasce como o Tradicional (patrocinador, gerente, início; Iniciação com TAP).
  if (input.type === "traditional" || input.type === "hybrid") return createTraditional(db, auth, input);
  if (input.type === "scrum") {
    return createScrum(db, auth, input);
  }
  if (input.type !== "simple") {
    throw new RuleError(422, "VALIDATION", "Por enquanto só é possível criar projetos Simples, Tradicionais ou Scrum.", [
      "Tipo Simples, Tradicional ou Scrum (Híbrido chega na próxima versão)",
    ]);
  }
  const responsible = auth.role === "manager" ? auth.personId : input.responsiblePersonId;
  if (!responsible) {
    throw new RuleError(422, "VALIDATION", "Indique quem é o Responsável do projeto.", ["Responsável do projeto"]);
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
      sql`insert into project (code, name, type, manager_person_id, department, description, start_date, end_date, tags)
          values (${input.code}, ${input.name}, ${input.type}, ${responsible}, ${input.department ?? null},
                  ${input.description ?? null}, ${input.startDate ?? null}, ${input.endDate ?? null}, ${textArray(input.tags)})
          returning id`,
    );
    const id = r.rows[0]!.id;
    await setLeadCompany(tx, auth, id, input.companyId);
    await tx.execute(
      sql`insert into project_member (project_id, person_id, role) values (${id}, ${responsible}, 'responsible')`,
    );
    await recomputeSimpleHealth(tx, id, await orgToday(tx));
    return insertedSummary(tx, id);
  });
}

function createTraditional(db: Db, auth: AuthCtx, input: ProjectInput) {
  const manager = auth.role === "manager" ? auth.personId : input.managerPersonId;
  const missing: string[] = [];
  if (!input.sponsorPersonId) missing.push("Patrocinador");
  if (!manager) missing.push("Gerente do projeto");
  if (!input.startDate) missing.push("Data de início do projeto");
  if (missing.length) {
    throw new RuleError(422, "VALIDATION", "Faltam dados obrigatórios do projeto Tradicional.", missing);
  }
  assertDistinctRoles(input.sponsorPersonId, manager);
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertActivePerson(tx, input.sponsorPersonId!, "Patrocinador");
    await assertActivePerson(tx, manager!, "Gerente do projeto");
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into project (code, name, type, phase, sponsor_person_id, manager_person_id, department,
                               description, start_date, end_date, tags)
          values (${input.code}, ${input.name}, ${input.type}, 'initiation', ${input.sponsorPersonId!}, ${manager!},
                  ${input.department ?? null}, ${input.description ?? null}, ${input.startDate!}, ${input.endDate ?? null},
                  ${textArray(input.tags)})
          returning id`,
    );
    const id = r.rows[0]!.id;
    await setLeadCompany(tx, auth, id, input.companyId);
    await addRequiredRoles(tx, id, input.sponsorPersonId!, manager!);
    await tx.execute(sql`insert into charter (project_id) values (${id})`);
    await ensureGates(tx, id);
    return insertedSummary(tx, id);
  });
}

/** Patrocinador e Gerente como membros do projeto (§2.1, papéis do Tradicional). */
export async function addRequiredRoles(tx: Tx, projectId: string, sponsor: string, manager: string): Promise<void> {
  for (const [person, role] of [[sponsor, "sponsor"], [manager, "project_manager"]] as const) {
    await tx.execute(
      sql`insert into project_member (project_id, person_id, role) values (${projectId}, ${person}, ${role})
          on conflict on constraint project_member_uq do update set archived_at = null`,
    );
  }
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
