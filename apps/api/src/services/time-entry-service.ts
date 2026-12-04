// Apontamento de horas (§2.1) + NUC-07: custo = horas × valor/hora vigente na
// data do apontamento, congelado na gravação. Mudar o rate card depois não
// altera o que já foi apontado.
//
// Decisões do Igor (03/12/2026): cada pessoa aponta só as próprias horas, em
// projeto do qual é membro; sem valor/hora vigente o apontamento é recusado
// (422 NUC-07); valor/hora e custo só o PMO vê. Desde a fatia 3 o apontamento
// tem exatamente um alvo: por ora a tarefa, do mesmo projeto.
import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { can, timeEntryInputSchema, type TimeEntryUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { person, project, task, timeEntry } from "../db/schema.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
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

/** O alvo é uma tarefa ativa do mesmo projeto. */
async function assertTaskOf(tx: Tx, projectId: string, taskId: string) {
  const r = await tx.execute(
    sql`select 1 from task where id = ${taskId} and project_id = ${projectId} and archived_at is null`,
  );
  if (!r.rows.length) {
    throw new RuleError(422, "VALIDATION", "A tarefa não é deste projeto.", ["Tarefa ativa do projeto do apontamento"]);
  }
}

/** Permissão antes da validação (NUC-01): o Leitor recebe 403, não 422. */
export function createTimeEntry(db: Db, auth: AuthCtx, body: unknown) {
  assertNotViewer(auth);
  const input = timeEntryInputSchema.parse(body);
  if (input.personId && input.personId !== auth.personId) throw ownOnly();
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertMember(tx, auth, input.projectId);
    await assertTaskOf(tx, input.projectId, input.taskId);
    const rate = await resolveRate(tx, auth.personId, input.workDate);
    const [r] = await tx
      .insert(timeEntry)
      .values({
        projectId: input.projectId,
        taskId: input.taskId,
        personId: auth.personId,
        workDate: input.workDate,
        description: input.description ?? null,
        ...priced(input.hours, rate),
      })
      .returning({ id: timeEntry.id });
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
    if (input.taskId !== undefined && input.taskId !== cur.taskId) {
      await assertTaskOf(tx, cur.projectId!, input.taskId);
      row.taskId = input.taskId;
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
