// Apontamento de horas (§2.1) + NUC-07: custo = horas × valor/hora vigente na
// data do apontamento, congelado na gravação. Mudar o rate card depois não
// altera o que já foi apontado.
//
// Decisões do Igor (03/12/2026): cada pessoa aponta só as próprias horas, em
// projeto do qual é membro; sem valor/hora vigente o apontamento é recusado
// (422 NUC-07); valor/hora e custo só o PMO vê. Desde a fatia 3 o apontamento
// tem exatamente um alvo: a tarefa, do mesmo projeto, ou (fatia 6) o item de
// backlog do Scrum.
import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { can, PROJECT_PHASE_LABELS, TASK_STATUS_LABELS, timeEntryInputSchema, type ProjectPhase, type TaskStatus, type TimeEntryUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { backlogItem, person, project, task, timeEntry } from "../db/schema.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { resolveAlert } from "./alert-service.js";
import { resolveRate } from "./rate-card-service.js";
import { assertManagesProject } from "./project-service.js";

const columns = {
  id: timeEntry.id,
  projectId: timeEntry.projectId,
  projectCode: project.code,
  projectName: project.name,
  personId: timeEntry.personId,
  personName: person.name,
  taskId: timeEntry.taskId,
  taskName: task.name,
  backlogItemId: timeEntry.backlogItemId,
  backlogItemTitle: backlogItem.title,
  workDate: timeEntry.workDate,
  hours: timeEntry.hours,
  description: timeEntry.description,
  hourlyRateApplied: timeEntry.hourlyRateApplied,
  cost: timeEntry.cost,
};
type Row = { [K in keyof typeof columns]: (typeof columns)[K]["_"]["data"] | null };

/** Valor/hora e custo saem da resposta para quem não é PMO. */
function present(auth: AuthCtx, row: Row) {
  if (can(auth.role, "viewCosts")) return row;
  const { hourlyRateApplied: _r, cost: _c, ...rest } = row;
  return rest;
}

function select(tx: Tx, where: SQL | undefined) {
  return tx
    .select(columns)
    .from(timeEntry)
    .innerJoin(project, eq(project.id, timeEntry.projectId))
    .innerJoin(person, eq(person.id, timeEntry.personId))
    .leftJoin(task, eq(task.id, timeEntry.taskId))
    .leftJoin(backlogItem, eq(backlogItem.id, timeEntry.backlogItemId))
    .where(and(isNull(timeEntry.archivedAt), where))
    .orderBy(desc(timeEntry.workDate), desc(timeEntry.createdAt));
}

async function getOne(tx: Tx, id: string): Promise<Row> {
  const [r] = await select(tx, eq(timeEntry.id, id));
  if (!r) throw notFound("Apontamento");
  return r;
}

const ownOnly = () =>
  new RuleError(403, "NUC-01", "Cada pessoa aponta só as próprias horas.", ["Ser a pessoa do apontamento"]);

const STATUS_LABEL: Record<string, string> = { active: "Ativo", closed: "Encerrado", cancelled: "Cancelado" };

/**
 * Decisão do Igor (03/12/2026): horas só em projeto ativo — apontar, editar e
 * arquivar apontamento de projeto encerrado ou cancelado é recusado.
 */
function assertActive(status: string) {
  if (status !== "active") {
    throw new RuleError(422, "VALIDATION", "O projeto não está ativo: não aceita horas.", [
      `Projeto ativo (situação atual: ${STATUS_LABEL[status] ?? status})`,
    ]);
  }
}

async function assertMember(tx: Tx, auth: AuthCtx, projectId: string) {
  const r = await tx.execute<{ member: boolean; status: string } & Record<string, unknown>>(
    sql`select p.status::text as status, exists (select 1 from project_member m
          where m.project_id = p.id and m.person_id = ${auth.personId} and m.archived_at is null) as member
        from project p where p.id = ${projectId} and p.archived_at is null`,
  );
  if (!r.rows[0]) throw notFound("Projeto");
  if (!r.rows[0].member) {
    throw new RuleError(403, "NUC-01", "Só aponta horas quem é membro do projeto.", ["Ser membro do projeto"]);
  }
  assertActive(r.rows[0].status);
}

async function assertProjectActive(tx: Tx, projectId: string) {
  const r = await tx.execute<{ status: string } & Record<string, unknown>>(
    sql`select status::text as status from project where id = ${projectId}`,
  );
  assertActive(r.rows[0]?.status ?? "");
}

/** NUC-07: congela a taxa vigente na data e calcula o custo no servidor. */
function priced(hours: number | string, rate: string) {
  return {
    hours: String(hours),
    hourlyRateApplied: rate,
    cost: sql`round(${String(hours)}::numeric * ${rate}::numeric, 2)`,
  };
}

/** Matriz §2.6: no projeto, o Leitor é somente leitura. */
function assertNotViewer(auth: AuthCtx) {
  if (auth.role === "viewer") {
    throw new RuleError(403, "NUC-01", "O perfil Leitor só consulta.", ["Perfil que trabalha no projeto"]);
  }
}

/**
 * O alvo é uma tarefa ativa do mesmo projeto.
 * TRD-18 (fatia 5a): no Tradicional, só tarefa em andamento recebe horas.
 */
async function assertTaskOf(tx: Tx, projectId: string, taskId: string) {
  const r = await tx.execute<{ status: TaskStatus; type: string; phase: ProjectPhase | null; block: boolean } & Record<string, unknown>>(
    sql`select t.status::text as status, p.type::text as type, p.phase::text as phase, t.is_agile_block as block
        from task t join project p on p.id = t.project_id
        where t.id = ${taskId} and t.project_id = ${projectId} and t.archived_at is null`,
  );
  const t = r.rows[0];
  if (!t) {
    throw new RuleError(422, "VALIDATION", "A tarefa não é deste projeto.", ["Tarefa ativa do projeto do apontamento"]);
  }
  // Decisão do Igor (08/12/2026): no pacote ágil, horas só nos itens da sprint.
  if (t.block) {
    throw new RuleError(422, "TRD-18", "Horas do pacote ágil são apontadas nos itens da sprint em andamento.", [
      "Item da sprint em andamento do pacote",
    ]);
  }
  const predictive = t.type === "traditional" || t.type === "hybrid";
  // Decisão do Igor (07/12/2026): no Encerramento horas não são mais apontadas.
  if (predictive && (t.phase === "closing" || t.phase === "closed")) {
    throw new RuleError(422, "VALIDATION", "No Tradicional, horas só na Execução.", [
      `Projeto na Execução (fase atual: ${PROJECT_PHASE_LABELS[t.phase]})`,
    ]);
  }
  if (predictive && t.status !== "in_progress") {
    throw new RuleError(422, "TRD-18", "No Tradicional, horas só em tarefa em andamento.", [
      `Tarefa em andamento (situação atual: ${TASK_STATUS_LABELS[t.status]})`,
    ]);
  }
}

/**
 * Decisão do Igor (07/12/2026): no Scrum, horas só em item da sprint em
 * andamento (A fazer, Em andamento ou Feito), do mesmo projeto.
 */
async function assertBacklogItemOf(tx: Tx, projectId: string, itemId: string) {
  const r = await tx.execute<{ sprint_state: string | null; phase: ProjectPhase | null } & Record<string, unknown>>(
    sql`select s.state::text as sprint_state, p.phase::text as phase from backlog_item i
        join agile_scope a on a.id = i.agile_scope_id and a.archived_at is null
        join project p on p.id = a.project_id
        left join sprint s on s.id = i.sprint_id
        where i.id = ${itemId} and a.project_id = ${projectId} and i.archived_at is null`,
  );
  const it = r.rows[0];
  if (!it) {
    throw new RuleError(422, "VALIDATION", "O item não é deste projeto.", ["Item do backlog do projeto do apontamento"]);
  }
  if (it.phase === "closing" || it.phase === "closed") {
    throw new RuleError(422, "VALIDATION", "No Híbrido, horas só na Execução.", [
      `Projeto na Execução (fase atual: ${PROJECT_PHASE_LABELS[it.phase]})`,
    ]);
  }
  if (it.sprint_state !== "active") {
    throw new RuleError(422, "VALIDATION", "No Scrum, horas só em item da sprint em andamento.", ["Item da sprint em andamento"]);
  }
}

/** Exatamente um alvo (§13): tarefa ou item de backlog. */
function oneTarget(taskId: string | undefined, backlogItemId: string | undefined) {
  if ((taskId ? 1 : 0) + (backlogItemId ? 1 : 0) !== 1) {
    throw new RuleError(422, "VALIDATION", "O apontamento tem exatamente um alvo.", ["Uma tarefa ou um item do backlog"]);
  }
}

/** TRD-17: apontar horas é atualização da tarefa. */
async function touchTask(tx: Tx, taskId: string) {
  await tx.execute(
    sql`update task set last_progress_on = (select (now() at time zone o.timezone)::date from organization o where o.id = app_org_id())
        where id = ${taskId}`,
  );
  await resolveAlert(tx, "TRD-17", taskId);
}

/** Permissão antes da validação (NUC-01): o Leitor recebe 403, não 422. */
export function createTimeEntry(db: Db, auth: AuthCtx, body: unknown) {
  assertNotViewer(auth);
  const input = timeEntryInputSchema.parse(body);
  if (input.personId && input.personId !== auth.personId) throw ownOnly();
  oneTarget(input.taskId, input.backlogItemId);
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertMember(tx, auth, input.projectId);
    if (input.taskId) await assertTaskOf(tx, input.projectId, input.taskId);
    else await assertBacklogItemOf(tx, input.projectId, input.backlogItemId!);
    const rate = await resolveRate(tx, auth.personId, input.workDate);
    const [r] = await tx
      .insert(timeEntry)
      .values({
        projectId: input.projectId,
        taskId: input.taskId ?? null,
        backlogItemId: input.backlogItemId ?? null,
        personId: auth.personId,
        workDate: input.workDate,
        description: input.description ?? null,
        ...priced(input.hours, rate),
      })
      .returning({ id: timeEntry.id });
    if (input.taskId) await touchTask(tx, input.taskId);
    return present(auth, await getOne(tx, r!.id));
  });
}

/**
 * Mudar a data busca a taxa vigente na nova data. Mudar só as horas mantém a
 * taxa congelada: a tabela atual nunca reprecifica um apontamento (NUC-07).
 */
export function updateTimeEntry(db: Db, auth: AuthCtx, id: string, input: TimeEntryUpdate) {
  assertNotViewer(auth);
  return withTx(db, dbCtx(auth), async (tx) => {
    const cur = await getOne(tx, id);
    if (cur.personId !== auth.personId) throw ownOnly();
    await assertProjectActive(tx, cur.projectId!);
    const row: Record<string, unknown> = {};
    if (input.taskId !== undefined && input.backlogItemId !== undefined) oneTarget(input.taskId, input.backlogItemId);
    if (input.taskId !== undefined && input.taskId !== cur.taskId) {
      await assertTaskOf(tx, cur.projectId!, input.taskId);
      Object.assign(row, { taskId: input.taskId, backlogItemId: null });
      await touchTask(tx, input.taskId);
    }
    if (input.backlogItemId !== undefined && input.backlogItemId !== cur.backlogItemId) {
      await assertBacklogItemOf(tx, cur.projectId!, input.backlogItemId);
      Object.assign(row, { backlogItemId: input.backlogItemId, taskId: null });
    }
    if (input.description !== undefined) row.description = input.description ?? null;
    const dateChanged = input.workDate !== undefined && input.workDate !== cur.workDate;
    if (dateChanged || input.hours !== undefined) {
      const workDate = input.workDate ?? cur.workDate!;
      const rate = dateChanged ? await resolveRate(tx, auth.personId, workDate) : cur.hourlyRateApplied!;
      Object.assign(row, { workDate, ...priced(input.hours ?? cur.hours!, rate) });
    }
    if (Object.keys(row).length) await tx.update(timeEntry).set(row).where(eq(timeEntry.id, id));
    return present(auth, await getOne(tx, id));
  });
}

/** NUC-08: exclusão lógica, só pela própria pessoa. */
export function archiveTimeEntry(db: Db, auth: AuthCtx, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const cur = await getOne(tx, id);
    if (cur.personId !== auth.personId) throw ownOnly();
    await assertProjectActive(tx, cur.projectId!);
    await tx.update(timeEntry).set({ archivedAt: sql`now()` }).where(eq(timeEntry.id, id));
    return { id, archived: true };
  });
}

/**
 * Sem projeto: as próprias horas. Com projeto: PMO ou Gerente/Responsável
 * dele veem as horas de todos os membros.
 */
export function listTimeEntries(db: Db, auth: AuthCtx, f: { projectId?: string | undefined } = {}) {
  return withTx(db, dbCtx(auth), async (tx) => {
    if (!f.projectId) return (await select(tx, eq(timeEntry.personId, auth.personId))).map((r) => present(auth, r));
    await assertManagesProject(tx, auth, f.projectId, "vê as horas de todos");
    return (await select(tx, eq(timeEntry.projectId, f.projectId))).map((r) => present(auth, r));
  });
}

export function getTimeEntry(db: Db, auth: AuthCtx, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await getOne(tx, id);
    if (r.personId !== auth.personId) await assertManagesProject(tx, auth, r.projectId!, "vê as horas de todos");
    return present(auth, r);
  });
}
