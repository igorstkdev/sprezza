// Fatia 10 — automações (§9.1). Decisão do Igor (10/12/2026): motor da camada 3
// sem editor (gatilho e ações de lista fixa); camada 2 guarda os lembretes do
// projeto (prazo em X dias).
//   AUT-01: a automação roda com as regras e permissões de quem a configurou:
//           cada ação passa pelo mesmo serviço que a tela usa, com o AuthCtx dele.
//   AUT-02: em Scrum, Tradicional e Híbrido só ações sem mudança de estado
//           (na configuração e de novo na execução).
//   AUT-03: a escrita leva app.automation_id; a auditoria grava a automação e,
//           como ator, quem a configurou.
//   AUT-04: cadeia de até 3 níveis; ciclo ou 4º nível é interrompido, registrado
//           e gera alerta ao PMO.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  DUE_SOON_DEFAULT_DAYS,
  automationConfigProblems,
  chainVerdict,
  type AutomationAction,
  type AutomationRunStatus,
  type AutomationTrigger,
  type AutomationTriggerDef,
  type GlobalRole,
  type ProjectType,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { isPmo, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { raiseAlert, resolveAlert } from "./alert-service.js";
import { notify, pmoUsers, projectManagers, projectRolePersons } from "./notification-service.js";
import { getProject, projectAccess } from "./project-service.js";
import { createTask as createSimpleTask, updateTask as updateSimpleTask } from "./task-service.js";
import { createScheduleTask, updateScheduleTask } from "./schedule-service.js";
import { createItem } from "./backlog-service.js";
import { updateIssue } from "./issue-service.js";
import { updateRisk } from "./risk-service.js";

// ---------------------------------------------------------------- acesso

interface ProjectRow {
  id: string;
  type: ProjectType;
  name: string;
}

async function loadProject(tx: Tx, projectId: string): Promise<ProjectRow> {
  const r = await tx.execute<ProjectRow & Record<string, unknown>>(
    sql`select id, type::text as type, name from project where id = ${projectId} and archived_at is null`,
  );
  if (!r.rows[0]) throw notFound("Projeto");
  return r.rows[0];
}

/** PMO, ou Gestor que é Gerente/Responsável/PO do projeto. */
async function assertManagesAutomations(tx: Tx, auth: AuthCtx, projectId: string): Promise<ProjectRow> {
  const p = await loadProject(tx, projectId);
  if (isPmo(auth) && (await projectAccess(tx, auth, projectId)).visible) return p;
  if (auth.role === "manager") {
    const r = await tx.execute(
      sql`select 1 from project_member where project_id = ${projectId} and person_id = ${auth.personId}
            and role in ('project_manager', 'responsible', 'product_owner') and archived_at is null`,
    );
    if (r.rowCount) return p;
  }
  throw new RuleError(403, "NUC-01", "Só o PMO ou o Gerente/Responsável/PO do projeto configura automações e lembretes.", [
    auth.role === "manager" ? "Ser Gerente, Responsável ou PO do projeto" : "Perfil PMO ou Gestor",
  ]);
}

// ---------------------------------------------------------------- cadastro

export interface AutomationInput {
  name: string;
  trigger: AutomationTriggerDef;
  actions: AutomationAction[];
}

export interface AutomationDto {
  id: string;
  name: string;
  layer: number;
  trigger: AutomationTriggerDef;
  actions: AutomationAction[];
  active: boolean;
  createdByName: string | null;
  createdAt: string;
}

export interface AutomationRunDto {
  id: string;
  automationId: string;
  automationName: string;
  depth: number;
  status: AutomationRunStatus;
  startedAt: string;
  detail: Record<string, unknown>;
}

/** AUT-02 e campos obrigatórios de cada ação para o tipo do projeto. */
function assertConfig(p: ProjectRow, actions: readonly AutomationAction[]): void {
  const problems = automationConfigProblems(p.type, actions);
  if (problems.length) {
    throw new RuleError(422, "AUT-02", "A automação muda estado do método, e este tipo de projeto não aceita isso.", problems);
  }
  const missing: string[] = [];
  for (const a of actions) {
    if (a.kind === "create_task" && (p.type === "traditional" || p.type === "hybrid") && !("wbsNodeId" in a && a.wbsNodeId)) {
      missing.push("Criar tarefa no Tradicional e no Híbrido: o pacote de trabalho da tarefa");
    }
  }
  if (missing.length) throw new RuleError(422, "VALIDATION", "Falta informação na ação.", missing);
}

async function selectAutomations(tx: Tx, projectId: string, layer: number): Promise<AutomationDto[]> {
  const r = await tx.execute<AutomationDto & Record<string, unknown>>(
    sql`select a.id, a.name, a.layer, a.trigger, a.actions, a.active, pe.name as "createdByName",
               to_json(a.created_at) #>> '{}' as "createdAt"
        from automation a left join app_user u on u.id = a.created_by left join person pe on pe.id = u.person_id
        where a.project_id = ${projectId} and a.layer = ${layer} and a.archived_at is null
        order by a.created_at`,
  );
  return r.rows;
}

export function listAutomations(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await getProject(db, auth, projectId); // USR-05: só quem vê o projeto
    const items = await selectAutomations(tx, projectId, 3);
    const runs = await tx.execute<AutomationRunDto & Record<string, unknown>>(
      sql`select r.id, r.automation_id as "automationId", a.name as "automationName", r.depth, r.status::text as status,
                 to_json(r.started_at) #>> '{}' as "startedAt", r.detail
          from automation_run r join automation a on a.id = r.automation_id
          where a.project_id = ${projectId} order by r.started_at desc, r.id desc limit 50`,
    );
    let canManage = true;
    try {
      await assertManagesAutomations(tx, auth, projectId);
    } catch {
      canManage = false;
    }
    return { items, runs: runs.rows, canManage };
  });
}

export function createAutomation(db: Db, auth: AuthCtx, projectId: string, input: AutomationInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const p = await assertManagesAutomations(tx, auth, projectId);
    assertConfig(p, input.actions);
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into automation (project_id, name, layer, trigger, actions)
          values (${projectId}, ${input.name}, 3, ${JSON.stringify(input.trigger)}, ${JSON.stringify(input.actions)})
          returning id`,
    );
    return (await selectAutomations(tx, projectId, 3)).find((a) => a.id === r.rows[0]!.id)!;
  });
}

async function oneAutomation(tx: Tx, projectId: string, id: string) {
  const r = await tx.execute<{ id: string; actions: AutomationAction[] } & Record<string, unknown>>(
    sql`select id, actions from automation where id = ${id} and project_id = ${projectId} and layer = 3 and archived_at is null for update`,
  );
  if (!r.rows[0]) throw notFound("Automação");
  return r.rows[0];
}

export function updateAutomation(
  db: Db,
  auth: AuthCtx,
  projectId: string,
  id: string,
  input: Partial<AutomationInput> & { active?: boolean | undefined },
) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const p = await assertManagesAutomations(tx, auth, projectId);
    await oneAutomation(tx, projectId, id);
    if (input.actions) assertConfig(p, input.actions);
    const set: ReturnType<typeof sql>[] = [];
    if (input.name !== undefined) set.push(sql`name = ${input.name}`);
    if (input.trigger !== undefined) set.push(sql`trigger = ${JSON.stringify(input.trigger)}`);
    if (input.actions !== undefined) set.push(sql`actions = ${JSON.stringify(input.actions)}`);
    if (input.active !== undefined) set.push(sql`active = ${input.active}`);
    if (set.length) await tx.execute(sql`update automation set ${sql.join(set, sql`, `)} where id = ${id}`);
    // AUT-04: a configuração mudou; o alerta de cadeia volta a abrir se o ciclo continuar.
    await resolveAlert(tx, "AUT-04", id);
    return (await selectAutomations(tx, projectId, 3)).find((a) => a.id === id)!;
  });
}

export function archiveAutomation(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertManagesAutomations(tx, auth, projectId);
    await oneAutomation(tx, projectId, id);
    await tx.execute(sql`update automation set archived_at = now(), active = false where id = ${id}`);
    await resolveAlert(tx, "AUT-04", id);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- camada 2: lembretes

/** Prazo em X dias do projeto (padrão 2). */
export async function dueSoonDays(tx: Tx, projectId: string): Promise<number> {
  const r = await tx.execute<{ days: number | null } & Record<string, unknown>>(
    sql`select (actions->0->>'days')::int as days from automation
        where project_id = ${projectId} and layer = 2 and trigger->>'kind' = 'due_soon' and archived_at is null and active
        order by created_at desc limit 1`,
  );
  return r.rows[0]?.days ?? DUE_SOON_DEFAULT_DAYS;
}

export function getReminders(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await getProject(db, auth, projectId);
    let canManage = true;
    try {
      await assertManagesAutomations(tx, auth, projectId);
    } catch {
      canManage = false;
    }
    return { dueSoonDays: await dueSoonDays(tx, projectId), canManage };
  });
}

export function setReminders(db: Db, auth: AuthCtx, projectId: string, input: { dueSoonDays: number }) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertManagesAutomations(tx, auth, projectId);
    const cur = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select id from automation where project_id = ${projectId} and layer = 2 and trigger->>'kind' = 'due_soon'
            and archived_at is null for update`,
    );
    const actions = JSON.stringify([{ kind: "remind", days: input.dueSoonDays }]);
    if (cur.rows[0]) {
      await tx.execute(sql`update automation set actions = ${actions}, active = true where id = ${cur.rows[0].id}`);
    } else {
      await tx.execute(
        sql`insert into automation (project_id, name, layer, trigger, actions)
            values (${projectId}, 'Lembrete de prazo', 2, ${JSON.stringify({ kind: "due_soon" })}, ${actions})`,
      );
    }
    return { dueSoonDays: input.dueSoonDays, canManage: true };
  });
}

// ---------------------------------------------------------------- motor

interface EventRow {
  id: string;
  projectId: string;
  kind: AutomationTrigger;
  entityType: string;
  entityId: string;
  name: string | null;
  chainId: string | null;
  chain: string[];
}

interface AutomationRow {
  id: string;
  name: string;
  projectId: string;
  trigger: AutomationTriggerDef;
  actions: { kind: string } & Record<string, unknown>;
  createdBy: string | null;
}

async function nextEvent(db: Db, orgId: string): Promise<EventRow | null> {
  return withTx(db, { orgId }, async (tx) => {
    const r = await tx.execute<EventRow & Record<string, unknown>>(
      sql`update automation_event set processed_at = now()
          where id = (select id from automation_event where processed_at is null order by created_at, id
                      limit 1 for update skip locked)
          returning id, project_id as "projectId", kind, entity_type as "entityType", entity_id as "entityId", name,
                    chain_id as "chainId", chain`,
    );
    return r.rows[0] ?? null;
  });
}

async function matching(db: Db, orgId: string, ev: EventRow): Promise<AutomationRow[]> {
  return withTx(db, { orgId }, async (tx) => {
    const r = await tx.execute<AutomationRow & Record<string, unknown>>(
      sql`select id, name, project_id as "projectId", trigger, actions, created_by as "createdBy"
          from automation
          where project_id = ${ev.projectId} and layer = 3 and active and archived_at is null and trigger->>'kind' = ${ev.kind}
          order by created_at, id`,
    );
    const name = (ev.name ?? "").toLocaleLowerCase("pt-BR");
    return r.rows.filter((a) => !a.trigger.nameContains || name.includes(a.trigger.nameContains.toLocaleLowerCase("pt-BR")));
  });
}

async function recordRun(
  db: Db,
  orgId: string,
  a: { id: string },
  chainId: string,
  depth: number,
  status: AutomationRunStatus,
  detail: Record<string, unknown>,
  startedAt: string,
  creatorUserId: string | null = null,
) {
  // AUT-03: a execução também vai para audit_log, com a automação e quem a configurou.
  await withTx(db, { orgId, userId: creatorUserId, automation: { id: a.id, chainId, chain: [] } }, (tx) =>
    tx.execute(
      sql`insert into automation_run (automation_id, chain_id, depth, status, started_at, detail)
          values (${a.id}, ${chainId}, ${depth}, ${status}, ${startedAt}::timestamptz, ${JSON.stringify(detail)})`,
    ),
  );
}

/** Quem configurou, como AuthCtx (AUT-01). Null se desativado. */
async function creatorAuth(db: Db, orgId: string, userId: string | null): Promise<AuthCtx | null> {
  if (!userId) return null;
  return withTx(db, { orgId }, async (tx) => {
    const r = await tx.execute<{ id: string; person_id: string; role: GlobalRole; company_scope_id: string | null } & Record<string, unknown>>(
      sql`select id, person_id, global_role::text as role, company_scope_id from app_user where id = ${userId} and active and archived_at is null`,
    );
    const u = r.rows[0];
    return u
      ? { sessionId: "", userId: u.id, orgId, personId: u.person_id, role: u.role, companyScope: u.role === "pmo" ? u.company_scope_id : null, mustChangePassword: false, ip: null }
      : null;
  });
}

/** Executa uma ação com o AuthCtx de quem configurou, pelos serviços de sempre. */
async function runAction(db: Db, auth: AuthCtx, p: ProjectRow, ev: EventRow, action: { kind: string } & Record<string, unknown>) {
  const a = action as unknown as AutomationAction & { wbsNodeId?: string };
  switch (a.kind) {
    case "notify": {
      await withTx(db, dbCtx(auth), async (tx) => {
        await getProject(db, auth, p.id); // USR-05: quem configurou ainda vê o projeto
        const personIds =
          a.role === "manager" ? [...(await projectManagers(tx, p.id)), ...(await projectRolePersons(tx, p.id, ["product_owner"]))]
          : a.role === "sponsor" ? await projectRolePersons(tx, p.id, ["sponsor"])
          : a.role === "team" ? await projectRolePersons(tx, p.id, ["team_member", "developer", "member", "scrum_master", "product_owner", "responsible", "project_manager"])
          : await responsibleOf(tx, ev);
        await notify(tx, {
          kind: "automation",
          title: a.message,
          projectId: p.id,
          entityType: ev.entityType,
          entityId: ev.entityId,
          payload: { trigger: ev.kind, entityName: ev.name },
          personIds,
          excludeActor: false,
        });
      });
      return;
    }
    case "create_task":
      if (p.type === "simple") await createSimpleTask(db, auth, p.id, { name: a.name });
      else if (p.type === "scrum") await createItem(db, auth, p.id, { title: a.name, kind: "story" } as Parameters<typeof createItem>[3]);
      else {
        await createScheduleTask(db, auth, p.id, {
          wbsNodeId: a.wbsNodeId ?? "", name: a.name, kind: "task", durationDays: 1,
        } as Parameters<typeof createScheduleTask>[3]);
      }
      return;
    case "assign":
      if (ev.entityType === "task") {
        if (p.type === "simple") await updateSimpleTask(db, auth, p.id, ev.entityId, { responsiblePersonId: a.personId });
        else await updateScheduleTask(db, auth, p.id, ev.entityId, { responsiblePersonId: a.personId });
      } else if (ev.entityType === "issue") {
        await updateIssue(db, auth, p.id, ev.entityId, { ownerPersonId: a.personId });
      } else if (ev.entityType === "risk") {
        await updateRisk(db, auth, p.id, ev.entityId, { ownerPersonId: a.personId });
      } else {
        throw new RuleError(422, "VALIDATION", "Item do Product Backlog não tem responsável: o time se organiza.", [
          "Gatilho de tarefa, issue ou risco",
        ]);
      }
      return;
    case "tag":
      await withTx(db, dbCtx(auth), async (tx) => {
        await assertManagesAutomations(tx, auth, p.id);
        await tx.execute(
          sql`update project set tags = array_append(tags, ${a.tag}) where id = ${p.id} and not (${a.tag} = any(tags))`,
        );
      });
      return;
    case "set_status":
      // Só chega aqui no Simples (AUT-02 conferida antes).
      if (ev.entityType !== "task") {
        throw new RuleError(422, "VALIDATION", "Mudar status vale só para tarefa.", ["Gatilho de tarefa"]);
      }
      await updateSimpleTask(db, auth, p.id, ev.entityId, { simpleStatusId: a.statusId });
      return;
  }
}

async function responsibleOf(tx: Tx, ev: EventRow): Promise<string[]> {
  const col =
    ev.entityType === "task" ? sql`select responsible_person_id as p from task where id = ${ev.entityId}`
    : ev.entityType === "issue" ? sql`select owner_person_id as p from issue where id = ${ev.entityId}`
    : ev.entityType === "risk" ? sql`select owner_person_id as p from risk where id = ${ev.entityId}`
    : null;
  if (!col) return [];
  const r = await tx.execute<{ p: string | null } & Record<string, unknown>>(col);
  return r.rows[0]?.p ? [r.rows[0].p] : [];
}

async function runOne(db: Db, orgId: string, ev: EventRow, a: AutomationRow): Promise<void> {
  const startedAt = new Date().toISOString();
  const chainId = ev.chainId ?? randomUUID();
  const depth = ev.chain.length + 1;
  const verdict = chainVerdict(ev.chain, a.id);
  if (verdict !== "run") {
    // AUT-04: a execução não acontece; registro e alerta ao PMO.
    await recordRun(db, orgId, a, chainId, Math.min(depth, 4), "loop_stopped", {
      code: "AUT-04",
      reason: verdict === "cycle" ? "Ciclo: a automação já rodou nesta cadeia" : "Cadeia passaria de 3 níveis",
      chain: ev.chain,
    }, startedAt, a.createdBy);
    await withTx(db, { orgId }, async (tx) => {
      const opened = await raiseAlert(tx, {
        ruleCode: "AUT-04",
        severity: "critical",
        title: `Automação "${a.name}" interrompida: ${verdict === "cycle" ? "ciclo entre automações" : "cadeia com mais de 3 níveis"}`,
        entityType: "automation",
        entityId: a.id,
        projectId: a.projectId,
      });
      if (opened) {
        await notify(tx, {
          kind: "alert_opened",
          title: `Automação "${a.name}" interrompida (AUT-04)`,
          projectId: a.projectId,
          entityType: "automation",
          entityId: a.id,
          userIds: await pmoUsers(tx),
          excludeActor: false,
        });
      }
    });
    return;
  }
  const p = await withTx(db, { orgId }, (tx) => loadProject(tx, a.projectId));
  const actions = (Array.isArray(a.actions) ? a.actions : [a.actions]) as ({ kind: string } & Record<string, unknown>)[];
  // AUT-02 de novo na execução: automação gravada fora do catálogo não roda.
  const problems = automationConfigProblems(p.type, actions);
  if (problems.length) {
    await recordRun(db, orgId, a, chainId, depth, "refused", {
      code: "AUT-02", message: "A automação tem ação que este tipo de projeto não aceita.", missing: problems,
    }, startedAt, a.createdBy);
    return;
  }
  const creator = await creatorAuth(db, orgId, a.createdBy);
  if (!creator) {
    await recordRun(db, orgId, a, chainId, depth, "refused", {
      code: "AUT-01", message: "Quem configurou a automação está desativado.", missing: ["Usuário ativo que configurou a automação"],
    }, startedAt, a.createdBy);
    return;
  }
  const auth: AuthCtx = { ...creator, automation: { id: a.id, chainId, chain: [...ev.chain, a.id] } };
  try {
    // AUT-01: quem configurou ainda precisa poder configurar automações neste projeto.
    await withTx(db, dbCtx(creator), (tx) => assertManagesAutomations(tx, creator, a.projectId));
    for (const action of actions) await runAction(db, auth, p, ev, action);
    await recordRun(db, orgId, a, chainId, depth, "ok", { trigger: ev.kind, entityId: ev.entityId }, startedAt, a.createdBy);
  } catch (e) {
    if (e instanceof RuleError) {
      await recordRun(db, orgId, a, chainId, depth, "refused", { code: e.code, message: e.message, missing: e.missing }, startedAt, a.createdBy);
    } else {
      await recordRun(db, orgId, a, chainId, depth, "error", { message: (e as Error).message }, startedAt, a.createdBy);
    }
  }
}

/**
 * Consome a fila de eventos da organização até esvaziar (as ações podem
 * gerar novos eventos, que levam a cadeia adiante). Chamado depois de toda
 * escrita bem-sucedida e na varredura.
 */
export async function processAutomationEvents(db: Db, orgId: string, maxEvents = 200): Promise<number> {
  let n = 0;
  for (; n < maxEvents; n++) {
    const ev = await nextEvent(db, orgId);
    if (!ev) break;
    for (const a of await matching(db, orgId, ev)) await runOne(db, orgId, ev, a);
  }
  return n;
}
