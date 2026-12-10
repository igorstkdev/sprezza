// Fatia 11 — cartões do Quadro Operacional (§6.2): criar, editar, mover com WIP
// (OPS-01/02), GUT, arquivar, converter em projeto (OPS-05) e métricas (OPS-03).
// O movimento é gravado pelo banco (trigger ops_card_track_move); o serviço só
// troca a coluna. Sem apontamento de horas no cartão na v1 (decisão do Igor, 10/12/2026).
import { sql } from "drizzle-orm";
import {
  OPS_THROUGHPUT_WEEKS,
  type GutInput,
  type OpsCardConvertInput,
  type OpsCardInput,
  type OpsCardUpdate,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { notFound, RuleError } from "../lib/errors.js";
import { textArray } from "../lib/format.js";
import { boardMetrics, type MetricsCard } from "../lib/ops-metrics.js";
import { assertWork, boardAccess, policyWip, type BoardAccess } from "./ops-board-service.js";
import { createProject } from "./project-service.js";
import { recomputeHealth } from "./health-service.js";
import { orgToday } from "./simple-rules-service.js";

type Row = Record<string, unknown>;

async function cardOf(tx: Tx, auth: AuthCtx, cardId: string) {
  const r = await tx.execute<{ id: string; board_id: string; column_id: string; converted_project_id: string | null } & Row>(
    sql`select id, board_id, column_id, converted_project_id from ops_card where id = ${cardId} and archived_at is null`,
  );
  const c = r.rows[0];
  if (!c) throw notFound("Cartão");
  const access = await boardAccess(tx, auth, c.board_id);
  return { ...c, access };
}

/** OPS-05: cartão convertido é somente leitura. */
function assertNotConverted(c: { converted_project_id: string | null }) {
  if (!c.converted_project_id) return;
  throw new RuleError(422, "OPS-05", "Este cartão virou projeto e agora é somente leitura.", [
    "Acompanhar a demanda pelo projeto criado a partir do cartão",
  ]);
}

/** Responsável do cartão: pessoa ativa e membro do quadro. */
async function assertOwnerIsMember(tx: Tx, boardId: string, personId: string | null | undefined) {
  if (!personId) return;
  const r = await tx.execute(
    sql`select 1 from ops_board_member m join person p on p.id = m.person_id
        where m.board_id = ${boardId} and m.person_id = ${personId} and m.archived_at is null
          and p.active and p.archived_at is null`,
  );
  if (!r.rows.length) {
    throw new RuleError(422, "VALIDATION", "O responsável do cartão precisa ser membro ativo do quadro.", [
      "Responsável entre os membros do quadro",
    ]);
  }
}

/** OPS-01/02: com WIP ligado (no quadro ou pela política), coluna no limite não recebe cartão. */
async function assertWipRoom(tx: Tx, boardId: string, columnId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ops_column:${columnId}`}, 0))`);
  const r = await tx.execute<{ name: string; wip_limit: number | null; wip: boolean; n: number } & Row>(
    sql`select c.name, c.wip_limit, b.wip_enforced as wip,
               (select count(*)::int from ops_card k
                 where k.column_id = c.id and k.archived_at is null and k.converted_project_id is null) as n
        from ops_column c join ops_board b on b.id = c.board_id
        where c.id = ${columnId} and c.board_id = ${boardId} and c.archived_at is null`,
  );
  const c = r.rows[0];
  if (!c) throw new RuleError(422, "VALIDATION", "Coluna de destino inválida.", ["Coluna ativa deste quadro"]);
  if (c.wip_limit === null || c.n < c.wip_limit) return;
  if (!c.wip && !(await policyWip(tx))) return;
  throw new RuleError(422, "OPS-01", `A coluna "${c.name}" está no limite de WIP.`, [
    `Coluna "${c.name}": limite de ${c.wip_limit} ${c.wip_limit === 1 ? "cartão" : "cartões"}, já tem ${c.n}`,
    "Concluir ou mover um cartão desta coluna antes",
  ]);
}

export function createCard(db: Db, auth: AuthCtx, boardId: string, input: OpsCardInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await boardAccess(tx, auth, boardId);
    assertWork(a);
    await assertOwnerIsMember(tx, boardId, input.ownerPersonId);
    const first = await tx.execute<{ id: string } & Row>(
      sql`select id from ops_column where board_id = ${boardId} and archived_at is null order by rank, created_at limit 1`,
    );
    const columnId = first.rows[0]!.id;
    await assertWipRoom(tx, boardId, columnId);
    const r = await tx.execute<{ id: string } & Row>(
      sql`insert into ops_card (board_id, column_id, title, requester, owner_person_id, priority, due_date, tags)
          values (${boardId}, ${columnId}, ${input.title}, ${input.requester ?? null}, ${input.ownerPersonId ?? null},
                  ${input.priority}, ${input.dueDate ?? null}, ${textArray(input.tags)})
          returning id`,
    );
    return { id: r.rows[0]!.id, columnId };
  });
}

export function updateCard(db: Db, auth: AuthCtx, cardId: string, input: OpsCardUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const c = await cardOf(tx, auth, cardId);
    assertWork(c.access);
    assertNotConverted(c);
    if (input.ownerPersonId) await assertOwnerIsMember(tx, c.board_id, input.ownerPersonId);
    const has = (k: keyof OpsCardUpdate) => input[k] !== undefined;
    await tx.execute(
      sql`update ops_card set
            title = coalesce(${input.title ?? null}, title),
            requester = case when ${has("requester")} then ${input.requester ?? null} else requester end,
            owner_person_id = case when ${has("ownerPersonId")} then ${input.ownerPersonId ?? null}::uuid else owner_person_id end,
            priority = coalesce(${input.priority ?? null}::ops_card_priority, priority),
            due_date = case when ${has("dueDate")} then ${input.dueDate ?? null}::date else due_date end,
            tags = case when ${has("tags")} then ${textArray(input.tags ?? [])} else tags end
          where id = ${cardId}`,
    );
    return { id: cardId };
  });
}

export function moveCard(db: Db, auth: AuthCtx, cardId: string, columnId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const c = await cardOf(tx, auth, cardId);
    assertWork(c.access);
    assertNotConverted(c);
    if (c.column_id === columnId) return { id: cardId, columnId };
    await assertWipRoom(tx, c.board_id, columnId);
    await tx.execute(sql`update ops_card set column_id = ${columnId} where id = ${cardId}`);
    return { id: cardId, columnId };
  });
}

export function archiveCard(db: Db, auth: AuthCtx, cardId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const c = await cardOf(tx, auth, cardId);
    assertWork(c.access);
    assertNotConverted(c);
    await tx.execute(sql`update ops_card set archived_at = now() where id = ${cardId}`);
    return { id: cardId, archived: true };
  });
}

/** GUT do cartão (§7.3): score gerado no banco, nunca digitado. */
export function setCardGut(db: Db, auth: AuthCtx, cardId: string, input: GutInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const c = await cardOf(tx, auth, cardId);
    assertWork(c.access);
    assertNotConverted(c);
    const r = await tx.execute<{ gravity: number; urgency: number; trend: number; score: number } & Row>(
      sql`insert into gut_score (ops_board_id, entity_type, entity_id, gravity, urgency, trend)
          values (${c.board_id}, 'ops_card', ${cardId}, ${input.gravity}, ${input.urgency}, ${input.trend})
          on conflict (entity_type, entity_id)
          do update set gravity = excluded.gravity, urgency = excluded.urgency, trend = excluded.trend, archived_at = null
          returning gravity, urgency, trend, score`,
    );
    return { entityType: "ops_card", entityId: cardId, ...r.rows[0]! };
  });
}

/**
 * OPS-05: o cartão vira projeto Simples ou Tradicional (§6.2). Quem converte
 * precisa poder criar projeto e ver o quadro. O projeto nasce pela mesma regra
 * de criação (`createProject`, num savepoint desta transação) e o vínculo é
 * gravado na mesma transação: ou os dois, ou nenhum.
 */
export function convertCard(db: Db, auth: AuthCtx, cardId: string, input: OpsCardConvertInput) {
  assertCan(auth, "createProject");
  return withTx(db, dbCtx(auth), async (tx) => {
    await cardOf(tx, auth, cardId);
    // Duas conversões ao mesmo tempo: a segunda espera e vê o cartão já convertido.
    await tx.execute(sql`select 1 from ops_card where id = ${cardId} for update`);
    const fresh = await tx.execute<{ p: string | null } & Row>(sql`select converted_project_id as p from ops_card where id = ${cardId}`);
    assertNotConverted({ converted_project_id: fresh.rows[0]!.p });
    const project = await createProject(tx as unknown as Db, auth, input);
    await tx.execute(sql`update ops_card set converted_project_id = ${project.id} where id = ${cardId}`);
    if (input.type === "traditional") await recomputeHealth(tx, project.id, await orgToday(tx));
    return project;
  });
}

export function getMetrics(db: Db, auth: AuthCtx, boardId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a: BoardAccess = await boardAccess(tx, auth, boardId);
    const env = (
      await tx.execute<{ tz: string; now: string } & Row>(
        sql`select o.timezone as tz, to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now
            from organization o where o.id = app_org_id()`,
      )
    ).rows[0]!;
    const cols = await tx.execute<{ id: string; name: string; rank: number; is_done: boolean; archived: boolean } & Row>(
      sql`select id, name, rank, is_done, archived_at is not null as archived from ops_column where board_id = ${a.boardId}`,
    );
    const iso = (col: string) => sql.raw(`to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);
    const cards = await tx.execute<{ id: string; title: string; column_id: string; converted_project_id: string | null; created_at: string } & Row>(
      sql`select id, title, column_id, converted_project_id, ${iso("created_at")} as created_at
          from ops_card where board_id = ${a.boardId} and archived_at is null`,
    );
    const moves = await tx.execute<{ card_id: string; to_column_id: string; moved_at: string } & Row>(
      sql`select m.card_id, m.to_column_id, ${iso("m.moved_at")} as moved_at
          from ops_card_move m join ops_card c on c.id = m.card_id
          where c.board_id = ${a.boardId} and c.archived_at is null
          order by m.moved_at, m.id`,
    );
    const byCard = new Map<string, MetricsCard["moves"]>();
    for (const m of moves.rows) {
      const list = byCard.get(m.card_id) ?? [];
      list.push({ toColumnId: m.to_column_id, movedAt: m.moved_at });
      byCard.set(m.card_id, list);
    }
    const columns = cols.rows.map((c) => ({
      id: c.id,
      // coluna arquivada nunca é a "primeira coluna"
      rank: c.archived ? Number.MAX_SAFE_INTEGER : c.rank,
      isDone: c.is_done,
    }));
    const m = boardMetrics(
      cards.rows.map((c) => ({
        id: c.id,
        title: c.title,
        columnId: c.column_id,
        convertedProjectId: c.converted_project_id,
        createdAt: c.created_at,
        moves: byCard.get(c.id) ?? [],
      })),
      columns,
      env.now,
      env.tz,
      OPS_THROUGHPUT_WEEKS,
    );
    const names = new Map(cols.rows.map((c) => [c.id, c.name]));
    return { ...m, aging: m.aging.map((x) => ({ ...x, columnName: names.get(x.columnId) ?? "" })) };
  });
}
