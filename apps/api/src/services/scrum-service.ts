// Projeto Scrum (docs/spec/03-projeto-scrum.md), fatia 6: acesso por papel,
// criação (SCR-01), troca de PO/SM, práticas, Product Goal (SCR-09, SCR-21),
// Definition of Done (SCR-02) e impedimentos (SCR-18).
//
// Decisões do Igor (07/12/2026): PO ≠ SM e nenhum dos dois acumula Developer;
// só o PMO troca PO ou SM (auditado, com motivo); DoD publicada por PO, SM ou
// PMO; o PMO não faz transição de método. Tudo vale por escopo ágil (§13).
import { sql } from "drizzle-orm";
import {
  CORRECTION_REASON_MIN,
  DEFAULT_POINTS_SEQUENCE,
  SCRUM_TEAM_SOFT_LIMIT,
  type DodInput,
  type EstimationMode,
  type IssueInput,
  type IssueUpdate,
  type ProjectInput,
  type RuleCode,
  type RuleWarning,
  type ScrumPracticesInput,
  type ScrumRolesInput,
} from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { setLeadCompany } from "./company-service.js";
import { isPmo, assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { pgUuidArray, textArray } from "../lib/format.js";
import { raiseAlert, resolveAlert } from "./alert-service.js";
import { ishikawaSuggestionColumn } from "./issue-service.js";
import { assertActivePerson, insertedSummary, visibleTo } from "./project-service.js";
import { notifyAssigned } from "./notification-service.js";

export type ScrumRole = "po" | "sm" | "dev";
export const TEAM: ScrumRole[] = ["po", "sm", "dev"];
export const TEAM_SIZE = "SCR-TEAM";

export interface ScrumPractices {
  estimation: EstimationMode;
  pointsSequence: number[];
}

/**
 * Escopo ágil pedido pela rota: o id do projeto Scrum, ou o pacote ágil de um
 * Híbrido (fatia 7). Todas as regras SCR valem por escopo (§13).
 */
export type ScopeRef = string | { projectId: string; packageId: string };

export interface ScrumAccess {
  projectId: string;
  projectCode: string;
  scopeId: string;
  status: string;
  /** Pacote ágil do Híbrido (null no projeto Scrum). */
  packageId: string | null;
  /** Fase do Híbrido (null no Scrum). */
  phase: string | null;
  /** Híbrido: a entrega do pacote foi aceita (final) ou cancelada por CR. */
  deliverableClosed: boolean;
  poId: string | null;
  smId: string | null;
  developerIds: string[];
  sprintLengthDays: number;
  practices: ScrumPractices;
  roles: Set<ScrumRole>;
}

const ROLE_LABEL: Record<ScrumRole, string> = { po: "Product Owner", sm: "Scrum Master", dev: "Developer" };

export function practicesOf(raw: unknown): ScrumPractices {
  const p = (raw ?? {}) as Partial<ScrumPractices>;
  return {
    estimation: p.estimation ?? "points",
    pointsSequence: p.pointsSequence?.length ? p.pointsSequence : [...DEFAULT_POINTS_SEQUENCE],
  };
}

/** Projeto Scrum ou pacote ágil visível a quem pede (USR-05), com o escopo e os papéis de quem age. */
export async function scrumAccess(tx: Tx, auth: AuthCtx, ref: ScopeRef): Promise<ScrumAccess> {
  const projectId = typeof ref === "string" ? ref : ref.projectId;
  const packageId = typeof ref === "string" ? null : ref.packageId;
  const r = await tx.execute<
    {
      code: string; status: string; phase: string | null; scope_id: string; po: string | null; sm: string | null; len: number;
      practices: unknown; devs: string[] | null; visible: boolean; closed: boolean;
    } & Record<string, unknown>
  >(
    packageId === null
      ? sql`select p.code, p.status::text as status, null::text as phase, false as closed, a.id as scope_id, a.product_owner_id as po,
               a.scrum_master_id as sm, a.sprint_length_days as len, a.practices,
               (select array_agg(m.person_id) from project_member m
                 where m.project_id = p.id and m.role = 'developer' and m.archived_at is null) as devs,
               ${visibleTo(auth)} as visible
            from project p join agile_scope a on a.project_id = p.id and a.wbs_node_id is null and a.archived_at is null
            where p.id = ${projectId} and p.type = 'scrum' and p.archived_at is null`
      : sql`select p.code, p.status::text as status, p.phase::text as phase, a.id as scope_id, a.product_owner_id as po,
               (d.accepted_at is not null or d.cancelled_at is not null) as closed,
               a.scrum_master_id as sm, a.sprint_length_days as len, a.practices,
               (select array_agg(m.person_id) from agile_scope_member m
                 where m.agile_scope_id = a.id and m.archived_at is null) as devs,
               ${visibleTo(auth)} as visible
            from project p
            join wbs_node w on w.project_id = p.id and w.id = ${packageId} and w.execution_mode = 'agile' and w.archived_at is null
            join agile_scope a on a.wbs_node_id = w.id and a.archived_at is null
            left join wbs_node d on d.id = w.parent_id
            where p.id = ${projectId} and p.type = 'hybrid' and p.archived_at is null`,
  );
  const row = r.rows[0];
  if (!row) throw notFound(packageId === null ? "Projeto Scrum" : "Pacote ágil");
  if (!row.visible) throw new RuleError(403, "USR-05", "Você não tem acesso a este projeto.", ["Ser membro do projeto"]);
  const devs = row.devs ?? [];
  const roles = new Set<ScrumRole>();
  if (row.po && row.po === auth.personId) roles.add("po");
  if (row.sm && row.sm === auth.personId) roles.add("sm");
  if (devs.includes(auth.personId)) roles.add("dev");
  return {
    projectId,
    projectCode: row.code,
    scopeId: row.scope_id,
    status: row.status,
    packageId,
    phase: row.phase,
    deliverableClosed: row.closed,
    poId: row.po,
    smId: row.sm,
    developerIds: devs,
    sprintLengthDays: row.len,
    practices: practicesOf(row.practices),
    roles,
  };
}

/** Projeto Scrum ativo: encerrar o projeto fica para a fatia 9 (decisão do Igor). */
export function assertActiveProject(a: ScrumAccess): void {
  if (a.status !== "active") {
    throw new RuleError(422, "VALIDATION", "O projeto não está ativo.", ["Projeto ativo"]);
  }
  // Híbrido: o aceite da entrega é final (decisão do Igor, 07/12/2026); entrega cancelada também não muda.
  if (a.deliverableClosed) {
    throw new RuleError(422, "VALIDATION", "A entrega deste pacote ágil foi aceita ou cancelada: o pacote não muda mais.", [
      "Entrega do pacote aberta",
    ]);
  }
}

/**
 * Escrita pelo papel no Scrum Team. O Leitor só consulta (§2.6); o PMO não faz
 * ação de método (decisão do Igor). `code` dá o código da recusa (SCR-07, 08, 09…).
 */
export function assertRole(auth: AuthCtx, a: ScrumAccess, allowed: ScrumRole[], what: string, code: RuleCode = "NUC-01"): void {
  if (auth.role === "viewer") {
    throw new RuleError(403, "NUC-01", "O perfil Leitor só consulta.", ["Perfil que trabalha no projeto"]);
  }
  const who = allowed.map((r) => ROLE_LABEL[r]).join(" ou ");
  if (!allowed.some((r) => a.roles.has(r))) throw new RuleError(403, code, `Só o ${who} ${what}.`, [`Ser ${who} do projeto`]);
  assertActiveProject(a);
}

/** §3.1: o Scrum Team costuma ter até 10 pessoas; acima disso, alerta (não bloqueia). */
export async function evaluateTeamSize(tx: Tx, projectId: string): Promise<RuleWarning[]> {
  // Só o projeto Scrum tem time no projeto; o Híbrido avalia o time de cada pacote (hybrid-service).
  const scrum = await tx.execute(
    sql`select 1 from agile_scope where project_id = ${projectId} and wbs_node_id is null and archived_at is null`,
  );
  if (!scrum.rows.length) {
    await resolveAlert(tx, TEAM_SIZE, projectId);
    return [];
  }
  const r = await tx.execute<{ n: number; sm: string } & Record<string, unknown>>(
    sql`select count(distinct x.person_id)::int as n, (select scrum_master_id from agile_scope
               where project_id = ${projectId} and wbs_node_id is null and archived_at is null) as sm
        from (select product_owner_id as person_id from agile_scope
                where project_id = ${projectId} and wbs_node_id is null and archived_at is null
              union all select scrum_master_id from agile_scope
                where project_id = ${projectId} and wbs_node_id is null and archived_at is null
              union all select person_id from project_member
                where project_id = ${projectId} and role = 'developer' and archived_at is null) x`,
  );
  const { n, sm } = r.rows[0]!;
  if (n <= SCRUM_TEAM_SOFT_LIMIT) {
    await resolveAlert(tx, TEAM_SIZE, projectId);
    return [];
  }
  const message = `O Scrum Team tem ${n} pessoas; o Scrum Guide recomenda até ${SCRUM_TEAM_SOFT_LIMIT}.`;
  await raiseAlert(tx, {
    ruleCode: TEAM_SIZE, severity: "warning", title: message, entityType: "project", entityId: projectId, projectId, ownerPersonId: sm,
  });
  return [{ code: TEAM_SIZE, message }];
}

// ---------------------------------------------------------------- criação (SCR-01)

function assertScrumPeople(po: string | null | undefined, sm: string | null | undefined, devs: string[]) {
  const missing: string[] = [];
  if (!po) missing.push("Product Owner");
  if (!sm) missing.push("Scrum Master");
  if (missing.length) throw new RuleError(422, "SCR-01", "O projeto Scrum precisa de Product Owner e Scrum Master.", missing);
  if (po === sm) {
    throw new RuleError(422, "SCR-01", "Product Owner e Scrum Master são pessoas diferentes.", [
      "Uma pessoa em cada papel",
    ]);
  }
  if (devs.includes(po!) || devs.includes(sm!)) {
    throw new RuleError(422, "SCR-01", "Product Owner e Scrum Master não acumulam o papel de Developer.", [
      "Developers diferentes do Product Owner e do Scrum Master",
    ]);
  }
}

/** Criação (§2.6: PMO e Gestor). Chamada por project-service.createProject. */
export function createScrum(db: Db, auth: AuthCtx, input: ProjectInput) {
  const devs = [...new Set(input.developerPersonIds ?? [])];
  assertScrumPeople(input.productOwnerPersonId, input.scrumMasterPersonId, devs);
  const po = input.productOwnerPersonId!;
  const sm = input.scrumMasterPersonId!;
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertActivePerson(tx, po, "Product Owner");
    await assertActivePerson(tx, sm, "Scrum Master");
    for (const d of devs) await assertActivePerson(tx, d, "Developer");
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into project (code, name, type, department, description, start_date, end_date, tags)
          values (${input.code}, ${input.name}, 'scrum', ${input.department ?? null}, ${input.description ?? null},
                  ${input.startDate ?? null}, ${input.endDate ?? null}, ${textArray(input.tags)})
          returning id`,
    );
    const id = r.rows[0]!.id;
    await setLeadCompany(tx, auth, id, input.companyId);
    const practices = {
      estimation: input.estimation,
      pointsSequence: input.pointsSequence ?? [...DEFAULT_POINTS_SEQUENCE],
    };
    await tx.execute(
      sql`insert into agile_scope (project_id, product_owner_id, scrum_master_id, sprint_length_days, practices)
          values (${id}, ${po}, ${sm}, ${input.sprintLengthDays}, ${JSON.stringify(practices)}::jsonb)`,
    );
    for (const [person, role] of [[po, "product_owner"], [sm, "scrum_master"], ...devs.map((d) => [d, "developer"])] as const) {
      await tx.execute(sql`insert into project_member (project_id, person_id, role) values (${id}, ${person}, ${role})`);
    }
    const warnings = await evaluateTeamSize(tx, id);
    return { ...(await insertedSummary(tx, id)), warnings };
  });
}

/**
 * Tela de Membros num Scrum (chamado por allocation-service): PO e SM só pela
 * ação do PMO (SCR-01); quem é PO ou SM não entra como Developer.
 */
export async function assertScrumMember(tx: Tx, projectId: string, personId: string, role: string, adding: boolean) {
  const r = await tx.execute<{ po: string; sm: string } & Record<string, unknown>>(
    sql`select a.product_owner_id as po, a.scrum_master_id as sm from project p
        join agile_scope a on a.project_id = p.id and a.wbs_node_id is null and a.archived_at is null
        where p.id = ${projectId} and p.type = 'scrum'`,
  );
  const s = r.rows[0];
  if (!s) return;
  if (role === "product_owner" || role === "scrum_master") {
    throw new RuleError(422, "SCR-01", "O projeto Scrum tem exatamente um Product Owner e um Scrum Master.", [
      "Usar \"Trocar PO ou SM\" (PMO)",
    ]);
  }
  if (adding && role === "developer" && (personId === s.po || personId === s.sm)) {
    throw new RuleError(422, "VALIDATION", "Product Owner e Scrum Master não acumulam o papel de Developer.", [
      "Outra pessoa como Developer",
    ]);
  }
}

// ---------------------------------------------------------------- visão geral e papéis

export interface ScrumOverview {
  projectId: string;
  scopeId: string;
  /** Pacote ágil do Híbrido (null no Scrum). */
  packageId: string | null;
  productOwner: { personId: string; name: string } | null;
  scrumMaster: { personId: string; name: string } | null;
  developers: { personId: string; name: string }[];
  sprintLengthDays: number;
  practices: ScrumPractices;
  myRoles: ScrumRole[];
  activeGoal: { id: string; text: string } | null;
  dodVersion: number | null;
  openSprint: { id: string; number: number; state: string } | null;
  warnings: RuleWarning[];
}

async function overview(tx: Tx, a: ScrumAccess): Promise<ScrumOverview> {
  const people = await tx.execute<{ id: string; name: string } & Record<string, unknown>>(
    sql`select id, name from person
        where id = any(${pgUuidArray([a.poId, a.smId, ...a.developerIds].filter((x): x is string => !!x))}::uuid[])`,
  );
  const name = (id: string) => people.rows.find((p) => p.id === id)?.name ?? "";
  const goal = await tx.execute<{ id: string; text: string } & Record<string, unknown>>(
    sql`select id, text from product_goal where agile_scope_id = ${a.scopeId} and status = 'active' and archived_at is null`,
  );
  const dod = await tx.execute<{ v: number | null } & Record<string, unknown>>(
    sql`select max(version) as v from definition_of_done where agile_scope_id = ${a.scopeId}`,
  );
  const open = await tx.execute<{ id: string; number: number; state: string } & Record<string, unknown>>(
    sql`select id, number, state::text as state from sprint
        where agile_scope_id = ${a.scopeId} and state in ('planning', 'active', 'review', 'retro') and archived_at is null`,
  );
  const alert = await tx.execute<{ code: string; title: string } & Record<string, unknown>>(
    sql`select rule_code as code, title from alert
        where ((rule_code = ${TEAM_SIZE} and entity_id = ${a.packageId ? a.scopeId : a.projectId})
               or (rule_code = 'HIB-04' and entity_id in (select id from sprint where agile_scope_id = ${a.scopeId})))
          and resolved_at is null`,
  );
  return {
    projectId: a.projectId,
    scopeId: a.scopeId,
    packageId: a.packageId,
    productOwner: a.poId ? { personId: a.poId, name: name(a.poId) } : null,
    scrumMaster: a.smId ? { personId: a.smId, name: name(a.smId) } : null,
    developers: a.developerIds.map((d) => ({ personId: d, name: name(d) })).sort((x, y) => x.name.localeCompare(y.name)),
    sprintLengthDays: a.sprintLengthDays,
    practices: a.practices,
    myRoles: [...a.roles],
    activeGoal: goal.rows[0] ?? null,
    dodVersion: dod.rows[0]?.v ?? null,
    openSprint: open.rows[0] ?? null,
    warnings: alert.rows.map((x) => ({ code: x.code as RuleCode, message: x.title })),
  };
}

export function getOverview(db: Db, auth: AuthCtx, projectId: ScopeRef) {
  return withTx(db, dbCtx(auth), async (tx) => overview(tx, await scrumAccess(tx, auth, projectId)));
}

/** Troca de PO ou SM: só o PMO, ação do método auditada com motivo (decisão do Igor, 07/12/2026). */
export async function changeScrumRoles(db: Db, auth: AuthCtx, projectId: ScopeRef, input: ScrumRolesInput) {
  if (typeof projectId !== "string") {
    throw new RuleError(422, "VALIDATION", "No pacote ágil o time é trocado em \"Time do pacote\".", ["Usar o time do pacote"]);
  }
  assertCan(auth, "changeScrumRoles");
  const reason = input.reason.trim();
  if (reason.length < CORRECTION_REASON_MIN) {
    throw new RuleError(422, "VALIDATION", "A troca precisa de um motivo.", [`Motivo com no mínimo ${CORRECTION_REASON_MIN} caracteres`]);
  }
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertActiveProject(a);
    const po = (input.productOwnerPersonId ?? a.poId)!;
    const sm = (input.scrumMasterPersonId ?? a.smId)!;
    if (po === a.poId && sm === a.smId) {
      throw new RuleError(422, "VALIDATION", "Nada a trocar: as pessoas informadas já ocupam os papéis.", ["Pessoa diferente da atual"]);
    }
    assertScrumPeople(po, sm, a.developerIds);
    if (po !== a.poId) await assertActivePerson(tx, po, "Product Owner");
    if (sm !== a.smId) await assertActivePerson(tx, sm, "Scrum Master");
    await setAuditTag(tx, "method_action", reason);
    await tx.execute(sql`update agile_scope set product_owner_id = ${po}, scrum_master_id = ${sm} where id = ${a.scopeId}`);
    for (const [role, before, after] of [["product_owner", a.poId, po], ["scrum_master", a.smId, sm]] as const) {
      if (before === after) continue;
      await tx.execute(
        sql`update project_member set archived_at = now()
            where project_id = ${projectId} and person_id = ${before} and role = ${role} and archived_at is null`,
      );
      await tx.execute(
        sql`insert into project_member (project_id, person_id, role) values (${projectId}, ${after}, ${role})
            on conflict on constraint project_member_uq do update set archived_at = null`,
      );
    }
    await setAuditTag(tx, null, null);
    await evaluateTeamSize(tx, projectId);
    return overview(tx, await scrumAccess(tx, auth, projectId));
  });
}

/** Práticas opcionais (§3.6): PO, SM ou PMO. */
export async function updatePractices(db: Db, auth: AuthCtx, projectId: ScopeRef, input: ScrumPracticesInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    if (!isPmo(auth)) assertRole(auth, a, ["po", "sm"], "muda as práticas do projeto");
    assertActiveProject(a);
    const practices = {
      estimation: input.estimation ?? a.practices.estimation,
      pointsSequence: input.pointsSequence ?? a.practices.pointsSequence,
    };
    await tx.execute(
      sql`update agile_scope set practices = ${JSON.stringify(practices)}::jsonb,
            sprint_length_days = ${input.sprintLengthDays ?? a.sprintLengthDays}
          where id = ${a.scopeId}`,
    );
    return overview(tx, await scrumAccess(tx, auth, projectId));
  });
}

// ---------------------------------------------------------------- Product Goal (SCR-09, SCR-21)

export function listProductGoals(db: Db, auth: AuthCtx, projectId: ScopeRef) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    const r = await tx.execute(
      sql`select id, text, status::text as status, created_at as "createdAt", closed_at as "closedAt"
          from product_goal where agile_scope_id = ${a.scopeId} and archived_at is null order by created_at desc`,
    );
    return r.rows;
  });
}

export function createProductGoal(db: Db, auth: AuthCtx, projectId: ScopeRef, text: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["po"], "define o Product Goal", "SCR-09");
    const active = await tx.execute<{ text: string } & Record<string, unknown>>(
      sql`select text from product_goal where agile_scope_id = ${a.scopeId} and status = 'active' and archived_at is null for update`,
    );
    if (active.rows[0]) {
      throw new RuleError(422, "SCR-21", "Já existe um Product Goal ativo.", [
        `Alcançar ou abandonar o Product Goal "${active.rows[0].text}"`,
      ]);
    }
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into product_goal (agile_scope_id, text) values (${a.scopeId}, ${text}) returning id, text, status::text as status`,
    );
    return r.rows[0]!;
  });
}

export function closeProductGoal(db: Db, auth: AuthCtx, projectId: ScopeRef, goalId: string, outcome: "achieved" | "abandoned") {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["po"], "encerra o Product Goal", "SCR-09");
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`update product_goal set status = ${outcome}, closed_at = now()
          where id = ${goalId} and agile_scope_id = ${a.scopeId} and status = 'active' and archived_at is null
          returning id, text, status::text as status`,
    );
    if (!r.rows[0]) throw new RuleError(422, "VALIDATION", "Este Product Goal não está ativo.", ["Product Goal ativo"]);
    return r.rows[0];
  });
}

// ---------------------------------------------------------------- Definition of Done (SCR-02)

export interface DodCriterion {
  id: string;
  text: string;
}
export interface DodVersion {
  id: string;
  version: number;
  criteria: DodCriterion[];
  activeFrom: string;
}

export async function currentDod(tx: Tx, scopeId: string): Promise<DodVersion | null> {
  const r = await tx.execute<DodVersion & Record<string, unknown>>(
    sql`select id, version, criteria, active_from as "activeFrom" from definition_of_done
        where agile_scope_id = ${scopeId} and archived_at is null order by version desc limit 1`,
  );
  return r.rows[0] ?? null;
}

export function getDod(db: Db, auth: AuthCtx, projectId: ScopeRef) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    const r = await tx.execute<DodVersion & Record<string, unknown>>(
      sql`select id, version, criteria, active_from as "activeFrom" from definition_of_done
          where agile_scope_id = ${a.scopeId} and archived_at is null order by version desc`,
    );
    return { current: r.rows[0] ?? null, versions: r.rows };
  });
}

/**
 * Nova versão da DoD (decisão do Igor: PO, SM ou PMO). Os critérios ganham ids
 * estáveis por texto, para que um critério mantido continue marcado no item.
 */
export function publishDod(db: Db, auth: AuthCtx, projectId: ScopeRef, input: DodInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    if (!isPmo(auth)) assertRole(auth, a, ["po", "sm"], "publica a Definition of Done");
    assertActiveProject(a);
    const texts = [...new Set(input.criteria.map((c) => c.trim()))];
    const prev = await currentDod(tx, a.scopeId);
    const known = new Map((prev?.criteria ?? []).map((c) => [c.text, c.id]));
    // Id nunca reaproveitado entre versões: senão um critério novo herdaria a marcação de um removido (SCR-10).
    const all = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select c->>'id' as id from definition_of_done d, jsonb_array_elements(d.criteria) c where d.agile_scope_id = ${a.scopeId}`,
    );
    let next = Math.max(0, ...all.rows.map((c) => Number(c.id.replace(/\D/g, "")) || 0));
    const criteria = texts.map((text) => ({ id: known.get(text) ?? `c${++next}`, text }));
    const version = (prev?.version ?? 0) + 1;
    const r = await tx.execute<DodVersion & Record<string, unknown>>(
      sql`insert into definition_of_done (agile_scope_id, version, criteria)
          values (${a.scopeId}, ${version}, ${JSON.stringify(criteria)}::jsonb)
          returning id, version, criteria, active_from as "activeFrom"`,
    );
    return r.rows[0]!;
  });
}

// ---------------------------------------------------------------- impedimentos (SCR-18)

export interface ImpedimentDto {
  id: string;
  code: string;
  kind: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  ownerPersonId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  resolution: string | null;
  sprintId: string | null;
  backlogItemId: string | null;
  backlogItemCode: string | null;
  createdAt: string;
  /** Fatia 8a: categoria (conta para a FER-02) e sugestão de Ishikawa. */
  category: string | null;
  ishikawaSuggestion: "critical" | "repeated" | null;
  ishikawaId: string | null;
}

export async function selectImpediments(tx: Tx, scopeId: string, where = sql``): Promise<ImpedimentDto[]> {
  const r = await tx.execute<ImpedimentDto & Record<string, unknown>>(
    sql`select i.id, i.code, i.kind::text as kind, i.title, i.description, i.priority::text as priority,
          i.status::text as status, i.owner_person_id as "ownerPersonId", pe.name as "ownerName",
          i.due_date::text as "dueDate", i.resolution, i.sprint_id as "sprintId",
          i.backlog_item_id as "backlogItemId", b.code as "backlogItemCode", i.created_at as "createdAt",
          i.category, ${ishikawaSuggestionColumn}, ik.id as "ishikawaId"
        from issue i
        left join person pe on pe.id = i.owner_person_id
        left join backlog_item b on b.id = i.backlog_item_id
        left join ishikawa ik on ik.issue_id = i.id and ik.archived_at is null
        where i.agile_scope_id = ${scopeId} and i.kind = 'impediment' and i.archived_at is null ${where}
        order by i.code`,
  );
  return r.rows;
}

/** Impedimento resolvido deixa de aparecer no painel da sprint (SCR-18). */
export const OPEN_IMPEDIMENT = sql`and i.status::text not in ('resolved', 'closed', 'transferred')`;

export function listImpediments(db: Db, auth: AuthCtx, projectId: ScopeRef) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    return selectImpediments(tx, a.scopeId);
  });
}

function assertCritical(i: { priority: string; ownerPersonId: string | null; dueDate: string | null }) {
  // Modelo (§13, issue): crítica exige dono e prazo (TRD-13), também no impedimento.
  if (i.priority !== "critical") return;
  const missing: string[] = [];
  if (!i.ownerPersonId) missing.push("Responsável");
  if (!i.dueDate) missing.push("Prazo");
  if (missing.length) throw new RuleError(422, "TRD-13", "Impedimento crítico precisa de responsável e prazo.", missing);
}

async function assertImpedimentLinks(tx: Tx, a: ScrumAccess, input: { sprintId?: string | null; backlogItemId?: string | null }) {
  if (input.sprintId) {
    const r = await tx.execute(sql`select 1 from sprint where id = ${input.sprintId} and agile_scope_id = ${a.scopeId}`);
    if (!r.rows.length) throw new RuleError(422, "VALIDATION", "Sprint inválida.", ["Sprint deste projeto"]);
  }
  if (input.backlogItemId) {
    const r = await tx.execute(sql`select 1 from backlog_item where id = ${input.backlogItemId} and agile_scope_id = ${a.scopeId}`);
    if (!r.rows.length) throw new RuleError(422, "VALIDATION", "Item inválido.", ["Item do backlog deste projeto"]);
  }
}

/** Qualquer pessoa do Scrum Team registra; o SM trata (§3.1) e só ele resolve ou fecha (decisão do Igor). */
export function createImpediment(db: Db, auth: AuthCtx, projectId: ScopeRef, input: IssueInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "registra impedimentos");
    await assertImpedimentLinks(tx, a, input);
    if (input.ownerPersonId) await assertActivePerson(tx, input.ownerPersonId, "Responsável");
    assertCritical({ priority: input.priority, ownerPersonId: input.ownerPersonId ?? null, dueDate: input.dueDate ?? null });
    const n = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int + 1 as n from issue where project_id = ${a.projectId}`,
    );
    const code = `ISS-${String(n.rows[0]!.n).padStart(3, "0")}`;
    // SCR-18: sem sprint informada, o impedimento é da sprint aberta (se houver).
    const open = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select id from sprint where agile_scope_id = ${a.scopeId} and state in ('planning', 'active', 'review', 'retro') and archived_at is null`,
    );
    const sprintId = input.sprintId ?? open.rows[0]?.id ?? null;
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into issue (project_id, code, kind, title, description, priority, owner_person_id, due_date, sprint_id,
                             backlog_item_id, agile_scope_id, category)
          values (${a.projectId}, ${code}, 'impediment', ${input.title}, ${input.description ?? null}, ${input.priority},
                  ${input.ownerPersonId ?? a.smId}, ${input.dueDate ?? null}, ${sprintId}, ${input.backlogItemId ?? null},
                  ${a.scopeId}, ${input.category?.trim() || null})
          returning id`,
    );
    await notifyAssigned(tx, {
      projectId: a.projectId, entityType: "issue", entityId: r.rows[0]!.id, personId: input.ownerPersonId ?? a.smId,
      title: `Impedimento ${code} ${input.title} atribuído a você`,
    });
    return (await selectImpediments(tx, a.scopeId, sql`and i.id = ${r.rows[0]!.id}`))[0]!;
  });
}

export function updateImpediment(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, input: IssueUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "atualiza impedimentos");
    const cur = (await selectImpediments(tx, a.scopeId, sql`and i.id = ${id}`))[0];
    if (!cur) throw notFound("Impedimento");
    await assertImpedimentLinks(tx, a, input);
    const next = {
      title: input.title ?? cur.title,
      description: input.description !== undefined ? input.description ?? null : cur.description,
      priority: input.priority ?? cur.priority,
      status: input.status ?? cur.status,
      ownerPersonId: input.ownerPersonId !== undefined ? input.ownerPersonId ?? null : cur.ownerPersonId,
      dueDate: input.dueDate !== undefined ? input.dueDate ?? null : cur.dueDate,
      resolution: input.resolution !== undefined ? input.resolution ?? null : cur.resolution,
      category: input.category !== undefined ? input.category?.trim() || null : cur.category,
    };
    // Decisão do Igor (07/12/2026): o time registra; só o SM resolve ou fecha.
    if (next.status !== cur.status && (next.status === "resolved" || next.status === "closed")) {
      assertRole(auth, a, ["sm"], "resolve ou fecha impedimentos");
    }
    if (next.status === "transferred") {
      throw new RuleError(422, "VALIDATION", "Impedimento não é transferido: é resolvido pelo Scrum Team.", [
        "Situação aberta, em andamento, resolvida ou fechada",
      ]);
    }
    if (next.ownerPersonId && next.ownerPersonId !== cur.ownerPersonId) await assertActivePerson(tx, next.ownerPersonId, "Responsável");
    assertCritical(next);
    await tx.execute(
      sql`update issue set title = ${next.title}, description = ${next.description}, priority = ${next.priority},
            status = ${next.status}, owner_person_id = ${next.ownerPersonId}, due_date = ${next.dueDate},
            resolution = ${next.resolution}, category = ${next.category} where id = ${id}`,
    );
    if (next.ownerPersonId && next.ownerPersonId !== cur.ownerPersonId) {
      await notifyAssigned(tx, {
        projectId: a.projectId, entityType: "issue", entityId: id, personId: next.ownerPersonId,
        title: `Impedimento ${cur.code} ${next.title} atribuído a você`,
      });
    }
    return (await selectImpediments(tx, a.scopeId, sql`and i.id = ${id}`))[0]!;
  });
}
