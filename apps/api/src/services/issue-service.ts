// Issues (§7.1), versão mínima da fatia 5b, e lições aprendidas.
//   TRD-13 Issue crítica precisa de responsável e prazo.
//
// Decisões do Igor (07/12/2026): membros do projeto (exceto Leitor) e o PMO
// registram e editam issues e lições, em qualquer fase até o G4 (encerrado = somente leitura); issue transferida diz
// para onde foi. Ishikawa, GUT e FER-01/02/07 ficam na fatia 8.
import { sql } from "drizzle-orm";
import type { IssueInput, IssueUpdate, LessonInput, LessonUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { isProjectMember } from "./policy-service.js";
import { assertPerson } from "./task-service.js";
import { assertNotClosed, tradReadable, type TradAccess } from "./traditional-service.js";

/** Gerente, PMO e membros do projeto (Leitor nunca). */
async function governanceEditor(tx: Tx, auth: AuthCtx, projectId: string, what: string): Promise<TradAccess> {
  const a = await tradReadable(tx, auth, projectId, true);
  if (auth.role !== "viewer" && (auth.role === "pmo" || a.isManager || (await isProjectMember(tx, projectId, auth.personId)))) {
    assertNotClosed(a);
    return a;
  }
  throw new RuleError(403, "NUC-01", `Só o PMO, o Gerente e os membros do projeto registram ${what}.`, ["Ser membro do projeto"]);
}

async function nextCode(tx: Tx, table: "issue" | "lesson_learned", projectId: string, prefix: string) {
  const n = await tx.execute<{ n: number } & Record<string, unknown>>(
    sql`select count(*)::int + 1 as n from ${sql.identifier(table)} where project_id = ${projectId}`,
  );
  return `${prefix}-${String(n.rows[0]!.n).padStart(3, "0")}`;
}

// ---------------------------------------------------------------- issues

export interface IssueDto {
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
  impact: string | null;
  resolution: string | null;
  category: string | null;
  riskId: string | null;
  riskCode: string | null;
  taskId: string | null;
  taskCode: string | null;
  transferredTo: string | null;
}

async function selectIssues(tx: Tx, projectId: string, id?: string): Promise<IssueDto[]> {
  const r = await tx.execute<IssueDto & Record<string, unknown>>(
    sql`select i.id, i.code, i.kind::text as kind, i.title, i.description, i.priority::text as priority,
          i.status::text as status, i.owner_person_id as "ownerPersonId", pe.name as "ownerName",
          i.due_date::text as "dueDate", i.impact, i.resolution, i.category,
          i.risk_id as "riskId", r.code as "riskCode", i.task_id as "taskId", t.code as "taskCode",
          i.transferred_to as "transferredTo"
        from issue i
        left join person pe on pe.id = i.owner_person_id
        left join risk r on r.id = i.risk_id
        left join task t on t.id = i.task_id
        where i.project_id = ${projectId} and i.archived_at is null
          -- Fatia 7: impedimento de pacote ágil é do Scrum Team do pacote (SCR-18), não da lista de issues.
          and i.agile_scope_id is null ${id ? sql`and i.id = ${id}` : sql``}
        order by array_position(array['critical','high','medium','low']::text[], i.priority::text), i.code`,
  );
  return r.rows;
}

/** TRD-13 e destino da transferência, sobre o estado final da issue. */
function assertIssueRules(i: { priority: string; status: string; ownerPersonId: string | null; dueDate: string | null; transferredTo: string | null }) {
  if (i.priority === "critical") {
    const missing: string[] = [];
    if (!i.ownerPersonId) missing.push("Responsável");
    if (!i.dueDate) missing.push("Prazo");
    if (missing.length) throw new RuleError(422, "TRD-13", "Issue crítica precisa de responsável e prazo.", missing);
  }
  if (i.status === "transferred" && !i.transferredTo?.trim()) {
    throw new RuleError(422, "VALIDATION", "Issue transferida precisa dizer para onde foi.", ["Para onde foi transferida"]);
  }
}

/** Vínculos opcionais: risco e tarefa do mesmo projeto. */
async function assertLinks(tx: Tx, projectId: string, input: { riskId?: string | null; taskId?: string | null }) {
  if (input.riskId) {
    const r = await tx.execute(sql`select 1 from risk where id = ${input.riskId} and project_id = ${projectId} and archived_at is null`);
    if (!r.rows.length) throw new RuleError(422, "VALIDATION", "Risco inválido.", ["Risco deste projeto"]);
  }
  if (input.taskId) {
    const t = await tx.execute(sql`select 1 from task where id = ${input.taskId} and project_id = ${projectId} and archived_at is null`);
    if (!t.rows.length) throw new RuleError(422, "VALIDATION", "Tarefa inválida.", ["Tarefa deste projeto"]);
  }
}

export function listIssues(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    return selectIssues(tx, projectId);
  });
}

export function createIssue(db: Db, auth: AuthCtx, projectId: string, input: IssueInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "issues");
    await assertPerson(tx, input.ownerPersonId);
    await assertLinks(tx, projectId, input);
    const status = input.status ?? "open";
    const transferredTo = input.transferredTo?.trim() || null;
    assertIssueRules({
      priority: input.priority, status, ownerPersonId: input.ownerPersonId ?? null, dueDate: input.dueDate ?? null, transferredTo,
    });
    const code = await nextCode(tx, "issue", projectId, "ISS");
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into issue (project_id, code, kind, title, description, priority, status, owner_person_id, due_date,
                             impact, resolution, category, risk_id, task_id, transferred_to)
          values (${projectId}, ${code}, ${input.kind}, ${input.title}, ${input.description ?? null}, ${input.priority},
                  ${status}, ${input.ownerPersonId ?? null}, ${input.dueDate ?? null}, ${input.impact ?? null},
                  ${input.resolution ?? null}, ${input.category ?? null}, ${input.riskId ?? null}, ${input.taskId ?? null},
                  ${transferredTo})
          returning id`,
    );
    return (await selectIssues(tx, projectId, r.rows[0]!.id))[0]!;
  });
}

export function updateIssue(db: Db, auth: AuthCtx, projectId: string, id: string, input: IssueUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "issues");
    await tx.execute(sql`select 1 from issue where id = ${id} for update`);
    const cur = (await selectIssues(tx, projectId, id))[0];
    if (!cur) throw notFound("Issue");
    if (input.ownerPersonId !== undefined) await assertPerson(tx, input.ownerPersonId);
    await assertLinks(tx, projectId, input);
    const pick = <K extends keyof IssueUpdate>(k: K, c: string | null) => (input[k] !== undefined ? (input[k] as string | null) ?? null : c);
    assertIssueRules({
      priority: input.priority ?? cur.priority,
      status: input.status ?? cur.status,
      ownerPersonId: pick("ownerPersonId", cur.ownerPersonId),
      dueDate: pick("dueDate", cur.dueDate),
      transferredTo: pick("transferredTo", cur.transferredTo),
    });
    const cols: [keyof IssueUpdate, string][] = [
      ["title", "title"], ["description", "description"], ["priority", "priority"], ["status", "status"],
      ["ownerPersonId", "owner_person_id"], ["dueDate", "due_date"], ["impact", "impact"], ["resolution", "resolution"],
      ["category", "category"], ["riskId", "risk_id"], ["taskId", "task_id"], ["transferredTo", "transferred_to"],
    ];
    const set = cols
      .filter(([k]) => input[k] !== undefined)
      .map(([k, c]) => sql`${sql.identifier(c)} = ${input[k] ?? null}`);
    if (set.length) await tx.execute(sql`update issue set ${sql.join(set, sql`, `)} where id = ${id}`);
    return (await selectIssues(tx, projectId, id))[0]!;
  });
}

// ---------------------------------------------------------------- lições aprendidas

export interface LessonDto {
  id: string;
  code: string;
  situation: string;
  impact: string;
  recommendation: string;
  category: string | null;
  phase: string | null;
  tags: string[];
  createdByName: string | null;
  createdAt: string;
}

async function selectLessons(tx: Tx, projectId: string, id?: string): Promise<LessonDto[]> {
  const r = await tx.execute<LessonDto & Record<string, unknown>>(
    sql`select l.id, l.code, l.situation, l.impact, l.recommendation, l.category, l.phase, l.tags,
          pe.name as "createdByName", to_json(l.created_at) #>> '{}' as "createdAt"
        from lesson_learned l
        left join app_user u on u.id = l.created_by left join person pe on pe.id = u.person_id
        where l.project_id = ${projectId} and l.archived_at is null ${id ? sql`and l.id = ${id}` : sql``}
        order by l.code`,
  );
  return r.rows;
}

/** text[] sem depender da expansão de arrays do Drizzle. */
const textArray = (v: readonly string[]) => sql`array(select jsonb_array_elements_text(${JSON.stringify(v)}::jsonb))`;

export function listLessons(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    return selectLessons(tx, projectId);
  });
}

export function createLesson(db: Db, auth: AuthCtx, projectId: string, input: LessonInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await governanceEditor(tx, auth, projectId, "lições aprendidas");
    const code = await nextCode(tx, "lesson_learned", projectId, "LIC");
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into lesson_learned (project_id, code, situation, impact, recommendation, category, phase, tags)
          values (${projectId}, ${code}, ${input.situation}, ${input.impact}, ${input.recommendation},
                  ${input.category ?? null}, ${input.phase?.trim() || a.phase}, ${textArray(input.tags)})
          returning id`,
    );
    return (await selectLessons(tx, projectId, r.rows[0]!.id))[0]!;
  });
}

async function lessonOf(tx: Tx, projectId: string, id: string) {
  await tx.execute(sql`select 1 from lesson_learned where id = ${id} for update`);
  const cur = (await selectLessons(tx, projectId, id))[0];
  if (!cur) throw notFound("Lição aprendida");
  return cur;
}

export function updateLesson(db: Db, auth: AuthCtx, projectId: string, id: string, input: LessonUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "lições aprendidas");
    await lessonOf(tx, projectId, id);
    const cols: [Exclude<keyof LessonUpdate, "tags">, string][] = [
      ["situation", "situation"], ["impact", "impact"], ["recommendation", "recommendation"],
      ["category", "category"], ["phase", "phase"],
    ];
    const set = cols
      .filter(([k]) => input[k] !== undefined)
      .map(([k, c]) => sql`${sql.identifier(c)} = ${input[k] ?? null}`);
    if (input.tags !== undefined) set.push(sql`tags = ${textArray(input.tags)}`);
    if (set.length) await tx.execute(sql`update lesson_learned set ${sql.join(set, sql`, `)} where id = ${id}`);
    return (await selectLessons(tx, projectId, id))[0]!;
  });
}

/** Exclusão lógica (NUC-08). */
export function archiveLesson(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "lições aprendidas");
    await lessonOf(tx, projectId, id);
    await tx.execute(sql`update lesson_learned set archived_at = now() where id = ${id}`);
    return { id, archived: true };
  });
}
