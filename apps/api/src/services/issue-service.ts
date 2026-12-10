// Issues (§7.1) e lições aprendidas, em todos os tipos de projeto (fatia 8a).
//   TRD-13 Issue crítica precisa de responsável e prazo (todos os tipos, decisão do Igor 08/12/2026).
//   FER-02 Issue crítica ou repetida (mesma categoria 3 vezes no projeto) sugere Ishikawa.
//   FER-07 Projeto novo mostra lições de projetos com mesmo tipo, departamento ou etiquetas.
//
// Decisões do Igor: membros do projeto (exceto Leitor) e o PMO registram e editam
// issues e lições, em qualquer fase até o G4 (encerrado = somente leitura); issue
// transferida diz para onde foi (07/12/2026). FER-02 conta issues e impedimentos
// não arquivados com a mesma categoria (sem diferença de caixa/espaços), em
// qualquer status, até a issue ganhar um Ishikawa; não grava alerta. FER-07:
// lições são base da empresa (a sugestão ignora a visibilidade do projeto de
// origem); ordem = critérios em comum, depois a mais recente (08/12/2026).
import { sql } from "drizzle-orm";
import type { IssueInput, IssueUpdate, LessonInput, LessonUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { textArray } from "../lib/format.js";
import { assertPerson } from "./task-service.js";
import { emitAutomationEvent } from "./automation-events.js";
import { notifyAssigned } from "./notification-service.js";
import { governanceEditor, governanceReadable, gutColumns, nextProjectCode, type GutDto } from "./governance-service.js";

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
  /** FER-02: sugestão de Ishikawa (null quando não há ou quando a issue já tem um). */
  ishikawaSuggestion: "critical" | "repeated" | null;
  ishikawaId: string | null;
  ishikawaStatus: string | null;
  gut: GutDto | null;
}

/** FER-02: categoria normalizada (sem caixa nem espaços nas pontas). */
const normCategory = (col: string) => sql`nullif(lower(btrim(${sql.raw(col)})), '')`;

/** FER-02 para um select de `issue i` com `left join ishikawa ik`. */
export const ishikawaSuggestionColumn = sql`case
    when ik.id is not null then null
    when i.priority = 'critical' then 'critical'
    when (select count(*) from issue j where j.project_id = i.project_id and j.archived_at is null
            and ${normCategory("j.category")} = ${normCategory("i.category")}) >= 3 then 'repeated'
  end as "ishikawaSuggestion"`;

async function selectIssues(tx: Tx, projectId: string, id?: string, order: "default" | "gut" = "default"): Promise<IssueDto[]> {
  const r = await tx.execute<IssueDto & Record<string, unknown>>(
    sql`select i.id, i.code, i.kind::text as kind, i.title, i.description, i.priority::text as priority,
          i.status::text as status, i.owner_person_id as "ownerPersonId", pe.name as "ownerName",
          i.due_date::text as "dueDate", i.impact, i.resolution, i.category,
          i.risk_id as "riskId", r.code as "riskCode", i.task_id as "taskId", t.code as "taskCode",
          i.transferred_to as "transferredTo",
          ${ishikawaSuggestionColumn}, ik.id as "ishikawaId", ik.status::text as "ishikawaStatus", ${gutColumns}
        from issue i
        left join person pe on pe.id = i.owner_person_id
        left join risk r on r.id = i.risk_id
        left join task t on t.id = i.task_id
        left join ishikawa ik on ik.issue_id = i.id and ik.archived_at is null
        left join gut_score g on g.entity_type = 'issue' and g.entity_id = i.id and g.archived_at is null
        where i.project_id = ${projectId} and i.archived_at is null
          -- Fatia 7: impedimento (do projeto Scrum ou de pacote ágil) é do Scrum Team (SCR-18), não da lista de issues.
          and i.agile_scope_id is null ${id ? sql`and i.id = ${id}` : sql``}
        order by ${order === "gut" ? sql`g.score desc nulls last,` : sql``}
          array_position(array['critical','high','medium','low']::text[], i.priority::text), i.code`,
  );
  return r.rows;
}

/** TRD-13 e destino da transferência, sobre o estado final da issue. */
export function assertIssueRules(i: { priority: string; status: string; ownerPersonId: string | null; dueDate: string | null; transferredTo: string | null }) {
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

export function listIssues(db: Db, auth: AuthCtx, projectId: string, order: "default" | "gut" = "default") {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    return selectIssues(tx, projectId, undefined, order);
  });
}

export function getIssue(tx: Tx, projectId: string, id: string): Promise<IssueDto | undefined> {
  return selectIssues(tx, projectId, id).then((r) => r[0]);
}

export interface NewIssue {
  kind: "issue" | "impediment";
  title: string;
  description?: string | null;
  priority: string;
  status?: string;
  ownerPersonId?: string | null;
  dueDate?: string | null;
  impact?: string | null;
  resolution?: string | null;
  category?: string | null;
  riskId?: string | null;
  taskId?: string | null;
  transferredTo?: string | null;
}

/** Grava uma issue já com acesso checado: responsável, vínculos e TRD-13. Usada também pela FER-01. */
export async function insertIssue(tx: Tx, projectId: string, input: NewIssue): Promise<string> {
  await assertPerson(tx, input.ownerPersonId);
  await assertLinks(tx, projectId, input);
  const status = input.status ?? "open";
  const transferredTo = input.transferredTo?.trim() || null;
  assertIssueRules({
    priority: input.priority, status, ownerPersonId: input.ownerPersonId ?? null, dueDate: input.dueDate ?? null, transferredTo,
  });
  const code = await nextProjectCode(tx, "issue", projectId, "ISS");
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`insert into issue (project_id, code, kind, title, description, priority, status, owner_person_id, due_date,
                           impact, resolution, category, risk_id, task_id, transferred_to)
        values (${projectId}, ${code}, ${input.kind}, ${input.title}, ${input.description ?? null}, ${input.priority},
                ${status}, ${input.ownerPersonId ?? null}, ${input.dueDate ?? null}, ${input.impact ?? null},
                ${input.resolution ?? null}, ${input.category ?? null}, ${input.riskId ?? null}, ${input.taskId ?? null},
                ${transferredTo})
        returning id`,
  );
  const id = r.rows[0]!.id;
  // Fatia 10: dono avisado (§9.2) e gatilho do motor de automações.
  await notifyAssigned(tx, { projectId, entityType: "issue", entityId: id, personId: input.ownerPersonId, title: `Issue ${code} ${input.title} atribuída a você` });
  await emitAutomationEvent(tx, { projectId, kind: "issue_created", entityType: "issue", entityId: id, name: input.title });
  return id;
}

export function createIssue(db: Db, auth: AuthCtx, projectId: string, input: IssueInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "issues");
    const id = await insertIssue(tx, projectId, { ...input, kind: input.kind });
    return (await selectIssues(tx, projectId, id))[0]!;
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
    if (input.ownerPersonId && input.ownerPersonId !== cur.ownerPersonId) {
      await notifyAssigned(tx, { projectId, entityType: "issue", entityId: id, personId: input.ownerPersonId, title: `Issue ${cur.code} ${input.title ?? cur.title} atribuída a você` });
    }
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


export function listLessons(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    return selectLessons(tx, projectId);
  });
}

export function createLesson(db: Db, auth: AuthCtx, projectId: string, input: LessonInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await governanceEditor(tx, auth, projectId, "lições aprendidas");
    const code = await nextProjectCode(tx, "lesson_learned", projectId, "LIC");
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

// ---------------------------------------------------------------- FER-07

export interface LessonSuggestionDto extends LessonDto {
  projectId: string;
  projectCode: string;
  projectName: string;
  /** Critérios em comum com o projeto pedido. */
  matches: ("type" | "department" | "tags")[];
}

/**
 * FER-07: lições não arquivadas de outros projetos da organização com o mesmo
 * tipo, o mesmo departamento (sem diferença de caixa/espaços) ou etiqueta em
 * comum. Quem pede precisa ver o projeto atual (USR-05); o projeto de origem
 * não precisa ser visível (lições são base da empresa).
 */
export function lessonSuggestions(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    const r = await tx.execute<Omit<LessonSuggestionDto, "matches"> & { m_type: boolean; m_dept: boolean; m_tags: boolean } & Record<string, unknown>>(
      sql`with cur as (
            select type, nullif(lower(btrim(department)), '') as dept,
                   coalesce(array(select lower(btrim(x)) from unnest(tags) x), '{}') as tags
            from project where id = ${projectId}
          ), cand as (
            select l.id, l.code, l.situation, l.impact, l.recommendation, l.category, l.phase, l.tags,
                   pe.name as "createdByName", to_json(l.created_at) #>> '{}' as "createdAt", l.created_at,
                   p.id as "projectId", p.code as "projectCode", p.name as "projectName",
                   p.type = cur.type as m_type,
                   coalesce(nullif(lower(btrim(p.department)), '') = cur.dept, false) as m_dept,
                   coalesce(array(select lower(btrim(x)) from unnest(l.tags || p.tags) x) && cur.tags, false) as m_tags
            from lesson_learned l
            join project p on p.id = l.project_id and p.archived_at is null
            cross join cur
            left join app_user u on u.id = l.created_by left join person pe on pe.id = u.person_id
            where l.archived_at is null and l.project_id <> ${projectId}
          )
          select * from cand where m_type or m_dept or m_tags
          order by (m_type::int + m_dept::int + m_tags::int) desc, created_at desc
          limit 20`,
    );
    return r.rows.map(({ m_type, m_dept, m_tags, created_at: _c, ...rest }) => ({
      ...rest,
      matches: [
        ...(m_type ? (["type"] as const) : []),
        ...(m_dept ? (["department"] as const) : []),
        ...(m_tags ? (["tags"] as const) : []),
      ],
    })) as LessonSuggestionDto[];
  });
}
