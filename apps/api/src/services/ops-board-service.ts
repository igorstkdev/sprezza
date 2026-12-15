// Fatia 11 — Quadro Operacional (§6.2): quadros, membros, colunas e WIP.
// Decisões do Igor (10/12/2026):
//   - PMO e Gestor criam quadros; quem cria vira Responsável (o PMO indica);
//   - Responsável e PMO configuram colunas, WIP e membros; Membros trabalham nos
//     cartões; Leitor global incluído como membro só consulta (OPS-07);
//   - o PMO vê todos os quadros; os demais, os quadros em que são membros;
//   - a política com WIP ligado vale para todos os quadros (OPS-02);
//   - o quadro fica fora dos indicadores de projeto (OPS-06).
import { sql, type SQL } from "drizzle-orm";
import {
  OPS_BOARD_ROLE_LABELS,
  OPS_DEFAULT_COLUMNS,
  type OpsBoardInput,
  type OpsBoardRole,
  type OpsBoardUpdate,
  type OpsColumnInput,
  type OpsColumnUpdate,
  type OpsMemberInput,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { isGroupPmo, isPmo, assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { notFound, RuleError } from "../lib/errors.js";
import { assertActivePerson, assertVisible, ofCompany, projectAccess } from "./project-service.js";
import { leadCompanyFor } from "./company-service.js";

type Row = Record<string, unknown>;

export interface BoardAccess {
  boardId: string;
  role: OpsBoardRole | null;
  canConfigure: boolean;
  canWork: boolean;
}

/** Papel efetivo no quadro. Quadro invisível ou arquivado = 404 (como USR-05). */
/** O PMO vê o quadro: o do grupo, todos; o de empresa, os da empresa dele ou de projeto dela (GRP-01). */
function pmoSeesBoard(auth: AuthCtx): SQL {
  if (!isPmo(auth)) return sql`false`;
  if (isGroupPmo(auth)) return sql`true`;
  return sql`(b.company_id = ${auth.companyScope!} or exists (select 1 from project p
      where p.id = b.project_id and ${ofCompany(auth.companyScope!)}))`;
}

export async function boardAccess(tx: Tx, auth: AuthCtx, boardId: string): Promise<BoardAccess> {
  const r = await tx.execute<{ id: string; role: OpsBoardRole | null; pmo: boolean } & Row>(
    sql`select b.id,
               (select m.role from ops_board_member m
                 where m.board_id = b.id and m.person_id = ${auth.personId} and m.archived_at is null) as role,
               ${pmoSeesBoard(auth)} as pmo
        from ops_board b where b.id = ${boardId} and b.archived_at is null`,
  );
  const row = r.rows[0];
  const pmoSees = !!row?.pmo;
  if (!row || (!pmoSees && !row.role)) throw notFound("Quadro");
  const writer = auth.role !== "viewer";
  return {
    boardId: row.id,
    role: row.role,
    canConfigure: pmoSees || (row.role === "owner" && writer),
    canWork: writer && (row.role === "owner" || row.role === "member"),
  };
}

export function assertConfigure(a: BoardAccess): void {
  if (a.canConfigure) return;
  throw new RuleError(403, "OPS-07", "Só o Responsável do quadro ou o PMO configuram o quadro.", [
    "Papel Responsável no quadro, ou perfil PMO",
  ]);
}
export function assertWork(a: BoardAccess): void {
  if (a.canWork) return;
  throw new RuleError(403, "OPS-07", "Só os membros do quadro trabalham nos cartões.", [
    "Papel Responsável ou Membro no quadro (Leitor só consulta)",
  ]);
}

/** WIP efetivo: o do quadro ou o da política (OPS-02). */
export async function policyWip(tx: Tx): Promise<boolean> {
  const r = await tx.execute<{ w: boolean } & Row>(sql`select wip_enforced as w from org_policy where org_id = app_org_id()`);
  return r.rows[0]?.w ?? false;
}

export function getWipPolicy(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), async (tx) => ({ enforced: await policyWip(tx) }));
}

/** Só o PMO define a política (§2.5, §2.6). */
export function setWipPolicy(db: Db, auth: AuthCtx, enforced: boolean) {
  assertCan(auth, "managePolicy");
  return withTx(db, dbCtx(auth), async (tx) => {
    await tx.execute(
      sql`insert into org_policy (org_id, wip_enforced) values (app_org_id(), ${enforced})
          on conflict (org_id) do update set wip_enforced = excluded.wip_enforced`,
    );
    return { enforced };
  });
}

// ---------- quadros ----------

/**
 * OPS-08 (pedido do Igor, 14/12/2026): o quadro pode ficar vinculado a um projeto ou ser
 * independente. Vincula quem configura o quadro e vê o projeto; o vínculo não muda as
 * regras do quadro e ele continua fora dos indicadores do projeto (OPS-06).
 */
async function assertLinkableProject(tx: Tx, auth: AuthCtx, projectId: string): Promise<void> {
  const p = await projectAccess(tx, auth, projectId).catch(() => null);
  if (!p) {
    throw new RuleError(422, "OPS-08", "O projeto escolhido não existe ou foi arquivado.", ["Projeto ativo que você vê"]);
  }
  try {
    assertVisible(p);
  } catch {
    throw new RuleError(403, "OPS-08", "Você só vincula o quadro a um projeto que você vê.", ["Ser membro do projeto, ou perfil PMO"]);
  }
}

export function listBoards(db: Db, auth: AuthCtx, filter: { projectId?: string } = {}) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const wip = await policyWip(tx);
    const r = await tx.execute<{
      id: string; name: string; department: string | null; wip_enforced: boolean; role: OpsBoardRole | null; cards: number;
      project_id: string | null; project_code: string | null; project_name: string | null;
    } & Row>(
      sql`select b.id, b.name, b.department, b.wip_enforced, m.role,
                 (select count(*)::int from ops_card c
                   where c.board_id = b.id and c.archived_at is null and c.converted_project_id is null) as cards,
                 b.project_id, p.code as project_code, p.name as project_name
          from ops_board b
          left join ops_board_member m on m.board_id = b.id and m.person_id = ${auth.personId} and m.archived_at is null
          left join project p on p.id = b.project_id and p.archived_at is null
          where b.archived_at is null and (${pmoSeesBoard(auth)} or m.id is not null)
            and (${filter.projectId ?? null}::uuid is null or b.project_id = ${filter.projectId ?? null}::uuid)
          order by b.name`,
    );
    return r.rows.map((b) => ({
      id: b.id,
      name: b.name,
      department: b.department,
      wipEnforced: b.wip_enforced,
      wipEffective: b.wip_enforced || wip,
      myRole: b.role,
      cardCount: b.cards,
      project: b.project_id && b.project_code ? { id: b.project_id, code: b.project_code, name: b.project_name! } : null,
    }));
  });
}

export function createBoard(db: Db, auth: AuthCtx, input: OpsBoardInput) {
  assertCan(auth, "createOpsBoard");
  const owner = auth.role === "manager" ? auth.personId : input.ownerPersonId;
  if (!owner) throw new RuleError(422, "VALIDATION", "Indique o Responsável do quadro.", ["Responsável do quadro"]);
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertActivePerson(tx, owner, "Responsável do quadro");
    if (input.projectId) await assertLinkableProject(tx, auth, input.projectId);
    const company = await leadCompanyFor(tx, auth, input.companyId);
    const r = await tx.execute<{ id: string } & Row>(
      sql`insert into ops_board (name, department, wip_enforced, project_id, company_id)
          values (${input.name}, ${input.department ?? null}, ${input.wipEnforced}, ${input.projectId ?? null}, ${company}) returning id`,
    );
    const id = r.rows[0]!.id;
    await tx.execute(sql`insert into ops_board_member (board_id, person_id, role) values (${id}, ${owner}, 'owner')`);
    for (const [i, c] of OPS_DEFAULT_COLUMNS.entries()) {
      await tx.execute(sql`insert into ops_column (board_id, name, rank, is_done) values (${id}, ${c.name}, ${i}, ${c.isDone})`);
    }
    return loadBoard(tx, await boardAccess(tx, auth, id));
  });
}

export function getBoard(db: Db, auth: AuthCtx, boardId: string) {
  return withTx(db, dbCtx(auth), async (tx) => loadBoard(tx, await boardAccess(tx, auth, boardId)));
}

const PRIORITY_ORDER = sql`case c.priority when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end`;

export async function loadBoard(tx: Tx, a: BoardAccess) {
  const wip = await policyWip(tx);
  const b = (
    await tx.execute<{
      id: string; name: string; department: string | null; wip_enforced: boolean;
      project_id: string | null; project_code: string | null; project_name: string | null;
    } & Row>(
      sql`select b.id, b.name, b.department, b.wip_enforced, b.project_id, p.code as project_code, p.name as project_name
          from ops_board b left join project p on p.id = b.project_id and p.archived_at is null
          where b.id = ${a.boardId}`,
    )
  ).rows[0]!;
  const cols = await tx.execute<{ id: string; name: string; rank: number; wip_limit: number | null; is_done: boolean } & Row>(
    sql`select id, name, rank, wip_limit, is_done from ops_column
        where board_id = ${a.boardId} and archived_at is null order by rank, created_at`,
  );
  const cards = await tx.execute<{
    id: string; column_id: string; title: string; requester: string | null; owner_person_id: string | null;
    owner_name: string | null; priority: string; due_date: string | null; tags: string[]; created_at: string;
    gut: number | null; gravity: number | null; urgency: number | null; trend: number | null;
    converted_project_id: string | null; project_code: string | null;
  } & Row>(
    sql`select c.id, c.column_id, c.title, c.requester, c.owner_person_id, pe.name as owner_name, c.priority,
               c.due_date::text as due_date, c.tags, c.created_at::text as created_at,
               g.score as gut, g.gravity, g.urgency, g.trend, c.converted_project_id, p.code as project_code
        from ops_card c
        left join person pe on pe.id = c.owner_person_id
        left join gut_score g on g.entity_type = 'ops_card' and g.entity_id = c.id and g.archived_at is null
        left join project p on p.id = c.converted_project_id
        where c.board_id = ${a.boardId} and c.archived_at is null
        order by g.score desc nulls last, ${PRIORITY_ORDER}, c.due_date nulls last, c.created_at`,
  );
  const members = await tx.execute<{ id: string; person_id: string; name: string; role: OpsBoardRole; active: boolean } & Row>(
    sql`select m.id, m.person_id, pe.name, m.role, pe.active
        from ops_board_member m join person pe on pe.id = m.person_id
        where m.board_id = ${a.boardId} and m.archived_at is null
        order by case m.role when 'owner' then 0 else 1 end, pe.name`,
  );
  const wipEffective = b.wip_enforced || wip;
  return {
    id: b.id,
    name: b.name,
    department: b.department,
    wipEnforced: b.wip_enforced,
    project: b.project_id && b.project_code ? { id: b.project_id, code: b.project_code, name: b.project_name! } : null,
    policyWip: wip,
    wipEffective,
    myRole: a.role,
    canConfigure: a.canConfigure,
    canWork: a.canWork,
    columns: cols.rows.map((c) => {
      const list = cards.rows.filter((k) => k.column_id === c.id);
      const count = list.filter((k) => !k.converted_project_id).length;
      return {
        id: c.id,
        name: c.name,
        rank: c.rank,
        wipLimit: c.wip_limit,
        isDone: c.is_done,
        count,
        overLimit: c.wip_limit !== null && count > c.wip_limit,
        atLimit: c.wip_limit !== null && count >= c.wip_limit,
        cards: list.map((k) => ({
          id: k.id,
          title: k.title,
          columnId: k.column_id,
          requester: k.requester,
          ownerPersonId: k.owner_person_id,
          ownerName: k.owner_name,
          priority: k.priority,
          dueDate: k.due_date,
          tags: k.tags,
          createdAt: k.created_at,
          gut: k.gut,
          gutDetail: k.gut === null ? null : { gravity: k.gravity, urgency: k.urgency, trend: k.trend },
          convertedProject: k.converted_project_id ? { id: k.converted_project_id, code: k.project_code! } : null,
        })),
      };
    }),
    members: members.rows.map((m) => ({
      id: m.id,
      personId: m.person_id,
      name: m.name,
      role: m.role,
      roleLabel: OPS_BOARD_ROLE_LABELS[m.role],
      active: m.active,
    })),
  };
}

export function updateBoard(db: Db, auth: AuthCtx, boardId: string, input: OpsBoardUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await boardAccess(tx, auth, boardId);
    assertConfigure(a);
    const cur = await tx.execute<{ w: boolean } & Row>(sql`select wip_enforced as w from ops_board where id = ${boardId}`);
    if (input.wipEnforced === false && cur.rows[0]!.w && (await policyWip(tx))) {
      throw new RuleError(422, "OPS-02", "A política da empresa liga o limite de WIP em todos os quadros.", [
        "Política com WIP obrigatório desligada pelo PMO",
      ]);
    }
    if (input.projectId) await assertLinkableProject(tx, auth, input.projectId);
    await tx.execute(
      sql`update ops_board set
            name = coalesce(${input.name ?? null}, name),
            department = case when ${input.department !== undefined} then ${input.department ?? null} else department end,
            wip_enforced = coalesce(${input.wipEnforced ?? null}, wip_enforced),
            project_id = case when ${input.projectId !== undefined} then ${input.projectId ?? null}::uuid else project_id end
          where id = ${boardId}`,
    );
    return loadBoard(tx, a);
  });
}

export function archiveBoard(db: Db, auth: AuthCtx, boardId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertConfigure(await boardAccess(tx, auth, boardId));
    await tx.execute(sql`update ops_board set archived_at = now() where id = ${boardId}`);
    return { id: boardId, archived: true };
  });
}

// ---------- membros ----------

async function ownerCount(tx: Tx, boardId: string): Promise<number> {
  const r = await tx.execute<{ n: number } & Row>(
    sql`select count(*)::int as n from ops_board_member where board_id = ${boardId} and role = 'owner' and archived_at is null`,
  );
  return r.rows[0]!.n;
}

async function memberRow(tx: Tx, boardId: string, memberId: string) {
  const r = await tx.execute<{ role: OpsBoardRole; person_id: string } & Row>(
    sql`select role, person_id from ops_board_member where id = ${memberId} and board_id = ${boardId} and archived_at is null`,
  );
  if (!r.rows[0]) throw notFound("Membro do quadro");
  return r.rows[0];
}

const lastOwner = () =>
  new RuleError(422, "VALIDATION", "O quadro precisa de ao menos um Responsável.", ["Outro Responsável no quadro"]);

export function addMember(db: Db, auth: AuthCtx, boardId: string, input: OpsMemberInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await boardAccess(tx, auth, boardId);
    assertConfigure(a);
    await assertActivePerson(tx, input.personId, "Membro do quadro");
    const exists = await tx.execute(
      sql`select 1 from ops_board_member where board_id = ${boardId} and person_id = ${input.personId} and archived_at is null`,
    );
    if (exists.rows.length) {
      throw new RuleError(422, "VALIDATION", "Essa pessoa já é membro do quadro.", ["Pessoa que ainda não está no quadro"]);
    }
    const r = await tx.execute<{ id: string } & Row>(
      sql`insert into ops_board_member (board_id, person_id, role) values (${boardId}, ${input.personId}, ${input.role}) returning id`,
    );
    return { id: r.rows[0]!.id, personId: input.personId, role: input.role };
  });
}

export function updateMember(db: Db, auth: AuthCtx, boardId: string, memberId: string, role: OpsBoardRole) {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertConfigure(await boardAccess(tx, auth, boardId));
    const m = await memberRow(tx, boardId, memberId);
    if (m.role === "owner" && role !== "owner" && (await ownerCount(tx, boardId)) <= 1) throw lastOwner();
    await tx.execute(sql`update ops_board_member set role = ${role} where id = ${memberId}`);
    return { id: memberId, role };
  });
}

/** Sai do quadro: os cartões de que era responsável ficam sem responsável. */
export function removeMember(db: Db, auth: AuthCtx, boardId: string, memberId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertConfigure(await boardAccess(tx, auth, boardId));
    const m = await memberRow(tx, boardId, memberId);
    if (m.role === "owner" && (await ownerCount(tx, boardId)) <= 1) throw lastOwner();
    await tx.execute(sql`update ops_board_member set archived_at = now() where id = ${memberId}`);
    await tx.execute(
      sql`update ops_card set owner_person_id = null
          where board_id = ${boardId} and owner_person_id = ${m.person_id} and archived_at is null
            and converted_project_id is null`,
    );
    return { id: memberId, archived: true };
  });
}

// ---------- colunas (OPS-04) ----------

async function columnOf(tx: Tx, auth: AuthCtx, columnId: string) {
  const r = await tx.execute<{ board_id: string; is_done: boolean; name: string } & Row>(
    sql`select board_id, is_done, name from ops_column where id = ${columnId} and archived_at is null`,
  );
  const c = r.rows[0];
  if (!c) throw notFound("Coluna");
  const a = await boardAccess(tx, auth, c.board_id);
  return { ...c, access: a };
}

async function columnKinds(tx: Tx, boardId: string, exceptId: string) {
  const r = await tx.execute<{ done: number; work: number } & Row>(
    sql`select count(*) filter (where is_done)::int as done, count(*) filter (where not is_done)::int as work
        from ops_column where board_id = ${boardId} and archived_at is null and id <> ${exceptId}`,
  );
  return r.rows[0]!;
}

const needsKinds = (missing: string) =>
  new RuleError(422, "OPS-04", "O quadro precisa de ao menos uma coluna de conclusão e uma coluna de trabalho.", [missing]);

export function addColumn(db: Db, auth: AuthCtx, boardId: string, input: OpsColumnInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertConfigure(await boardAccess(tx, auth, boardId));
    const r = await tx.execute<{ id: string } & Row>(
      sql`insert into ops_column (board_id, name, rank, wip_limit, is_done)
          values (${boardId}, ${input.name},
                  (select coalesce(max(rank) + 1, 0) from ops_column where board_id = ${boardId} and archived_at is null),
                  ${input.wipLimit ?? null}, ${input.isDone})
          returning id`,
    );
    return { id: r.rows[0]!.id };
  });
}

export function updateColumn(db: Db, auth: AuthCtx, columnId: string, input: OpsColumnUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const c = await columnOf(tx, auth, columnId);
    assertConfigure(c.access);
    if (input.isDone !== undefined && input.isDone !== c.is_done) {
      const k = await columnKinds(tx, c.board_id, columnId);
      if (c.is_done && !input.isDone && k.done === 0) throw needsKinds("Outra coluna marcada como conclusão");
      if (!c.is_done && input.isDone && k.work === 0) throw needsKinds("Outra coluna de trabalho (não de conclusão)");
    }
    await tx.execute(
      sql`update ops_column set
            name = coalesce(${input.name ?? null}, name),
            wip_limit = case when ${input.wipLimit !== undefined} then ${input.wipLimit ?? null}::int else wip_limit end,
            is_done = coalesce(${input.isDone ?? null}, is_done)
          where id = ${columnId}`,
    );
    return { id: columnId };
  });
}

export function archiveColumn(db: Db, auth: AuthCtx, columnId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const c = await columnOf(tx, auth, columnId);
    assertConfigure(c.access);
    // Cartão convertido também conta: é o vínculo com o projeto e não pode sumir do quadro.
    const cards = await tx.execute<{ n: number } & Row>(
      sql`select count(*)::int as n from ops_card where column_id = ${columnId} and archived_at is null`,
    );
    if (cards.rows[0]!.n > 0) {
      throw new RuleError(422, "OPS-04", `A coluna "${c.name}" ainda tem cartões.`, [
        `Mover os ${cards.rows[0]!.n} cartões da coluna "${c.name}" para outra coluna`,
      ]);
    }
    const k = await columnKinds(tx, c.board_id, columnId);
    if (c.is_done && k.done === 0) throw needsKinds("Outra coluna marcada como conclusão");
    if (!c.is_done && k.work === 0) throw needsKinds("Outra coluna de trabalho (não de conclusão)");
    await tx.execute(sql`update ops_column set archived_at = now() where id = ${columnId}`);
    return { id: columnId, archived: true };
  });
}

export function reorderColumns(db: Db, auth: AuthCtx, boardId: string, columnIds: string[]) {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertConfigure(await boardAccess(tx, auth, boardId));
    const r = await tx.execute<{ id: string } & Row>(
      sql`select id from ops_column where board_id = ${boardId} and archived_at is null`,
    );
    const current = new Set(r.rows.map((x) => x.id));
    if (columnIds.length !== current.size || new Set(columnIds).size !== columnIds.length || !columnIds.every((id) => current.has(id))) {
      throw new RuleError(422, "VALIDATION", "A nova ordem precisa trazer todas as colunas do quadro, uma vez cada.", [
        "Todas as colunas ativas do quadro",
      ]);
    }
    for (const [i, id] of columnIds.entries()) {
      await tx.execute(sql`update ops_column set rank = ${i} where id = ${id}`);
    }
    return { columnIds };
  });
}
