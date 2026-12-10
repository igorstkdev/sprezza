// Projeto Tradicional — EAP, dicionário, cronograma e CPM (§4.3).
//   TRD-07 Datas respeitam dependências; o caminho crítico é recalculado a cada mudança.
//   TRD-08 Dependência circular é recusada.
//
// Decisões do Igor (04/12/2026):
//   - Datas só pelo CPM: o usuário digita duração (dias úteis) e dependências;
//     início/término planejados = cedo do CPM, ancorados no início do projeto.
//   - Horas e custo planejados se digitam na tarefa; o pacote mostra a soma.
//   - Marco aparece no dia do término da antecessora (lib/workdays.cpmDates).
//   - Na Iniciação nada daqui é editável (TRD-01, assertPlanningOpen).
//
// Escolhas de implementação (para revisão, docs/progresso.md):
//   - EAP estrita: Fase na raiz, Entrega sob Fase, Pacote sob Entrega (também
//     no banco, trigger wbs_node_parent). Código gerado pela posição (1.2.3).
//   - Nó só é arquivado vazio (sem filhos nem tarefas).
//   - Tarefa tem duração ≥ 1; marco tem duração 0.
//   - Lag negativo é aceito; nenhuma tarefa começa antes do dia 0.
import { sql } from "drizzle-orm";
import type {
  DependencyInput,
  TraditionalTaskInput,
  TraditionalTaskUpdate,
  WbsKind,
  WbsNodeInput,
  WbsNodeUpdate,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { computeCpm, type DependencyType } from "../lib/cpm.js";
import { RuleError, notFound } from "../lib/errors.js";
import { forecastFinish, forecastSchedule, type ForecastTask } from "../lib/forecast.js";
import { rankAfter, rankBetween } from "../lib/rank.js";
import { cpmDates, workdaySeries } from "../lib/workdays.js";
import { loadCalendar } from "./simple-rules-service.js";
import { assertPerson, rankFor } from "./task-service.js";
import { afterTaskWrite, taskSnapshot } from "./task-signals.js";
import { assertPlanningOpen, tradEditable, tradReadable } from "./traditional-service.js";

const ids = (list: readonly string[]) => sql.join(list.map((i) => sql`${i}::uuid`), sql`, `);

/** Escrita de EAP/cronograma: Gerente ou PMO, fora da Iniciação, serializada por projeto. */
async function planner(tx: Tx, auth: AuthCtx, projectId: string, what: string) {
  const a = await tradEditable(tx, auth, projectId, what);
  assertPlanningOpen(a);
  await lockSchedule(tx, projectId);
  await assertNoBaseline(tx, projectId);
  return a;
}

export async function lockSchedule(tx: Tx, projectId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`schedule:${projectId}`}))`);
}

export async function hasBaseline(tx: Tx, projectId: string): Promise<boolean> {
  const r = await tx.execute(sql`select 1 from baseline where project_id = ${projectId} limit 1`);
  return r.rows.length > 0;
}

/**
 * TRD-05: depois do G2 (baseline aprovada), escopo, datas e custo planejados
 * só mudam por change request aprovada (change-request-service.applyChangeOps).
 */
export async function assertNoBaseline(tx: Tx, projectId: string): Promise<void> {
  if (await hasBaseline(tx, projectId)) {
    throw new RuleError(
      422,
      "TRD-05",
      "Com a baseline aprovada, escopo, datas e custo planejados só mudam por change request aprovada.",
      ["Change request aprovada com essa mudança"],
    );
  }
}

// ====================================================================== EAP

export interface WbsNodeDto {
  id: string;
  parentId: string | null;
  kind: WbsKind;
  /** HIB-01 (fatia 7): pacote do Híbrido em execução ágil. */
  executionMode: "predictive" | "agile";
  code: string;
  name: string;
  rank: string;
  responsiblePersonId: string | null;
  responsibleName: string | null;
  acceptanceCriteria: string | null;
  dictionary: string | null;
  /** Soma das tarefas abaixo do nó (calculada). */
  plannedHours: string;
  plannedCost: string;
  taskCount: number;
  /** Fatia 5b — entrega: aberta, aceita (TRD-10) ou cancelada por CR (TRD-14); null nos outros tipos. */
  deliverableStatus: "open" | "accepted" | "cancelled" | null;
  acceptedAt: string | null;
  acceptedByName: string | null;
  cancelledAt: string | null;
  cancelledByCrCode: string | null;
  /** Quem tem o "A" do RACI na entrega (registra o aceite). */
  accountablePersonId: string | null;
  accountableName: string | null;
  /** TRD-10 (derivado, decisão do Igor 07/12/2026): pacote concluído = tarefas concluídas/canceladas + entrega aceita. */
  packageCompleted: boolean | null;
}

/** Nós em pré-ordem (pai antes dos filhos, irmãos pelo rank) com as somas das tarefas. */
async function selectWbs(tx: Tx, projectId: string): Promise<WbsNodeDto[]> {
  const r = await tx.execute<Omit<WbsNodeDto, "plannedHours" | "plannedCost" | "taskCount" | "packageCompleted"> & {
    hours: string; cost: string; n: number; open: number;
  } & Record<string, unknown>>(
    sql`select w.id, w.parent_id as "parentId", w.kind, w.execution_mode::text as "executionMode", w.code, w.name, w.rank,
          w.responsible_person_id as "responsiblePersonId", pe.name as "responsibleName",
          w.acceptance_criteria as "acceptanceCriteria", w.dictionary,
          coalesce(t.hours, 0)::text as hours, coalesce(t.cost, 0)::text as cost, coalesce(t.n, 0)::int as n,
          coalesce(t.open, 0)::int as open,
          case when w.kind <> 'deliverable' then null when w.accepted_at is not null then 'accepted'
               when w.cancelled_at is not null then 'cancelled' else 'open' end as "deliverableStatus",
          to_json(w.accepted_at) #>> '{}' as "acceptedAt", ap.name as "acceptedByName",
          to_json(w.cancelled_at) #>> '{}' as "cancelledAt", cr.code as "cancelledByCrCode",
          ra.person_id as "accountablePersonId", rp.name as "accountableName"
        from wbs_node w
        left join person pe on pe.id = w.responsible_person_id
        left join app_user au on au.id = w.accepted_by left join person ap on ap.id = au.person_id
        left join change_request cr on cr.id = w.cancelled_by_cr_id
        left join raci_assignment ra on ra.wbs_node_id = w.id and ra.letter = 'a' and ra.archived_at is null
        left join person rp on rp.id = ra.person_id
        left join (select wbs_node_id, sum(planned_hours) as hours, sum(planned_cost) as cost, count(*) as n,
                          count(*) filter (where status not in ('completed', 'cancelled')) as open
                     from task where project_id = ${projectId} and archived_at is null group by wbs_node_id) t
               on t.wbs_node_id = w.id
        where w.project_id = ${projectId} and w.archived_at is null`,
  );
  const byId = new Map(r.rows.map((n) => [n.id, n]));
  const children = new Map<string | null, typeof r.rows>();
  for (const n of r.rows) {
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  for (const list of children.values()) list.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
  const out: WbsNodeDto[] = [];
  // Soma de baixo para cima em numérico exato (centavos/centésimos como inteiros).
  const cents = (v: string) => Math.round(Number(v) * 100);
  function walk(parent: string | null): { h: number; c: number; n: number } {
    let h = 0, c = 0, n = 0;
    for (const node of children.get(parent) ?? []) {
      const idx = out.length;
      out.push(null as unknown as WbsNodeDto);
      const sub = walk(node.id);
      const nh = cents(node.hours) + sub.h;
      const nc = cents(node.cost) + sub.c;
      const nn = node.n + sub.n;
      const { hours: _h, cost: _c, n: _n, open, ...rest } = node;
      const packageCompleted =
        node.kind === "work_package" ? open === 0 && byId.get(node.parentId ?? "")?.deliverableStatus === "accepted" : null;
      out[idx] = {
        ...rest, plannedHours: (nh / 100).toFixed(2), plannedCost: (nc / 100).toFixed(2), taskCount: nn, packageCompleted,
      };
      h += nh; c += nc; n += nn;
    }
    return { h, c, n };
  }
  walk(null);
  return out;
}

/** Recalcula os códigos da EAP pela posição (1, 1.2, 1.2.3). */
async function renumber(tx: Tx, projectId: string): Promise<void> {
  const nodes = await selectWbs(tx, projectId);
  const codeOf = new Map<string, string>();
  const counter = new Map<string | null, number>();
  for (const n of nodes) {
    const i = (counter.get(n.parentId) ?? 0) + 1;
    counter.set(n.parentId, i);
    const code = n.parentId ? `${codeOf.get(n.parentId)}.${i}` : String(i);
    codeOf.set(n.id, code);
    if (code !== n.code) await tx.execute(sql`update wbs_node set code = ${code} where id = ${n.id}`);
  }
}

export function listWbs(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    return selectWbs(tx, projectId);
  });
}

const PARENT_KIND: Record<WbsKind, WbsKind | null> = { phase: null, deliverable: "phase", work_package: "deliverable" };
const HIERARCHY_MISSING: Record<WbsKind, string> = {
  phase: "Fase na raiz da EAP",
  deliverable: "Entrega dentro de uma Fase",
  work_package: "Pacote de trabalho dentro de uma Entrega",
};

async function getNode(tx: Tx, projectId: string, id: string) {
  const r = await tx.execute<{ id: string; kind: WbsKind; parentId: string | null } & Record<string, unknown>>(
    sql`select id, kind, parent_id as "parentId" from wbs_node
        where id = ${id} and project_id = ${projectId} and archived_at is null for update`,
  );
  if (!r.rows[0]) throw notFound("Item da EAP");
  return r.rows[0];
}

/** Rank entre irmãos: depois de `after` (undefined = no fim; null = primeiro). */
async function siblingRank(tx: Tx, projectId: string, parentId: string | null, after: string | null | undefined, exclude: string | null = null) {
  const siblings = sql`project_id = ${projectId} and archived_at is null and parent_id is not distinct from ${parentId}::uuid
                       and id is distinct from ${exclude}::uuid`;
  if (after === undefined) {
    const last = await tx.execute<{ rank: string | null } & Record<string, unknown>>(sql`select max(rank) as rank from wbs_node where ${siblings}`);
    return rankAfter(last.rows[0]?.rank ?? null);
  }
  let lower: string | null = null;
  if (after !== null) {
    const a = await tx.execute<{ rank: string } & Record<string, unknown>>(
      sql`select rank from wbs_node where id = ${after} and ${siblings}`,
    );
    if (!a.rows[0]) throw new RuleError(422, "VALIDATION", "Posição inválida.", ["Item de referência no mesmo nível"]);
    lower = a.rows[0].rank;
  }
  const next = await tx.execute<{ rank: string | null } & Record<string, unknown>>(
    lower === null
      ? sql`select min(rank) as rank from wbs_node where ${siblings}`
      : sql`select min(rank) as rank from wbs_node where ${siblings} and rank > ${lower}`,
  );
  return rankBetween(lower, next.rows[0]?.rank ?? null);
}

export function createWbsNode(db: Db, auth: AuthCtx, projectId: string, input: WbsNodeInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "monta a EAP");
    const id = await insertWbsNode(tx, projectId, input);
    return (await selectWbs(tx, projectId)).find((n) => n.id === id)!;
  });
}

/** Cria o nó (sem checar permissão nem fase: quem chama já checou). */
export async function insertWbsNode(tx: Tx, projectId: string, input: WbsNodeInput): Promise<string> {
  {
    const parentId = input.parentId ?? null;
    const want = PARENT_KIND[input.kind];
    if (want === null ? parentId !== null : parentId === null) {
      throw new RuleError(422, "VALIDATION", "Posição inválida na EAP.", [HIERARCHY_MISSING[input.kind]]);
    }
    if (parentId) {
      const parent = await getNode(tx, projectId, parentId);
      if (parent.kind !== want) {
        throw new RuleError(422, "VALIDATION", "Posição inválida na EAP.", [HIERARCHY_MISSING[input.kind]]);
      }
    }
    await assertPerson(tx, input.responsiblePersonId);
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into wbs_node (project_id, parent_id, kind, code, name, rank, responsible_person_id,
                                acceptance_criteria, dictionary)
          values (${projectId}, ${parentId}, ${input.kind}, '?', ${input.name},
                  ${await siblingRank(tx, projectId, parentId, input.afterNodeId)},
                  ${input.responsiblePersonId ?? null}, ${input.acceptanceCriteria ?? null}, ${input.dictionary ?? null})
          returning id`,
    );
    await renumber(tx, projectId);
    return r.rows[0]!.id;
  }
}

export function updateWbsNode(db: Db, auth: AuthCtx, projectId: string, id: string, input: WbsNodeUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita a EAP");
    await patchWbsNode(tx, projectId, id, input);
    return (await selectWbs(tx, projectId)).find((n) => n.id === id)!;
  });
}

export async function patchWbsNode(tx: Tx, projectId: string, id: string, input: WbsNodeUpdate): Promise<void> {
  {
    await getNode(tx, projectId, id);
    if (input.responsiblePersonId !== undefined) await assertPerson(tx, input.responsiblePersonId);
    const set: ReturnType<typeof sql>[] = [];
    const put = (col: string, v: unknown) => set.push(sql`${sql.identifier(col)} = ${v}`);
    if (input.name !== undefined) put("name", input.name);
    if (input.responsiblePersonId !== undefined) put("responsible_person_id", input.responsiblePersonId ?? null);
    if (input.acceptanceCriteria !== undefined) put("acceptance_criteria", input.acceptanceCriteria ?? null);
    if (input.dictionary !== undefined) put("dictionary", input.dictionary ?? null);
    if (set.length) await tx.execute(sql`update wbs_node set ${sql.join(set, sql`, `)} where id = ${id}`);
  }
}

/** Reordena entre irmãos (o nível não muda). */
export function moveWbsNode(db: Db, auth: AuthCtx, projectId: string, id: string, afterNodeId: string | null) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "reordena a EAP");
    const n = await getNode(tx, projectId, id);
    if (afterNodeId === id) throw new RuleError(422, "VALIDATION", "Posição inválida.", ["Outro item como referência"]);
    const rank = await siblingRank(tx, projectId, n.parentId, afterNodeId, id);
    await tx.execute(sql`update wbs_node set rank = ${rank} where id = ${id}`);
    await renumber(tx, projectId);
    return selectWbs(tx, projectId);
  });
}

/** NUC-08: exclusão lógica, só de nó vazio. */
export function archiveWbsNode(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita a EAP");
    await getNode(tx, projectId, id);
    const busy = await tx.execute<{ kids: number; tasks: number } & Record<string, unknown>>(
      sql`select (select count(*) from wbs_node where parent_id = ${id} and archived_at is null)::int as kids,
                 (select count(*) from task where wbs_node_id = ${id} and archived_at is null)::int as tasks`,
    );
    const b = busy.rows[0]!;
    if (b.kids || b.tasks) {
      throw new RuleError(422, "VALIDATION", "Só um item vazio sai da EAP.", [
        b.kids ? "Item sem itens abaixo dele" : "Pacote sem tarefas",
      ]);
    }
    await tx.execute(sql`update wbs_node set archived_at = now() where id = ${id}`);
    await renumber(tx, projectId);
    return selectWbs(tx, projectId);
  });
}

// ============================================================ cronograma e CPM

export interface ScheduleTaskDto {
  id: string;
  code: string;
  name: string;
  wbsNodeId: string;
  kind: "task" | "milestone";
  status: string;
  durationDays: number;
  responsiblePersonId: string | null;
  responsibleName: string | null;
  plannedHours: string | null;
  plannedCost: string | null;
  notes: string | null;
  rank: string;
  plannedStart: string | null;
  plannedFinish: string | null;
  earlyStart: number | null;
  earlyFinish: number | null;
  lateStart: number | null;
  lateFinish: number | null;
  totalFloat: number | null;
  isCritical: boolean;
  /** Fatia 5a: realizado e previsão. */
  actualStart: string | null;
  actualFinish: string | null;
  percentComplete: string | null;
  forecastStart: string | null;
  forecastFinish: string | null;
  reworkOfTaskId: string | null;
  /** HIB-06: tarefa-bloco do pacote ágil (avanço pela HIB-03). */
  isAgileBlock: boolean;
  /** Está em alguma baseline aprovada. */
  baselined: boolean;
  /** COR-04: item baselinado corrigido por correção de registro. */
  corrected: boolean;
  correctionAuditId: string | null;
}

export interface ScheduleDependencyDto {
  id: string;
  predecessorId: string;
  successorId: string;
  type: DependencyType;
  lagDays: number;
}

export interface ScheduleDto {
  projectStart: string | null;
  /** Término previsto: maior término planejado. */
  projectFinish: string | null;
  /** Duração do projeto em dias úteis. */
  projectDuration: number;
  /** Tarefas críticas por início cedo. */
  criticalPath: string[];
  /** Fatia 5a: término previsto pelo CPM de previsão (só com baseline). */
  forecastFinish: string | null;
  /** Há baseline aprovada: o plano só muda por CR (TRD-05). */
  baselined: boolean;
  tasks: ScheduleTaskDto[];
  dependencies: ScheduleDependencyDto[];
}

/**
 * Grafo do CPM. Decisão do Igor (04/12/2026, promoção): tarefas concluídas e
 * canceladas ficam fora do CPM e guardam as próprias datas; as dependências
 * que as citam não empurram ninguém (as `dependencies` voltam todas, para exibir).
 */
async function loadGraph(tx: Tx, projectId: string) {
  // Fatia 5a: com baseline, as concluídas voltam ao CPM do plano (o plano não
  // depende do realizado). Antes dela, só a promoção (SIM-05) traz concluídas.
  const withCompleted = await hasBaseline(tx, projectId);
  const t = await tx.execute<{ id: string; name: string; duration: number } & Record<string, unknown>>(
    sql`select id, name, coalesce(duration_days, 0)::float8 as duration from task
        where project_id = ${projectId} and archived_at is null
          and status ${withCompleted ? sql`<> 'cancelled'` : sql`not in ('completed', 'cancelled')`}
        order by rank`,
  );
  const d = await tx.execute<ScheduleDependencyDto & Record<string, unknown>>(
    sql`select d.id, d.predecessor_id as "predecessorId", d.successor_id as "successorId", d.type, d.lag_days as "lagDays"
        from task_dependency d
        join task p on p.id = d.predecessor_id and p.archived_at is null
        join task s on s.id = d.successor_id and s.archived_at is null
        where s.project_id = ${projectId} and d.archived_at is null`,
  );
  return { tasks: t.rows, deps: d.rows };
}

/**
 * TRD-07: roda o CPM do projeto e grava `cpm_result` e as datas planejadas.
 * TRD-08: com ciclo, recusa — a transação desfaz a escrita que o criou.
 */
export async function recomputeCpm(tx: Tx, projectId: string): Promise<{ criticalPath: string[]; projectDuration: number }> {
  const { tasks, deps } = await loadGraph(tx, projectId);
  const out = computeCpm(
    tasks.map((t) => ({ id: t.id, duration: Math.round(t.duration) })),
    deps.map((d) => ({ predecessor: d.predecessorId, successor: d.successorId, type: d.type, lag: d.lagDays })),
  );
  if (!out.ok) {
    const name = new Map(tasks.map((t) => [t.id, t.name]));
    const path = [...out.cycle, out.cycle[0]!].map((id) => `"${name.get(id)}"`).join(" → ");
    throw new RuleError(422, "TRD-08", "Essa dependência formaria um ciclo.", [`Dependências sem ciclo: ${path}`]);
  }
  if (!tasks.length) return { criticalPath: [], projectDuration: 0 };
  const p = await tx.execute<{ start: string } & Record<string, unknown>>(
    sql`select start_date::text as start from project where id = ${projectId}`,
  );
  const start = p.rows[0]?.start;
  if (!start) {
    throw new RuleError(422, "VALIDATION", "O cronograma precisa da data de início do projeto.", ["Data de início do projeto"]);
  }
  const series = workdaySeries(start, out.projectDuration + 1, await loadCalendar(tx));
  for (const [id, r] of out.results) {
    const { start: ps, finish: pf } = cpmDates(r.earlyStart, r.earlyFinish, series);
    await tx.execute(
      sql`update task set planned_start = ${ps}, planned_finish = ${pf}
          where id = ${id} and (planned_start is distinct from ${ps}::date or planned_finish is distinct from ${pf}::date)`,
    );
    await tx.execute(
      sql`insert into cpm_result (task_id, early_start, early_finish, late_start, late_finish, total_float, is_critical, computed_at)
          values (${id}, ${r.earlyStart}, ${r.earlyFinish}, ${r.lateStart}, ${r.lateFinish}, ${r.totalFloat}, ${r.critical}, now())
          on conflict (task_id) do update set early_start = excluded.early_start, early_finish = excluded.early_finish,
            late_start = excluded.late_start, late_finish = excluded.late_finish, total_float = excluded.total_float,
            is_critical = excluded.is_critical, computed_at = excluded.computed_at`,
    );
  }
  return { criticalPath: out.criticalPath, projectDuration: out.projectDuration };
}

async function selectSchedule(tx: Tx, projectId: string): Promise<ScheduleDto> {
  const t = await tx.execute<ScheduleTaskDto & Record<string, unknown>>(
    sql`select t.id, t.code, t.name, t.wbs_node_id as "wbsNodeId", t.kind, t.status,
          coalesce(t.duration_days, 0)::int as "durationDays",
          t.responsible_person_id as "responsiblePersonId", pe.name as "responsibleName",
          t.planned_hours::text as "plannedHours", t.planned_cost::text as "plannedCost", t.notes, t.rank,
          t.planned_start::text as "plannedStart", t.planned_finish::text as "plannedFinish",
          c.early_start as "earlyStart", c.early_finish as "earlyFinish", c.late_start as "lateStart",
          c.late_finish as "lateFinish", c.total_float as "totalFloat", coalesce(c.is_critical, false) as "isCritical",
          t.actual_start::text as "actualStart", t.actual_finish::text as "actualFinish",
          t.percent_complete::text as "percentComplete",
          c.forecast_start::text as "forecastStart", c.forecast_finish::text as "forecastFinish",
          t.rework_of_task_id as "reworkOfTaskId", t.is_agile_block as "isAgileBlock",
          exists (select 1 from baseline_item bi where bi.task_id = t.id) as baselined,
          cor.id as "correctionAuditId"
        from task t
        left join person pe on pe.id = t.responsible_person_id
        left join cpm_result c on c.task_id = t.id
        left join lateral (select a.id::text as id from audit_log a
                            where a.entity_type = 'task' and a.entity_id = t.id and a.action = 'correction'
                            order by a.id desc limit 1) cor on true
        where t.project_id = ${projectId} and t.archived_at is null
        order by t.rank`,
  );
  const { deps } = await loadGraph(tx, projectId);
  const p = await tx.execute<{ start: string | null } & Record<string, unknown>>(
    sql`select start_date::text as start from project where id = ${projectId}`,
  );
  // COR-04: a marca "corrigido" vale para item baselinado.
  const tasks = t.rows.map((x) => {
    const corrected = x.baselined && x.correctionAuditId !== null;
    return { ...x, corrected, correctionAuditId: corrected ? x.correctionAuditId : null };
  });
  const live = tasks.filter((x) => x.status !== "cancelled");
  const finish = live.reduce<string | null>((m, x) => (x.plannedFinish && (!m || x.plannedFinish > m) ? x.plannedFinish : m), null);
  const forecast = live.reduce<string | null>((m, x) => (x.forecastFinish && (!m || x.forecastFinish > m) ? x.forecastFinish : m), null);
  const duration = live.reduce((m, x) => Math.max(m, x.earlyFinish ?? 0), 0);
  const criticalPath = live
    .filter((x) => x.isCritical)
    .sort((a, b) => (a.earlyStart ?? 0) - (b.earlyStart ?? 0) || (a.earlyFinish ?? 0) - (b.earlyFinish ?? 0))
    .map((x) => x.id);
  return {
    projectStart: p.rows[0]?.start ?? null,
    projectFinish: finish,
    projectDuration: duration,
    criticalPath,
    forecastFinish: forecast,
    baselined: await hasBaseline(tx, projectId),
    tasks,
    dependencies: deps,
  };
}

/**
 * Fatia 5a: CPM de previsão (datas reais + avanço) gravado em
 * cpm_result.forecast_*. Só com baseline; roda a cada avanço, CR aplicada e na
 * varredura diária (hoje muda).
 */
export async function recomputeForecast(tx: Tx, projectId: string, today: string): Promise<string | null> {
  if (!(await hasBaseline(tx, projectId))) return null;
  const t = await tx.execute<{
    id: string; duration: number; status: ForecastTask["status"]; actualStart: string | null; actualFinish: string | null; percent: number;
  } & Record<string, unknown>>(
    sql`select id, coalesce(duration_days, 0)::float8 as duration, status::text as status,
          actual_start::text as "actualStart", actual_finish::text as "actualFinish",
          coalesce(percent_complete, 0)::float8 as percent
        from task where project_id = ${projectId} and archived_at is null order by rank`,
  );
  const { deps } = await loadGraph(tx, projectId);
  const p = await tx.execute<{ start: string } & Record<string, unknown>>(
    sql`select start_date::text as start from project where id = ${projectId}`,
  );
  const dates = forecastSchedule(
    t.rows,
    deps.map((d) => ({ predecessor: d.predecessorId, successor: d.successorId, type: d.type, lag: d.lagDays })),
    { projectStart: p.rows[0]!.start, today, cal: await loadCalendar(tx) },
  );
  for (const [id, d] of dates) {
    await tx.execute(
      sql`update cpm_result set forecast_start = ${d.start}, forecast_finish = ${d.finish}
          where task_id = ${id} and (forecast_start is distinct from ${d.start}::date or forecast_finish is distinct from ${d.finish}::date)`,
    );
  }
  return forecastFinish(dates);
}

/** Recalcula e devolve o cronograma (ordem do caminho crítico vinda do CPM). */
async function recomputeAndSelect(tx: Tx, projectId: string): Promise<ScheduleDto> {
  const r = await recomputeCpm(tx, projectId);
  const s = await selectSchedule(tx, projectId);
  return { ...s, criticalPath: r.criticalPath, projectDuration: r.projectDuration };
}

export function getSchedule(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    const s = await selectSchedule(tx, projectId);
    // A ordem do caminho crítico segue a ordem topológica do CPM.
    const { tasks, deps } = await loadGraph(tx, projectId);
    const out = computeCpm(
      tasks.map((t) => ({ id: t.id, duration: Math.round(t.duration) })),
      deps.map((d) => ({ predecessor: d.predecessorId, successor: d.successorId, type: d.type, lag: d.lagDays })),
    );
    return out.ok ? { ...s, criticalPath: out.criticalPath } : s;
  });
}

// ---------------------------------------------------------------- tarefas

async function assertPackage(tx: Tx, projectId: string, wbsNodeId: string, agileBlock = false) {
  const r = await tx.execute<{ kind: WbsKind; mode: string; name: string } & Record<string, unknown>>(
    sql`select kind, execution_mode::text as mode, name from wbs_node
        where id = ${wbsNodeId} and project_id = ${projectId} and archived_at is null`,
  );
  if (r.rows[0]?.kind !== "work_package") {
    throw new RuleError(422, "VALIDATION", "No Tradicional a tarefa fica dentro de um pacote de trabalho.", [
      "Pacote de trabalho da EAP",
    ]);
  }
  // HIB-06: o pacote ágil entra no CPM como bloco; o trabalho dele são os itens do backlog.
  if (r.rows[0].mode === "agile" && !agileBlock) {
    throw new RuleError(422, "HIB-06", "O pacote ágil não recebe tarefas: o trabalho dele é o Product Backlog do pacote.", [
      `Pacote preditivo (o pacote "${r.rows[0].name}" é de execução ágil)`,
    ]);
  }
}

/** HIB-06: a tarefa-bloco só muda de pacote ou sai junto com o modo de execução. */
async function assertNotBlock(tx: Tx, id: string) {
  const r = await tx.execute<{ b: boolean } & Record<string, unknown>>(sql`select is_agile_block as b from task where id = ${id}`);
  if (r.rows[0]?.b) {
    throw new RuleError(422, "HIB-06", "A tarefa-bloco representa o pacote ágil no cronograma.", [
      "Mudar o pacote para execução preditiva (antes do G2) ou por change request",
    ]);
  }
}

function assertDuration(kind: "task" | "milestone", duration: number) {
  if (kind === "milestone" ? duration !== 0 : duration < 1) {
    throw new RuleError(422, "VALIDATION", "Duração inválida.", [
      kind === "milestone" ? "Marco com duração 0" : "Duração de ao menos 1 dia útil",
    ]);
  }
}

export async function getTask(tx: Tx, projectId: string, id: string) {
  const r = await tx.execute<{ id: string; kind: "task" | "milestone" } & Record<string, unknown>>(
    sql`select id, kind from task where id = ${id} and project_id = ${projectId} and archived_at is null for update`,
  );
  if (!r.rows[0]) throw notFound("Tarefa");
  return r.rows[0];
}

async function nextCode(tx: Tx, projectId: string): Promise<string> {
  const r = await tx.execute<{ n: number } & Record<string, unknown>>(
    sql`select coalesce(max(code::int), 0)::int + 1 as n from task where project_id = ${projectId} and code ~ '^[0-9]{1,9}$'`,
  );
  return String(r.rows[0]!.n);
}

export function createScheduleTask(db: Db, auth: AuthCtx, projectId: string, input: TraditionalTaskInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita o cronograma");
    const taskId = await insertTask(tx, projectId, input);
    await afterTaskWrite(tx, projectId, taskId, null);
    return { taskId, schedule: await recomputeAndSelect(tx, projectId) };
  });
}

/** Cria a tarefa (quem chama já checou permissão e fase; o CPM roda depois). */
export async function insertTask(
  tx: Tx,
  projectId: string,
  input: TraditionalTaskInput & { reworkOfTaskId?: string | null | undefined; agileBlock?: boolean },
): Promise<string> {
  await assertPackage(tx, projectId, input.wbsNodeId, input.agileBlock ?? false);
  assertDuration(input.kind, input.durationDays);
  await assertPerson(tx, input.responsiblePersonId);
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`insert into task (project_id, wbs_node_id, code, name, kind, status, responsible_person_id, duration_days,
                          planned_hours, planned_cost, notes, rank, rework_of_task_id, is_agile_block)
        values (${projectId}, ${input.wbsNodeId}, ${await nextCode(tx, projectId)}, ${input.name}, ${input.kind},
                'not_started', ${input.responsiblePersonId ?? null}, ${input.durationDays},
                ${input.plannedHours ?? null}, ${input.plannedCost ?? null}, ${input.notes ?? null},
                ${await rankFor(tx, projectId, input.afterTaskId)}, ${input.reworkOfTaskId ?? null}, ${input.agileBlock ?? false})
        returning id`,
  );
  return r.rows[0]!.id;
}

export function updateScheduleTask(db: Db, auth: AuthCtx, projectId: string, id: string, input: TraditionalTaskUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita o cronograma");
    const before = await taskSnapshot(tx, id);
    await patchTask(tx, projectId, id, input);
    await afterTaskWrite(tx, projectId, id, before);
    return { taskId: id, schedule: await recomputeAndSelect(tx, projectId) };
  });
}

export async function patchTask(tx: Tx, projectId: string, id: string, input: TraditionalTaskUpdate): Promise<void> {
  {
    const cur = await getTask(tx, projectId, id);
    if (input.wbsNodeId !== undefined) {
      await assertNotBlock(tx, id);
      await assertPackage(tx, projectId, input.wbsNodeId);
    }
    if (input.durationDays !== undefined) assertDuration(cur.kind, input.durationDays);
    if (input.responsiblePersonId !== undefined) await assertPerson(tx, input.responsiblePersonId);
    const set: ReturnType<typeof sql>[] = [];
    const put = (col: string, v: unknown) => set.push(sql`${sql.identifier(col)} = ${v}`);
    if (input.wbsNodeId !== undefined) put("wbs_node_id", input.wbsNodeId);
    if (input.name !== undefined) put("name", input.name);
    if (input.durationDays !== undefined) put("duration_days", input.durationDays);
    if (input.responsiblePersonId !== undefined) put("responsible_person_id", input.responsiblePersonId ?? null);
    if (input.plannedHours !== undefined) put("planned_hours", input.plannedHours ?? null);
    if (input.plannedCost !== undefined) put("planned_cost", input.plannedCost ?? null);
    if (input.notes !== undefined) put("notes", input.notes ?? null);
    if (set.length) await tx.execute(sql`update task set ${sql.join(set, sql`, `)} where id = ${id}`);
  }
}

export function moveScheduleTask(db: Db, auth: AuthCtx, projectId: string, id: string, afterTaskId: string | null) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita o cronograma");
    await getTask(tx, projectId, id);
    if (afterTaskId === id) throw new RuleError(422, "VALIDATION", "Posição inválida.", ["Outra tarefa como referência"]);
    await tx.execute(sql`update task set rank = ${await rankFor(tx, projectId, afterTaskId, id)} where id = ${id}`);
    return { taskId: id, schedule: await recomputeAndSelect(tx, projectId) };
  });
}

/** NUC-08: exclusão lógica; as dependências da tarefa saem junto. */
export function archiveScheduleTask(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita o cronograma");
    await getTask(tx, projectId, id);
    await assertNotBlock(tx, id);
    await tx.execute(sql`update task set archived_at = now() where id = ${id}`);
    await tx.execute(
      sql`update task_dependency set archived_at = now()
          where (predecessor_id = ${id} or successor_id = ${id}) and archived_at is null`,
    );
    return { taskId: id, schedule: await recomputeAndSelect(tx, projectId) };
  });
}

// ---------------------------------------------------------------- dependências

export function createDependency(db: Db, auth: AuthCtx, projectId: string, input: DependencyInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita o cronograma");
    const dependencyId = await insertDependency(tx, projectId, input);
    // TRD-08: o CPM detecta o ciclo e recusa; a transação desfaz o insert.
    return { dependencyId, schedule: await recomputeAndSelect(tx, projectId) };
  });
}

export async function insertDependency(tx: Tx, projectId: string, input: DependencyInput): Promise<string> {
  {
    if (input.predecessorId === input.successorId) {
      throw new RuleError(422, "TRD-08", "Uma tarefa não pode depender de si mesma.", ["Dependência entre tarefas diferentes"]);
    }
    const ok = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int as n from task where project_id = ${projectId} and archived_at is null
            and id in (${ids([input.predecessorId, input.successorId])})`,
    );
    if (ok.rows[0]!.n !== 2) {
      throw new RuleError(422, "VALIDATION", "Tarefa inválida.", ["Tarefas do mesmo projeto"]);
    }
    const dup = await tx.execute(
      sql`select 1 from task_dependency where predecessor_id = ${input.predecessorId}
            and successor_id = ${input.successorId} and archived_at is null`,
    );
    if (dup.rows.length) {
      throw new RuleError(409, "VALIDATION", "Essas tarefas já têm uma dependência.", [
        "Uma só dependência por par de tarefas (edite o tipo ou a defasagem da existente)",
      ]);
    }
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into task_dependency (predecessor_id, successor_id, type, lag_days)
          values (${input.predecessorId}, ${input.successorId}, ${input.type}, ${input.lagDays})
          returning id`,
    );
    return r.rows[0]!.id;
  }
}

export async function getDependency(tx: Tx, projectId: string, id: string): Promise<{ id: string; successorId: string }> {
  const r = await tx.execute<{ id: string; successorId: string } & Record<string, unknown>>(
    sql`select d.id, d.successor_id as "successorId" from task_dependency d join task s on s.id = d.successor_id
        where d.id = ${id} and s.project_id = ${projectId} and d.archived_at is null for update of d`,
  );
  if (!r.rows[0]) throw notFound("Dependência");
  return r.rows[0];
}

export function updateDependency(
  db: Db,
  auth: AuthCtx,
  projectId: string,
  id: string,
  input: { type?: DependencyType | undefined; lagDays?: number | undefined },
) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita o cronograma");
    await getDependency(tx, projectId, id);
    const set: ReturnType<typeof sql>[] = [];
    if (input.type !== undefined) set.push(sql`type = ${input.type}`);
    if (input.lagDays !== undefined) set.push(sql`lag_days = ${input.lagDays}`);
    if (set.length) await tx.execute(sql`update task_dependency set ${sql.join(set, sql`, `)} where id = ${id}`);
    return { dependencyId: id, schedule: await recomputeAndSelect(tx, projectId) };
  });
}

export function archiveDependency(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await planner(tx, auth, projectId, "edita o cronograma");
    await getDependency(tx, projectId, id);
    await tx.execute(sql`update task_dependency set archived_at = now() where id = ${id}`);
    return { dependencyId: id, schedule: await recomputeAndSelect(tx, projectId) };
  });
}

export { selectWbs, renumber, siblingRank, selectSchedule, loadGraph };
