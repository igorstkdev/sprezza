// Projeto Híbrido (docs/spec/05-hibrido.md), fatia 7: pacote de trabalho em
// execução ágil. O projeto segue todas as regras TRD; dentro do pacote, as SCR
// (por escopo ágil, scrum-service.scrumAccess com ScopeRef de pacote).
//
// Decisões do Igor (08/12/2026):
// - HIB-06: o pacote ágil tem uma única tarefa-bloco (duração, horas e custo
//   digitados), que entra no CPM, na baseline e no PV; itens não têm datas.
// - HIB-03: o % da tarefa-bloco vem dos itens Feitos (estimativa).
// - HIB-01: marcar/desmarcar antes do G2; depois, só a operação de CR
//   `set_execution_mode` (pacote intocado / pacote ágil que nunca iniciou sprint).
// - Time por pacote (PO, SM, Developers); depois da 1ª sprint, PO/SM só o PMO.
// - Sprints só na Execução; HIB-04 contra a baseline vigente; HIB-05 no aceite.
import { sql } from "drizzle-orm";
import {
  CORRECTION_REASON_MIN,
  DEFAULT_POINTS_SEQUENCE,
  SCRUM_TEAM_SOFT_LIMIT,
  type ExecutionModeInput,
  type PackageTeamInput,
  type RuleWarning,
} from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { brDate, pgUuidArray } from "../lib/format.js";
import { raiseAlert, resolveAlert } from "./alert-service.js";
import { assertActivePerson } from "./project-service.js";
import { hasBaseline, insertTask, lockSchedule, recomputeCpm, recomputeForecast } from "./schedule-service.js";
import { TEAM_SIZE, currentDod } from "./scrum-service.js";
import { orgToday } from "./simple-rules-service.js";
import { assertPlanningOpen, tradEditable, tradReadable } from "./traditional-service.js";

export const SPRINT_BEYOND_PACKAGE = "HIB-04";

interface PackageNode {
  id: string;
  kind: string;
  mode: "predictive" | "agile";
  name: string;
  code: string;
  responsible: string | null;
}

async function packageNode(tx: Tx, projectId: string, nodeId: string): Promise<PackageNode> {
  const r = await tx.execute<PackageNode & Record<string, unknown>>(
    sql`select id, kind::text as kind, execution_mode::text as mode, name, code, responsible_person_id as responsible
        from wbs_node where id = ${nodeId} and project_id = ${projectId} and archived_at is null for update`,
  );
  if (!r.rows[0]) throw notFound("Item da EAP");
  return r.rows[0];
}

async function activeScope(tx: Tx, nodeId: string) {
  const r = await tx.execute<{ id: string; po: string | null; sm: string | null; len: number; practices: unknown } & Record<string, unknown>>(
    sql`select id, product_owner_id as po, scrum_master_id as sm, sprint_length_days as len, practices
        from agile_scope where wbs_node_id = ${nodeId} and archived_at is null for update`,
  );
  return r.rows[0] ?? null;
}

async function blockTaskOf(tx: Tx, nodeId: string): Promise<string | null> {
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`select id from task where wbs_node_id = ${nodeId} and is_agile_block and archived_at is null and status <> 'cancelled'`,
  );
  return r.rows[0]?.id ?? null;
}

/** O pacote já iniciou alguma sprint (a Planning é registrada ao iniciar). */
async function sprintStarted(tx: Tx, scopeId: string): Promise<boolean> {
  const r = await tx.execute(
    sql`select 1 from sprint s join sprint_event e on e.sprint_id = s.id and e.kind = 'planning' and e.archived_at is null
        where s.agile_scope_id = ${scopeId} and s.archived_at is null limit 1`,
  );
  return r.rows.length > 0;
}

// ---------------------------------------------------------------- HIB-01 / HIB-06: modo de execução

/**
 * Aplica a mudança de modo (quem chama já checou permissão e fase). `viaCr`:
 * operação `set_execution_mode` de change request, depois do G2.
 */
export async function applyExecutionMode(
  tx: Tx,
  projectId: string,
  nodeId: string,
  input: ExecutionModeInput,
  viaCr: boolean,
): Promise<{ blockTaskId: string | null }> {
  const p = await tx.execute<{ type: string } & Record<string, unknown>>(sql`select type::text as type from project where id = ${projectId}`);
  if (p.rows[0]?.type !== "hybrid") {
    throw new RuleError(422, "HIB-01", "Execução ágil de pacote só existe no projeto Híbrido.", ["Projeto do tipo Híbrido"]);
  }
  const node = await packageNode(tx, projectId, nodeId);
  if (node.kind !== "work_package") {
    throw new RuleError(422, "HIB-01", "Só pacotes de trabalho (folhas da EAP) podem ser de execução ágil.", [
      "Pacote de trabalho da EAP",
    ]);
  }
  if (node.mode === input.mode) {
    throw new RuleError(422, "VALIDATION", `O pacote "${node.name}" já está nesse modo de execução.`, ["Outro modo de execução"]);
  }
  return input.mode === "agile" ? toAgile(tx, projectId, node, input, viaCr) : toPredictive(tx, projectId, node, viaCr);
}

async function toAgile(tx: Tx, projectId: string, node: PackageNode, input: ExecutionModeInput, viaCr: boolean) {
  if (input.durationDays === undefined) {
    throw new RuleError(422, "VALIDATION", "O pacote ágil entra no cronograma como um bloco.", ["Duração do pacote em dias úteis"]);
  }
  const tasks = await tx.execute<
    { id: string; code: string; name: string; touched: boolean } & Record<string, unknown>
  >(
    sql`select t.id, t.code, t.name,
          (coalesce(t.percent_complete, 0) > 0 or t.actual_start is not null or t.status <> 'not_started'
            or exists (select 1 from time_entry e where e.task_id = t.id and e.archived_at is null)) as touched
        from task t where t.wbs_node_id = ${node.id} and t.archived_at is null and t.status <> 'cancelled'
        order by t.rank`,
  );
  if (!viaCr && tasks.rows.length) {
    throw new RuleError(422, "HIB-06", "O pacote ágil não tem tarefas: entra no cronograma como um bloco.",
      tasks.rows.map((t) => `Tirar a tarefa ${t.code} ${t.name} do pacote`),
    );
  }
  const touched = tasks.rows.filter((t) => t.touched);
  if (touched.length) {
    throw new RuleError(422, "HIB-01", "Só um pacote sem avanço nem horas apontadas muda para execução ágil.",
      touched.map((t) => `Tarefa ${t.code} ${t.name} sem avanço nem horas`),
    );
  }
  const ids = tasks.rows.map((t) => t.id);
  if (ids.length) await tx.execute(sql`update task set status = 'cancelled' where id = any(${pgUuidArray(ids)}::uuid[])`);
  await tx.execute(sql`update wbs_node set execution_mode = 'agile' where id = ${node.id}`);
  const practices = { estimation: "points", pointsSequence: [...DEFAULT_POINTS_SEQUENCE] };
  await tx.execute(
    sql`insert into agile_scope (project_id, wbs_node_id, practices) values (${projectId}, ${node.id}, ${JSON.stringify(practices)}::jsonb)`,
  );
  const blockTaskId = await insertTask(tx, projectId, {
    wbsNodeId: node.id,
    name: node.name,
    kind: "task",
    durationDays: input.durationDays,
    plannedHours: input.plannedHours,
    plannedCost: input.plannedCost,
    responsiblePersonId: input.responsiblePersonId ?? node.responsible,
    agileBlock: true,
  });
  // HIB-06: o pacote entra como bloco; as dependências externas das tarefas canceladas passam para o bloco.
  if (ids.length) {
    await tx.execute(
      sql`insert into task_dependency (predecessor_id, successor_id, type, lag_days)
          select distinct ${blockTaskId}::uuid, d.successor_id, d.type, d.lag_days from task_dependency d
          where d.archived_at is null and d.predecessor_id = any(${pgUuidArray(ids)}::uuid[])
            and not (d.successor_id = any(${pgUuidArray(ids)}::uuid[]))
          on conflict do nothing`,
    );
    await tx.execute(
      sql`insert into task_dependency (predecessor_id, successor_id, type, lag_days)
          select distinct d.predecessor_id, ${blockTaskId}::uuid, d.type, d.lag_days from task_dependency d
          where d.archived_at is null and d.successor_id = any(${pgUuidArray(ids)}::uuid[])
            and not (d.predecessor_id = any(${pgUuidArray(ids)}::uuid[]))
          on conflict do nothing`,
    );
  }
  return { blockTaskId };
}

async function toPredictive(tx: Tx, projectId: string, node: PackageNode, viaCr: boolean) {
  const scope = await activeScope(tx, node.id);
  const block = await blockTaskOf(tx, node.id);
  if (scope && viaCr && (await sprintStarted(tx, scope.id))) {
    throw new RuleError(422, "HIB-01", "Pacote ágil que já iniciou sprint não volta a ser preditivo.", [
      `Pacote "${node.name}" sem sprint iniciada`,
    ]);
  }
  if (scope && !viaCr) {
    const items = await tx.execute<{ code: string; title: string } & Record<string, unknown>>(
      sql`select code, title from backlog_item where agile_scope_id = ${scope.id} and archived_at is null order by rank`,
    );
    if (items.rows.length) {
      throw new RuleError(422, "HIB-01", "O pacote tem Product Backlog: arquive os itens antes de mudar o modo.",
        items.rows.map((i) => `Arquivar o item ${i.code} ${i.title}`),
      );
    }
  }
  if (block) {
    if (viaCr) {
      await tx.execute(sql`update task set status = 'cancelled' where id = ${block}`);
    } else {
      await tx.execute(sql`update task set archived_at = now() where id = ${block}`);
      await tx.execute(
        sql`update task_dependency set archived_at = now()
            where (predecessor_id = ${block} or successor_id = ${block}) and archived_at is null`,
      );
    }
  }
  if (scope) {
    await tx.execute(sql`update agile_scope_member set archived_at = now() where agile_scope_id = ${scope.id} and archived_at is null`);
    await tx.execute(sql`update agile_scope set archived_at = now() where id = ${scope.id}`);
  }
  await tx.execute(sql`update wbs_node set execution_mode = 'predictive' where id = ${node.id}`);
  return { blockTaskId: null };
}

/** HIB-01: antes do G2, PMO ou Gerente marcam o pacote como ágil ou preditivo. */
export function setExecutionMode(db: Db, auth: AuthCtx, projectId: string, nodeId: string, input: ExecutionModeInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradEditable(tx, auth, projectId, "define o modo de execução dos pacotes", true);
    assertPlanningOpen(a);
    await lockSchedule(tx, projectId);
    if (a.type === "hybrid" && (await hasBaseline(tx, projectId))) {
      throw new RuleError(422, "HIB-01", "Depois do G2, o modo de execução do pacote muda só por change request.", [
        "Change request aprovada com a mudança do modo do pacote",
      ]);
    }
    const r = await applyExecutionMode(tx, projectId, nodeId, input, false);
    await recomputeCpm(tx, projectId);
    return { wbsNodeId: nodeId, mode: input.mode, blockTaskId: r.blockTaskId };
  });
}

// ---------------------------------------------------------------- time do pacote

export interface PackageDto {
  wbsNodeId: string;
  code: string;
  name: string;
  scopeId: string;
  blockTaskId: string | null;
  percentComplete: string | null;
  status: string | null;
  plannedFinish: string | null;
  baselineFinish: string | null;
  productOwner: { personId: string; name: string } | null;
  scrumMaster: { personId: string; name: string } | null;
  developers: { personId: string; name: string }[];
  sprintLengthDays: number;
  estimation: string;
  sprintStarted: boolean;
  openSprint: { id: string; number: number; state: string } | null;
  warnings: RuleWarning[];
}

async function selectPackages(tx: Tx, projectId: string, nodeId?: string): Promise<PackageDto[]> {
  const r = await tx.execute<
    Omit<PackageDto, "productOwner" | "scrumMaster" | "warnings" | "estimation"> & {
      poId: string | null; poName: string | null; smId: string | null; smName: string | null; practices: { estimation?: string } | null;
    } & Record<string, unknown>
  >(
    sql`select w.id as "wbsNodeId", w.code, w.name, a.id as "scopeId", t.id as "blockTaskId",
          t.percent_complete::text as "percentComplete", t.status::text as status, t.planned_finish::text as "plannedFinish",
          (select bi.planned_finish::text from baseline_item bi
            where bi.task_id = t.id
              and bi.baseline_id = (select id from baseline where project_id = ${projectId} order by version desc limit 1)) as "baselineFinish",
          a.product_owner_id as "poId", po.name as "poName", a.scrum_master_id as "smId", sm.name as "smName",
          coalesce((select json_agg(json_build_object('personId', m.person_id, 'name', pe.name) order by pe.name)
                    from agile_scope_member m join person pe on pe.id = m.person_id
                    where m.agile_scope_id = a.id and m.archived_at is null), '[]'::json) as developers,
          a.sprint_length_days as "sprintLengthDays", a.practices,
          exists (select 1 from sprint s join sprint_event e on e.sprint_id = s.id and e.kind = 'planning' and e.archived_at is null
                  where s.agile_scope_id = a.id and s.archived_at is null) as "sprintStarted",
          (select json_build_object('id', s.id, 'number', s.number, 'state', s.state) from sprint s
            where s.agile_scope_id = a.id and s.state in ('planning', 'active', 'review', 'retro') and s.archived_at is null
            limit 1) as "openSprint"
        from wbs_node w
        join agile_scope a on a.wbs_node_id = w.id and a.archived_at is null
        left join person po on po.id = a.product_owner_id
        left join person sm on sm.id = a.scrum_master_id
        left join task t on t.wbs_node_id = w.id and t.is_agile_block and t.archived_at is null and t.status <> 'cancelled'
        where w.project_id = ${projectId} and w.execution_mode = 'agile' and w.archived_at is null
          ${nodeId ? sql`and w.id = ${nodeId}` : sql``}
        order by w.code`,
  );
  const alerts = await tx.execute<{ scope: string; title: string } & Record<string, unknown>>(
    sql`select s.agile_scope_id as scope, al.title from alert al join sprint s on s.id = al.entity_id
        where al.rule_code = ${SPRINT_BEYOND_PACKAGE} and al.project_id = ${projectId} and al.resolved_at is null and al.archived_at is null
        order by s.number`,
  );
  return r.rows.map(({ poId, poName, smId, smName, practices, ...x }) => ({
    ...x,
    productOwner: poId ? { personId: poId, name: poName ?? "" } : null,
    scrumMaster: smId ? { personId: smId, name: smName ?? "" } : null,
    estimation: practices?.estimation ?? "points",
    warnings: alerts.rows.filter((al) => al.scope === x.scopeId).map((al) => ({ code: SPRINT_BEYOND_PACKAGE, message: al.title })),
  }));
}

export function listPackages(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    return selectPackages(tx, projectId);
  });
}

/**
 * PO, SM e Developers do pacote (pessoas já membros do projeto). PMO e Gerente
 * definem; depois da primeira sprint, trocar PO ou SM é ação do PMO, com motivo.
 */
export function setPackageTeam(db: Db, auth: AuthCtx, projectId: string, nodeId: string, input: PackageTeamInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradEditable(tx, auth, projectId, "define o time do pacote ágil", true);
    assertPlanningOpen(a);
    if (a.status !== "active") throw new RuleError(422, "VALIDATION", "O projeto não está ativo.", ["Projeto ativo"]);
    const scope = await activeScope(tx, nodeId);
    const node = await packageNode(tx, projectId, nodeId);
    if (!scope || node.mode !== "agile") throw notFound("Pacote ágil");
    const devsNow = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select person_id as id from agile_scope_member where agile_scope_id = ${scope.id} and archived_at is null`,
    );
    const po = input.productOwnerPersonId ?? scope.po;
    const sm = input.scrumMasterPersonId ?? scope.sm;
    const devs = [...new Set(input.developerPersonIds ?? devsNow.rows.map((d) => d.id))];
    const rolesChanged = (po !== scope.po && scope.po !== null) || (sm !== scope.sm && scope.sm !== null);
    const started = await sprintStarted(tx, scope.id);
    let reason: string | null = null;
    if (started && rolesChanged) {
      if (auth.role !== "pmo") {
        throw new RuleError(403, "NUC-01", "Depois da primeira sprint, só o PMO troca o PO ou o SM do pacote.", ["Perfil PMO"]);
      }
      reason = input.reason?.trim() ?? "";
      if (reason.length < CORRECTION_REASON_MIN) {
        throw new RuleError(422, "VALIDATION", "A troca precisa de um motivo.", [`Motivo com no mínimo ${CORRECTION_REASON_MIN} caracteres`]);
      }
    }
    if (po && sm && po === sm) {
      throw new RuleError(422, "SCR-01", "Product Owner e Scrum Master são pessoas diferentes.", ["Uma pessoa em cada papel"]);
    }
    if ((po && devs.includes(po)) || (sm && devs.includes(sm))) {
      throw new RuleError(422, "SCR-01", "Product Owner e Scrum Master não acumulam o papel de Developer.", [
        "Developers diferentes do Product Owner e do Scrum Master",
      ]);
    }
    const people = [...new Set([po, sm, ...devs].filter((x): x is string => !!x))];
    for (const id of people) await assertActivePerson(tx, id, "Pessoa do time do pacote");
    const members = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select distinct person_id as id from project_member
          where project_id = ${projectId} and archived_at is null and person_id = any(${pgUuidArray(people)}::uuid[])`,
    );
    const outside = people.filter((id) => !members.rows.some((m) => m.id === id));
    if (outside.length) {
      const names = await tx.execute<{ name: string } & Record<string, unknown>>(
        sql`select name from person where id = any(${pgUuidArray(outside)}::uuid[]) order by name`,
      );
      throw new RuleError(422, "VALIDATION", "O time do pacote é formado por membros do projeto.",
        names.rows.map((n) => `${n.name} como membro do projeto`),
      );
    }
    if (reason) await setAuditTag(tx, "method_action", reason);
    const practices = { ...((scope.practices ?? {}) as object), ...(input.estimation ? { estimation: input.estimation } : {}) };
    await tx.execute(
      sql`update agile_scope set product_owner_id = ${po}, scrum_master_id = ${sm},
            sprint_length_days = ${input.sprintLengthDays ?? scope.len}, practices = ${JSON.stringify(practices)}::jsonb
          where id = ${scope.id}`,
    );
    if (reason) await setAuditTag(tx, null, null);
    await tx.execute(
      sql`update agile_scope_member set archived_at = now()
          where agile_scope_id = ${scope.id} and archived_at is null and not (person_id = any(${pgUuidArray(devs)}::uuid[]))`,
    );
    for (const d of devs) {
      await tx.execute(
        sql`insert into agile_scope_member (agile_scope_id, person_id) select ${scope.id}, ${d}
            where not exists (select 1 from agile_scope_member
                              where agile_scope_id = ${scope.id} and person_id = ${d} and archived_at is null)`,
      );
    }
    await evaluatePackageTeamSize(tx, projectId, scope.id, node.name);
    return (await selectPackages(tx, projectId, nodeId))[0]!;
  });
}

/** §3.1 por escopo: o time do pacote acima de 10 pessoas gera alerta (não bloqueia). */
async function evaluatePackageTeamSize(tx: Tx, projectId: string, scopeId: string, pkg: string) {
  const r = await tx.execute<{ n: number; sm: string | null } & Record<string, unknown>>(
    sql`select count(distinct x.p)::int as n, (select scrum_master_id from agile_scope where id = ${scopeId}) as sm
        from (select product_owner_id as p from agile_scope where id = ${scopeId}
              union all select scrum_master_id from agile_scope where id = ${scopeId}
              union all select person_id from agile_scope_member where agile_scope_id = ${scopeId} and archived_at is null) x
        where x.p is not null`,
  );
  const { n, sm } = r.rows[0]!;
  if (n <= SCRUM_TEAM_SOFT_LIMIT) {
    await resolveAlert(tx, TEAM_SIZE, scopeId);
    return;
  }
  await raiseAlert(tx, {
    ruleCode: TEAM_SIZE, severity: "warning", entityType: "agile_scope", entityId: scopeId, projectId, ownerPersonId: sm,
    title: `O time do pacote "${pkg}" tem ${n} pessoas; o Scrum Guide recomenda até ${SCRUM_TEAM_SOFT_LIMIT}.`,
  });
}

/**
 * Tela de Membros no Híbrido: quem está no time de um pacote ágil não sai do
 * projeto pela alocação; primeiro sai do time do pacote.
 */
export async function assertNotInPackageTeam(tx: Tx, projectId: string, personId: string, memberId: string) {
  const other = await tx.execute(
    sql`select 1 from project_member where project_id = ${projectId} and person_id = ${personId}
          and archived_at is null and id <> ${memberId}`,
  );
  if (other.rows.length) return;
  const r = await tx.execute<{ name: string } & Record<string, unknown>>(
    sql`select distinct w.name from agile_scope a join wbs_node w on w.id = a.wbs_node_id
        where a.project_id = ${projectId} and a.archived_at is null
          and (a.product_owner_id = ${personId} or a.scrum_master_id = ${personId}
               or exists (select 1 from agile_scope_member m
                          where m.agile_scope_id = a.id and m.person_id = ${personId} and m.archived_at is null))
        order by w.name`,
  );
  if (r.rows.length) {
    throw new RuleError(422, "VALIDATION", "A pessoa está no time de um pacote ágil do projeto.", 
      r.rows.map((x) => `Tirar a pessoa do time do pacote "${x.name}"`),
    );
  }
}

// ---------------------------------------------------------------- HIB-02 e fase

interface ScopeCtx {
  scopeId: string;
  packageId: string | null;
  projectId: string;
  phase: string | null;
  poId: string | null;
  smId: string | null;
}

/** Sprints do pacote só na Execução (decisão do Igor) e com PO, SM e DoD (HIB-02). */
export async function assertPackageCanSprint(tx: Tx, a: ScopeCtx): Promise<void> {
  if (!a.packageId) return;
  if (a.phase !== "execution") {
    throw new RuleError(422, "TRD-04", "As sprints do pacote ágil começam na Execução, depois da baseline aprovada.", [
      "Baseline aprovada pelo patrocinador e projeto na Execução",
    ]);
  }
  const missing: string[] = [];
  if (!a.poId) missing.push("Product Owner do pacote");
  if (!a.smId) missing.push("Scrum Master do pacote");
  if (!(await currentDod(tx, a.scopeId))) missing.push("Definition of Done do pacote publicada");
  if (missing.length) {
    throw new RuleError(422, "HIB-02", "O pacote ágil precisa de PO, SM e Definition of Done antes da primeira sprint.", missing);
  }
}

// ---------------------------------------------------------------- HIB-03: avanço do pacote

/**
 * Recalcula a tarefa-bloco do pacote ágil: % = estimativa dos itens Feitos ÷
 * estimativa dos itens não descartados; em andamento desde a 1ª sprint;
 * concluída quando não resta item ativo e há ao menos um Feito.
 */
export async function syncAgileBlock(tx: Tx, a: { scopeId: string; packageId: string | null; projectId: string }): Promise<void> {
  if (!a.packageId) return;
  await lockSchedule(tx, a.projectId);
  const block = await blockTaskOf(tx, a.packageId);
  if (!block) return;
  const b = await tx.execute<
    { total: number; done: number; active: number; ndone: number; lastDone: string | null; started: string | null } & Record<string, unknown>
  >(
    sql`select coalesce(sum(estimate) filter (where status <> 'discarded'), 0)::float8 as total,
               coalesce(sum(estimate) filter (where status = 'done'), 0)::float8 as done,
               count(*) filter (where status not in ('done', 'discarded'))::int as active,
               count(*) filter (where status = 'done')::int as ndone,
               (max(done_at) filter (where status = 'done') at time zone
                  (select timezone from organization where id = app_org_id()))::date::text as "lastDone",
               (select min(least(s.start_date, e.held_on))::text from sprint s
                 join sprint_event e on e.sprint_id = s.id and e.kind = 'planning' and e.archived_at is null
                 where s.agile_scope_id = ${a.scopeId} and s.archived_at is null) as started
        from backlog_item where agile_scope_id = ${a.scopeId} and archived_at is null`,
  );
  const x = b.rows[0]!;
  const completed = x.started !== null && x.active === 0 && x.ndone > 0;
  const percent = completed ? 100 : x.total > 0 ? (x.done / x.total) * 100 : 0;
  const status = completed ? "completed" : x.started ? "in_progress" : "not_started";
  const today = await orgToday(tx);
  await tx.execute(
    sql`update task set percent_complete = ${percent.toFixed(4)}, status = ${status}, actual_start = ${x.started},
          actual_finish = ${completed ? x.lastDone : null},
          last_progress_on = case when percent_complete is distinct from ${percent.toFixed(4)}::numeric(5,2)
                                    or status::text is distinct from ${status} then ${today}::date else last_progress_on end
        where id = ${block}`,
  );
  if (await hasBaseline(tx, a.projectId)) await recomputeForecast(tx, a.projectId, today);
}

// ---------------------------------------------------------------- HIB-04

/**
 * Sprint (iniciada) que termina depois do término planejado do pacote na
 * baseline vigente: alerta ao Gerente, com sugestão de CR. Reavaliado ao
 * iniciar a sprint e a cada CR aprovada. Devolve os avisos de `sprintId`.
 */
export async function evaluateSprintsBeyondPackage(tx: Tx, projectId: string, sprintId?: string): Promise<RuleWarning[]> {
  const r = await tx.execute<
    { id: string; number: number; end: string; pkg: string; pf: string | null; mgr: string | null } & Record<string, unknown>
  >(
    sql`select s.id, s.number, s.end_date::text as "end", w.name as pkg, p.manager_person_id as mgr,
          (select bi.planned_finish::text from baseline_item bi join task t on t.id = bi.task_id
            where t.wbs_node_id = w.id and t.is_agile_block
              and bi.baseline_id = (select id from baseline where project_id = p.id order by version desc limit 1)
            order by bi.planned_finish desc limit 1) as pf
        from sprint s
        join agile_scope a on a.id = s.agile_scope_id and a.wbs_node_id is not null
        join wbs_node w on w.id = a.wbs_node_id
        join project p on p.id = a.project_id
        where a.project_id = ${projectId} and s.archived_at is null and s.state in ('active', 'review', 'retro', 'closed')`,
  );
  const warnings: RuleWarning[] = [];
  for (const s of r.rows) {
    if (s.pf && s.end > s.pf) {
      const title = `A Sprint ${s.number} do pacote "${s.pkg}" termina em ${brDate(s.end)}, depois do término planejado do pacote (${brDate(s.pf)}). Avalie uma change request.`;
      await raiseAlert(tx, {
        ruleCode: SPRINT_BEYOND_PACKAGE, severity: "warning", title, entityType: "sprint", entityId: s.id, projectId, ownerPersonId: s.mgr,
      });
      if (s.id === sprintId) warnings.push({ code: SPRINT_BEYOND_PACKAGE, message: title });
    } else {
      await resolveAlert(tx, SPRINT_BEYOND_PACKAGE, s.id);
    }
  }
  return warnings;
}

// ---------------------------------------------------------------- HIB-05

/** Itens ativos dos pacotes ágeis da entrega (o aceite é recusado com HIB-05). */
export async function agilePackageGaps(tx: Tx, deliverableId: string): Promise<string[]> {
  const r = await tx.execute<{ code: string; title: string; pkg: string } & Record<string, unknown>>(
    sql`select b.code, b.title, w.name as pkg from backlog_item b
        join agile_scope a on a.id = b.agile_scope_id and a.archived_at is null
        join wbs_node w on w.id = a.wbs_node_id
        where w.parent_id = ${deliverableId} and w.execution_mode = 'agile' and w.archived_at is null
          and b.archived_at is null and b.status not in ('done', 'discarded')
        order by w.code, b.rank`,
  );
  return r.rows.map((i) => `${i.code} ${i.title} (pacote ${i.pkg}): Feito ou descartado pelo PO`);
}
