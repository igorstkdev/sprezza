// Tarefas do Projeto Simples (§6.1): grade editável, dependência "depois de",
// status configuráveis. Regras:
//   SIM-01 término não pode ser anterior ao início (bloqueio);
//   SIM-02 tarefa com dependência é empurrada quando a antecessora atrasa;
//   SIM-03 e SIM-04 reavaliados a cada escrita (simple-rules-service).
//
// Decisões do Igor (04/12/2026):
//   - SIM-02 em dias úteis (work_calendar + holiday): a sucessora começa no dia
//     útil seguinte ao término da antecessora, mantém a duração em dias úteis e
//     passa o empurrão adiante. Só para frente: se A adiantar, B não volta.
//   - Várias antecessoras, só fim-início sem defasagem; vale a que termina por
//     último; ciclo é recusado.
//   - PMO e Responsável do projeto editam tudo; Membro cria e edita tarefas;
//     Leitor só consulta; Admin só com papel no projeto.
//
// Escolhas de implementação (para revisão, docs/progresso.md):
//   - A restrição vale em toda escrita: criar B "depois de A" com início antes
//     do término de A, ou editar o início de B para antes, também ajusta B.
//   - Sucessora concluída ou cancelada não é movida; antecessora cancelada não
//     empurra ninguém.
//   - Datas são opcionais; tarefa sem início não é empurrada.
//   - Só empurra quando a sucessora começa em ou antes do término da antecessora.
import { sql } from "drizzle-orm";
import { type TaskInput, type TaskStatus, type TaskUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { isPmo, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { rankAfter, rankBetween } from "../lib/rank.js";
import { countWorkdays, finishAfter, nextWorkday, type WorkCalendar } from "../lib/workdays.js";
import { assertVisible, projectAccess, type ProjectAccess } from "./project-service.js";
import { evaluateOverdue, loadCalendar, orgToday, recomputeSimpleHealth } from "./simple-rules-service.js";
import { afterTaskWrite, taskSnapshot } from "./task-signals.js";

export interface TaskDto {
  id: string;
  projectId: string;
  code: string;
  name: string;
  groupName: string | null;
  responsiblePersonId: string | null;
  responsibleName: string | null;
  plannedStart: string | null;
  plannedFinish: string | null;
  simpleStatusId: string | null;
  statusName: string | null;
  status: TaskStatus;
  percentComplete: string | null;
  notes: string | null;
  rank: string;
  predecessorIds: string[];
  overdue: boolean;
}

// ---------------------------------------------------------------- acesso

/** Leitura: quem vê o projeto (USR-05). */
async function readable(tx: Tx, auth: AuthCtx, projectId: string): Promise<ProjectAccess> {
  const a = await projectAccess(tx, auth, projectId);
  assertVisible(a);
  return a;
}

/** Escrita de tarefa: PMO ou qualquer membro do projeto; Leitor nunca (§2.6). */
export async function writable(tx: Tx, auth: AuthCtx, projectId: string): Promise<ProjectAccess> {
  const a = await projectAccess(tx, auth, projectId);
  if (auth.role === "viewer") {
    assertVisible(a);
    throw new RuleError(403, "NUC-01", "O perfil Leitor só consulta.", ["Perfil que trabalha no projeto"]);
  }
  if (!(isPmo(auth) && a.visible) && !a.member) {
    throw new RuleError(403, "USR-05", "Só os membros do projeto editam as tarefas.", ["Ser membro do projeto"]);
  }
  assertSimple(a);
  // Serializa escritas de tarefas do projeto: código sequencial e empurrões em cascata.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`task:${projectId}`}))`);
  return a;
}

function assertSimple(a: ProjectAccess) {
  if (a.type !== "simple") {
    throw new RuleError(422, "VALIDATION", "Esta grade de tarefas é do projeto Simples.", ["Projeto do tipo Simples"]);
  }
}

// ---------------------------------------------------------------- leitura

async function selectTasks(tx: Tx, projectId: string, today: string, ids?: readonly string[]): Promise<TaskDto[]> {
  const only = ids ? sql`and t.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``;
  if (ids && !ids.length) return [];
  const r = await tx.execute<TaskDto & Record<string, unknown>>(
    sql`select t.id, t.project_id as "projectId", t.code, t.name, t.group_name as "groupName",
          t.responsible_person_id as "responsiblePersonId", pe.name as "responsibleName",
          t.planned_start::text as "plannedStart", t.planned_finish::text as "plannedFinish",
          t.simple_status_id as "simpleStatusId", st.name as "statusName", t.status,
          t.percent_complete::text as "percentComplete", t.notes, t.rank,
          coalesce((select array_agg(d.predecessor_id order by pr.rank)
                      from task_dependency d join task pr on pr.id = d.predecessor_id
                     where d.successor_id = t.id and d.archived_at is null and pr.archived_at is null),
                   '{}') as "predecessorIds",
          (t.planned_finish is not null and t.planned_finish < ${today}::date
            and t.status not in ('completed', 'cancelled')) as overdue
        from task t
        left join person pe on pe.id = t.responsible_person_id
        left join simple_task_status st on st.id = t.simple_status_id
        where t.project_id = ${projectId} and t.archived_at is null ${only}
        order by t.rank`,
  );
  return r.rows;
}

export function listTasks(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await readable(tx, auth, projectId);
    return selectTasks(tx, projectId, await orgToday(tx));
  });
}

async function getTask(tx: Tx, projectId: string, id: string) {
  const r = await tx.execute<
    { id: string; plannedStart: string | null; plannedFinish: string | null; simpleStatusId: string | null } & Record<string, unknown>
  >(
    sql`select id, planned_start::text as "plannedStart", planned_finish::text as "plannedFinish",
          simple_status_id as "simpleStatusId"
        from task where id = ${id} and project_id = ${projectId} and archived_at is null for update`,
  );
  if (!r.rows[0]) throw notFound("Tarefa");
  return r.rows[0];
}

// ---------------------------------------------------------------- validações

export const SIM01_MISSING = "Término em ou após o início";

/** SIM-01. */
export function assertRange(start: string | null | undefined, finish: string | null | undefined) {
  if (start && finish && finish < start) {
    throw new RuleError(422, "SIM-01", "O término não pode ser anterior ao início.", [SIM01_MISSING]);
  }
}

async function resolveStatus(tx: Tx, id: string | undefined): Promise<{ id: string; category: TaskStatus }> {
  const r = await tx.execute<{ id: string; category: TaskStatus } & Record<string, unknown>>(
    id
      ? sql`select id, category from simple_task_status where id = ${id} and archived_at is null`
      : sql`select id, category from simple_task_status where is_default and archived_at is null`,
  );
  if (!r.rows[0]) throw new RuleError(422, "VALIDATION", "Status inválido.", ["Status ativo da organização"]);
  return r.rows[0];
}

export async function assertPerson(tx: Tx, personId: string | null | undefined) {
  if (!personId) return;
  const r = await tx.execute(sql`select 1 from person where id = ${personId} and archived_at is null`);
  if (!r.rows.length) throw new RuleError(422, "VALIDATION", "Responsável inválido.", ["Responsável cadastrado em Pessoas"]);
}

/**
 * Grava as antecessoras de `taskId` (substitui as atuais). Recusa tarefa de
 * outro projeto e ciclo (SIM-02: sem ciclo não há como empurrar).
 */
export async function setPredecessors(tx: Tx, projectId: string, taskId: string, ids: readonly string[]) {
  const unique = [...new Set(ids)];
  if (unique.includes(taskId)) {
    throw new RuleError(422, "SIM-02", "Uma tarefa não pode depender de si mesma.", ["Dependência sem ciclo"]);
  }
  if (unique.length) {
    const ok = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int as n from task where project_id = ${projectId} and archived_at is null
            and id in (${sql.join(unique.map((i) => sql`${i}::uuid`), sql`, `)})`,
    );
    if (ok.rows[0]!.n !== unique.length) {
      throw new RuleError(422, "VALIDATION", "Antecessora inválida.", ["Antecessoras do mesmo projeto"]);
    }
    // Ciclo: alguma antecessora já vem depois de taskId (descendente dela).
    const loop = await tx.execute<{ name: string } & Record<string, unknown>>(
      sql`with recursive down(id) as (
            select d.successor_id from task_dependency d where d.predecessor_id = ${taskId} and d.archived_at is null
            union
            select d.successor_id from task_dependency d join down on d.predecessor_id = down.id where d.archived_at is null
          )
          select t.name from down join task t on t.id = down.id
          where down.id in (${sql.join(unique.map((i) => sql`${i}::uuid`), sql`, `)}) limit 1`,
    );
    if (loop.rows[0]) {
      throw new RuleError(422, "SIM-02", "Essa dependência formaria um ciclo.", [
        `Dependência sem ciclo ("${loop.rows[0].name}" já vem depois desta tarefa)`,
      ]);
    }
  }
  await tx.execute(
    sql`update task_dependency set archived_at = now()
        where successor_id = ${taskId} and archived_at is null
          ${unique.length ? sql`and predecessor_id not in (${sql.join(unique.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``}`,
  );
  for (const p of unique) {
    await tx.execute(
      sql`insert into task_dependency (predecessor_id, successor_id, type, lag_days)
          select ${p}, ${taskId}, 'fs', 0
          where not exists (select 1 from task_dependency
                             where predecessor_id = ${p} and successor_id = ${taskId} and archived_at is null)`,
    );
  }
}

// ---------------------------------------------------------------- SIM-02

interface Node {
  id: string;
  start: string | null;
  finish: string | null;
  status: TaskStatus;
  preds: string[];
  succs: string[];
}

/**
 * SIM-02: garante que cada tarefa alcançada a partir de `seeds` comece depois
 * do término de todas as antecessoras. Move só para frente e em cascata.
 * Devolve os ids das tarefas movidas.
 */
export async function enforceDependencies(
  tx: Tx,
  projectId: string,
  seeds: readonly string[],
  cal?: WorkCalendar,
): Promise<string[]> {
  const rows = await tx.execute<
    { id: string; start: string | null; finish: string | null; status: TaskStatus } & Record<string, unknown>
  >(
    sql`select id, planned_start::text as start, planned_finish::text as finish, status
        from task where project_id = ${projectId} and archived_at is null`,
  );
  const nodes = new Map<string, Node>();
  for (const r of rows.rows) nodes.set(r.id, { ...r, preds: [], succs: [] });
  const deps = await tx.execute<{ p: string; s: string } & Record<string, unknown>>(
    sql`select d.predecessor_id as p, d.successor_id as s from task_dependency d
        join task t on t.id = d.successor_id
        where t.project_id = ${projectId} and d.archived_at is null`,
  );
  for (const d of deps.rows) {
    const p = nodes.get(d.p);
    const s = nodes.get(d.s);
    if (!p || !s) continue;
    p.succs.push(s.id);
    s.preds.push(p.id);
  }
  const calendar = cal ?? (await loadCalendar(tx));
  const moved = new Set<string>();
  const queue = [...seeds];
  let guard = 0;
  while (queue.length) {
    if (++guard > 100_000) throw new Error("SIM-02: propagação não terminou");
    const n = nodes.get(queue.shift()!);
    if (!n) continue;
    let changed = false;
    if (n.start && n.status !== "completed" && n.status !== "cancelled") {
      const finishes = n.preds
        .map((p) => nodes.get(p)!)
        .filter((p) => p.status !== "cancelled" && p.finish)
        .map((p) => p.finish!);
      if (finishes.length) {
        const latest = finishes.reduce((a, b) => (a > b ? a : b));
        // Só empurra quando há sobreposição: começar num sábado depois de uma
        // antecessora que termina na sexta já respeita o "depois de".
        if (n.start <= latest) {
          const required = nextWorkday(latest, calendar);
          const duration = n.finish ? countWorkdays(n.start, n.finish, calendar) : 0;
          n.start = required;
          if (n.finish) n.finish = finishAfter(required, Math.max(duration, 1), calendar);
          moved.add(n.id);
          changed = true;
        }
      }
    }
    // A semente sempre propaga (sua data pode ter mudado na própria escrita).
    if (changed || seeds.includes(n.id)) queue.push(...n.succs);
  }
  for (const id of moved) {
    const n = nodes.get(id)!;
    await tx.execute(sql`update task set planned_start = ${n.start}, planned_finish = ${n.finish} where id = ${id}`);
  }
  return [...moved];
}

/** Depois de qualquer escrita: SIM-03 nas tarefas tocadas e SIM-04 no projeto. */
export async function afterWrite(tx: Tx, projectId: string, touched: readonly string[], today: string) {
  await evaluateOverdue(tx, touched, today);
  await recomputeSimpleHealth(tx, projectId, today);
}

// ---------------------------------------------------------------- escrita

async function nextCode(tx: Tx, projectId: string): Promise<string> {
  const r = await tx.execute<{ n: number } & Record<string, unknown>>(
    sql`select coalesce(max(code::int), 0)::int + 1 as n from task where project_id = ${projectId} and code ~ '^[0-9]{1,9}$'`,
  );
  return String(r.rows[0]!.n);
}

/** Rank para inserir depois de `afterTaskId` (undefined = no fim; null = no topo). */
export async function rankFor(
  tx: Tx,
  projectId: string,
  afterTaskId: string | null | undefined,
  excludeId: string | null = null,
): Promise<string> {
  const others = sql`project_id = ${projectId} and archived_at is null and id is distinct from ${excludeId}::uuid`;
  if (afterTaskId === undefined) {
    const last = await tx.execute<{ rank: string | null } & Record<string, unknown>>(
      sql`select max(rank) as rank from task where ${others}`,
    );
    return rankAfter(last.rows[0]?.rank ?? null);
  }
  let lower: string | null = null;
  if (afterTaskId !== null) {
    const a = await tx.execute<{ rank: string } & Record<string, unknown>>(
      sql`select rank from task where id = ${afterTaskId} and project_id = ${projectId} and archived_at is null`,
    );
    if (!a.rows[0]) throw notFound("Tarefa de referência");
    lower = a.rows[0].rank;
  }
  const next = await tx.execute<{ rank: string | null } & Record<string, unknown>>(
    lower === null
      ? sql`select min(rank) as rank from task where ${others}`
      : sql`select min(rank) as rank from task where ${others} and rank > ${lower}`,
  );
  return rankBetween(lower, next.rows[0]?.rank ?? null);
}

export interface TaskWriteResult {
  task: TaskDto;
  /** Outras tarefas movidas pelo SIM-02. */
  adjusted: TaskDto[];
}

async function result(tx: Tx, projectId: string, id: string, moved: string[], today: string): Promise<TaskWriteResult> {
  const [task] = await selectTasks(tx, projectId, today, [id]);
  const adjusted = await selectTasks(tx, projectId, today, moved.filter((m) => m !== id));
  return { task: task!, adjusted };
}

export function createTask(db: Db, auth: AuthCtx, projectId: string, input: TaskInput) {
  assertRange(input.plannedStart, input.plannedFinish);
  return withTx(db, dbCtx(auth), async (tx) => {
    await writable(tx, auth, projectId);
    await assertPerson(tx, input.responsiblePersonId);
    const status = await resolveStatus(tx, input.simpleStatusId);
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into task (project_id, code, name, group_name, responsible_person_id, planned_start, planned_finish,
                            status, simple_status_id, percent_complete, notes, rank)
          values (${projectId}, ${await nextCode(tx, projectId)}, ${input.name}, ${input.groupName ?? null},
                  ${input.responsiblePersonId ?? null}, ${input.plannedStart ?? null}, ${input.plannedFinish ?? null},
                  ${status.category}, ${status.id}, ${input.percentComplete ?? null}, ${input.notes ?? null},
                  ${await rankFor(tx, projectId, input.afterTaskId)})
          returning id`,
    );
    const id = r.rows[0]!.id;
    if (input.predecessorIds?.length) await setPredecessors(tx, projectId, id, input.predecessorIds);
    const moved = await enforceDependencies(tx, projectId, [id]);
    const today = await orgToday(tx);
    await afterWrite(tx, projectId, [id, ...moved], today);
    await afterTaskWrite(tx, projectId, id, null);
    return result(tx, projectId, id, moved, today);
  });
}

export function updateTask(db: Db, auth: AuthCtx, projectId: string, id: string, input: TaskUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await writable(tx, auth, projectId);
    const cur = await getTask(tx, projectId, id);
    const before = await taskSnapshot(tx, id);
    const start = input.plannedStart !== undefined ? input.plannedStart : cur.plannedStart;
    const finish = input.plannedFinish !== undefined ? input.plannedFinish : cur.plannedFinish;
    assertRange(start, finish);
    if (input.responsiblePersonId !== undefined) await assertPerson(tx, input.responsiblePersonId);

    const set: ReturnType<typeof sql>[] = [];
    const put = (col: string, v: unknown) => set.push(sql`${sql.identifier(col)} = ${v}`);
    if (input.name !== undefined) put("name", input.name);
    if (input.groupName !== undefined) put("group_name", input.groupName ?? null);
    if (input.responsiblePersonId !== undefined) put("responsible_person_id", input.responsiblePersonId ?? null);
    if (input.plannedStart !== undefined) put("planned_start", input.plannedStart ?? null);
    if (input.plannedFinish !== undefined) put("planned_finish", input.plannedFinish ?? null);
    if (input.percentComplete !== undefined) put("percent_complete", input.percentComplete ?? null);
    if (input.notes !== undefined) put("notes", input.notes ?? null);
    if (input.simpleStatusId !== undefined) {
      const st = await resolveStatus(tx, input.simpleStatusId);
      put("simple_status_id", st.id);
      put("status", st.category);
    }
    if (set.length) await tx.execute(sql`update task set ${sql.join(set, sql`, `)} where id = ${id}`);
    if (input.predecessorIds !== undefined) await setPredecessors(tx, projectId, id, input.predecessorIds);
    const moved = await enforceDependencies(tx, projectId, [id]);
    const today = await orgToday(tx);
    await afterWrite(tx, projectId, [id, ...moved], today);
    await afterTaskWrite(tx, projectId, id, before);
    return result(tx, projectId, id, moved, today);
  });
}

/** Arrastar para reordenar: muda só o rank da tarefa movida. */
export function moveTask(db: Db, auth: AuthCtx, projectId: string, id: string, afterTaskId: string | null) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await writable(tx, auth, projectId);
    await getTask(tx, projectId, id);
    if (afterTaskId === id) throw new RuleError(422, "VALIDATION", "Posição inválida.", ["Outra tarefa como referência"]);
    const rank = await rankFor(tx, projectId, afterTaskId, id);
    await tx.execute(sql`update task set rank = ${rank} where id = ${id}`);
    const [task] = await selectTasks(tx, projectId, await orgToday(tx), [id]);
    return task!;
  });
}

/** NUC-08: exclusão lógica; as dependências da tarefa saem junto. */
export function archiveTask(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await writable(tx, auth, projectId);
    await getTask(tx, projectId, id);
    await tx.execute(sql`update task set archived_at = now() where id = ${id}`);
    await tx.execute(
      sql`update task_dependency set archived_at = now()
          where (predecessor_id = ${id} or successor_id = ${id}) and archived_at is null`,
    );
    await afterWrite(tx, projectId, [id], await orgToday(tx));
    return { id, archived: true };
  });
}
