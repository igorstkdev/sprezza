// Ishikawa + 5 Porquês (§7.3): causa raiz de uma issue pelos 6M.
//   FER-03 Causa confirmada no Ishikawa só é fechada com ação, responsável e prazo.
//
// Decisão do Igor (08/12/2026): a ação é texto (action_description) com
// responsável e prazo; a tarefa do projeto é vínculo opcional. Um Ishikawa por
// issue; fechado é final (trigger ishikawa_closed_final). Mesmos papéis dos
// registros de governança.
import { sql } from "drizzle-orm";
import type { IshikawaCause, IshikawaCreateInput, IshikawaUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { governanceEditor, governanceReadable } from "./governance-service.js";
import { assertPerson } from "./task-service.js";

export interface IshikawaDto {
  id: string;
  issueId: string;
  issueCode: string;
  issueTitle: string;
  problem: string;
  causes: IshikawaCause[];
  confirmedCause: string | null;
  actionDescription: string | null;
  actionTaskId: string | null;
  actionTaskCode: string | null;
  actionOwnerPersonId: string | null;
  actionOwnerName: string | null;
  actionDueDate: string | null;
  status: string;
  closedAt: string | null;
}

async function selectIshikawa(tx: Tx, projectId: string, id?: string): Promise<IshikawaDto[]> {
  const r = await tx.execute<IshikawaDto & Record<string, unknown>>(
    sql`select k.id, k.issue_id as "issueId", i.code as "issueCode", i.title as "issueTitle", k.problem, k.causes,
          k.confirmed_cause as "confirmedCause", k.action_description as "actionDescription",
          k.action_task_id as "actionTaskId", t.code as "actionTaskCode",
          k.action_owner_id as "actionOwnerPersonId", pe.name as "actionOwnerName",
          k.action_due_date::text as "actionDueDate", k.status::text as status, to_json(k.closed_at) #>> '{}' as "closedAt"
        from ishikawa k
        join issue i on i.id = k.issue_id
        left join task t on t.id = k.action_task_id
        left join person pe on pe.id = k.action_owner_id
        where k.project_id = ${projectId} and k.archived_at is null ${id ? sql`and k.id = ${id}` : sql``}
        order by k.created_at desc`,
  );
  return r.rows;
}

export function listIshikawa(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    return selectIshikawa(tx, projectId);
  });
}

export function getIshikawa(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    const k = (await selectIshikawa(tx, projectId, id))[0];
    if (!k) throw notFound("Ishikawa");
    return k;
  });
}

export function createIshikawa(db: Db, auth: AuthCtx, projectId: string, input: IshikawaCreateInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "análises de causa");
    const i = await tx.execute<{ title: string } & Record<string, unknown>>(
      sql`select title from issue where id = ${input.issueId} and project_id = ${projectId} and archived_at is null for update`,
    );
    if (!i.rows[0]) throw notFound("Issue");
    const dup = await tx.execute(sql`select 1 from ishikawa where issue_id = ${input.issueId} and archived_at is null`);
    if (dup.rows.length) {
      throw new RuleError(422, "VALIDATION", "Esta issue já tem uma análise de causa.", ["Abrir o Ishikawa existente"]);
    }
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into ishikawa (project_id, issue_id, problem) values (${projectId}, ${input.issueId},
            ${input.problem?.trim() || i.rows[0].title}) returning id`,
    );
    return (await selectIshikawa(tx, projectId, r.rows[0]!.id))[0]!;
  });
}

async function openIshikawa(tx: Tx, projectId: string, id: string) {
  await tx.execute(sql`select 1 from ishikawa where id = ${id} for update`);
  const cur = (await selectIshikawa(tx, projectId, id))[0];
  if (!cur) throw notFound("Ishikawa");
  if (cur.status === "closed") {
    throw new RuleError(422, "FER-03", "Análise fechada não muda.", ["Análise aberta"]);
  }
  return cur;
}

export function updateIshikawa(db: Db, auth: AuthCtx, projectId: string, id: string, input: IshikawaUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "análises de causa");
    await openIshikawa(tx, projectId, id);
    if (input.actionOwnerPersonId !== undefined) await assertPerson(tx, input.actionOwnerPersonId);
    if (input.actionTaskId) {
      const t = await tx.execute(
        sql`select 1 from task where id = ${input.actionTaskId} and project_id = ${projectId} and archived_at is null`,
      );
      if (!t.rows.length) throw new RuleError(422, "VALIDATION", "Tarefa inválida.", ["Tarefa deste projeto"]);
    }
    const cols: [Exclude<keyof IshikawaUpdate, "causes">, string][] = [
      ["problem", "problem"], ["confirmedCause", "confirmed_cause"], ["actionDescription", "action_description"],
      ["actionTaskId", "action_task_id"], ["actionOwnerPersonId", "action_owner_id"], ["actionDueDate", "action_due_date"],
    ];
    const set = cols
      .filter(([k]) => input[k] !== undefined)
      .map(([k, c]) => sql`${sql.identifier(c)} = ${input[k] ?? null}`);
    if (input.causes !== undefined) set.push(sql`causes = ${JSON.stringify(input.causes)}::jsonb`);
    if (set.length) await tx.execute(sql`update ishikawa set ${sql.join(set, sql`, `)} where id = ${id}`);
    return (await selectIshikawa(tx, projectId, id))[0]!;
  });
}

/** FER-03: fecha só com causa confirmada, ação, responsável e prazo. Fechado é final. */
export function closeIshikawa(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "análises de causa");
    const cur = await openIshikawa(tx, projectId, id);
    const missing: string[] = [];
    if (!cur.confirmedCause?.trim()) missing.push("Causa confirmada");
    if (!cur.actionDescription?.trim()) missing.push("Ação");
    if (!cur.actionOwnerPersonId) missing.push("Responsável pela ação");
    if (!cur.actionDueDate) missing.push("Prazo da ação");
    if (missing.length) {
      throw new RuleError(422, "FER-03", "A causa confirmada só é fechada com ação, responsável e prazo.", missing);
    }
    await tx.execute(sql`update ishikawa set status = 'closed', closed_at = now() where id = ${id}`);
    return (await selectIshikawa(tx, projectId, id))[0]!;
  });
}
