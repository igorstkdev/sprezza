// Product Backlog do Scrum (§3.2, §3.4), fatia 6.
//   SCR-09 Só o PO reordena o Product Backlog.
//   SCR-10 Item só vira Feito com todos os critérios da DoD vigente marcados.
//   SCR-19 Feito é final; defeito vira novo item vinculado.
// Decisão do Igor (07/12/2026): PO, SM e Developers criam itens; só o PO move
// Novo → Refinado e → Descartado. Estimativa (§3.6) segue a prática do projeto.
import { sql } from "drizzle-orm";
import {
  BACKLOG_ITEM_STATUS_LABELS,
  type BacklogItemInput,
  type BacklogItemStatus,
  type BacklogItemUpdate,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { rankAfter, rankBetween } from "../lib/rank.js";
import { syncAgileBlock } from "./hybrid-service.js";
import { TEAM, assertRole, currentDod, scrumAccess, type ScopeRef, type ScrumAccess } from "./scrum-service.js";
import { emitAutomationEvent } from "./automation-events.js";

export interface BacklogItemDto {
  id: string;
  code: string;
  kind: string;
  title: string;
  description: string | null;
  acceptanceCriteria: string | null;
  rank: string;
  estimate: number | null;
  status: BacklogItemStatus;
  sprintId: string | null;
  sprintNumber: number | null;
  sprintState: string | null;
  dodChecks: string[];
  doneAt: string | null;
  parentId: string | null;
  defectOfItemId: string | null;
  returnedCount: number;
}

export async function selectItems(tx: Tx, scopeId: string, where = sql``): Promise<BacklogItemDto[]> {
  const r = await tx.execute<BacklogItemDto & Record<string, unknown>>(
    sql`select i.id, i.code, i.kind::text as kind, i.title, i.description, i.acceptance_criteria as "acceptanceCriteria",
          i.rank, i.estimate::float8 as estimate, i.status::text as status, i.sprint_id as "sprintId",
          s.number as "sprintNumber", s.state::text as "sprintState", i.dod_checks as "dodChecks",
          i.done_at as "doneAt", i.parent_id as "parentId", i.defect_of_item_id as "defectOfItemId",
          i.returned_count as "returnedCount"
        from backlog_item i left join sprint s on s.id = i.sprint_id
        where i.agile_scope_id = ${scopeId} and i.archived_at is null ${where}
        order by i.rank`,
  );
  return r.rows;
}

export async function oneItem(tx: Tx, a: ScrumAccess, id: string, lock = false): Promise<BacklogItemDto> {
  if (lock) await tx.execute(sql`select 1 from backlog_item where id = ${id} for update`);
  const it = (await selectItems(tx, a.scopeId, sql`and i.id = ${id}`))[0];
  if (!it) throw notFound("Item do backlog");
  return it;
}

export const itemLabel = (i: { code: string; title: string }) => `${i.code} — ${i.title}`;

function assertNotDone(it: BacklogItemDto) {
  if (it.status === "done") {
    throw new RuleError(422, "SCR-19", "Item Feito é estado final: não reabre nem muda.", [
      "Registrar o defeito como novo item vinculado",
    ]);
  }
}

/** Estimativa conforme a prática do projeto (§3.6). */
function assertEstimate(a: ScrumAccess, estimate: number | null | undefined) {
  if (estimate == null) return;
  if (a.practices.estimation === "none") {
    throw new RuleError(422, "VALIDATION", "Este projeto não usa estimativa.", ["Sem estimativa"]);
  }
  if (a.practices.estimation === "points" && !a.practices.pointsSequence.includes(estimate)) {
    throw new RuleError(422, "VALIDATION", "Estimativa fora da sequência de pontos do projeto.", [
      `Um destes valores: ${a.practices.pointsSequence.join(", ")}`,
    ]);
  }
}

async function assertSameScope(tx: Tx, a: ScrumAccess, id: string | null | undefined, label: string) {
  if (!id) return null;
  const r = await tx.execute<{ status: string } & Record<string, unknown>>(
    sql`select status::text as status from backlog_item where id = ${id} and agile_scope_id = ${a.scopeId} and archived_at is null`,
  );
  if (!r.rows[0]) throw new RuleError(422, "VALIDATION", `${label} inválido.`, [`${label} deste projeto`]);
  return r.rows[0].status;
}

export function listBacklog(db: Db, auth: AuthCtx, projectId: ScopeRef) {
  return withTx(db, dbCtx(auth), async (tx) => selectItems(tx, (await scrumAccess(tx, auth, projectId)).scopeId));
}

/** Item com o histórico de cada sprint em que esteve (SCR-15). */
export function getItem(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    const it = await oneItem(tx, a, id);
    const h = await tx.execute<{ sprintId: string; sprintNumber: number; outcome: string | null; addedMidSprint: boolean } & Record<string, unknown>>(
      sql`select si.sprint_id as "sprintId", s.number as "sprintNumber", si.outcome::text as outcome,
            si.added_mid_sprint as "addedMidSprint"
          from sprint_item si join sprint s on s.id = si.sprint_id
          where si.backlog_item_id = ${id} and si.archived_at is null order by s.number`,
    );
    return { ...it, history: h.rows };
  });
}

export function createItem(db: Db, auth: AuthCtx, projectId: ScopeRef, input: BacklogItemInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "cria itens do backlog");
    assertEstimate(a, input.estimate);
    await assertSameScope(tx, a, input.parentId, "Item pai");
    // Decisão do Igor (07/12/2026): o defeito se liga a qualquer item do backlog.
    await assertSameScope(tx, a, input.defectOfItemId, "Item de origem do defeito");
    // Código e rank sob lock do escopo (dois itens criados juntos não colidem).
    await tx.execute(sql`select 1 from agile_scope where id = ${a.scopeId} for update`);
    const m = await tx.execute<{ n: number; rank: string | null } & Record<string, unknown>>(
      sql`select count(*)::int + 1 as n, max(rank) as rank from backlog_item where agile_scope_id = ${a.scopeId}`,
    );
    const code = `ITM-${String(m.rows[0]!.n).padStart(3, "0")}`;
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into backlog_item (agile_scope_id, code, parent_id, kind, title, description, acceptance_criteria, rank,
                                    estimate, defect_of_item_id)
          values (${a.scopeId}, ${code}, ${input.parentId ?? null}, ${input.kind}, ${input.title}, ${input.description ?? null},
                  ${input.acceptanceCriteria ?? null}, ${rankAfter(m.rows[0]!.rank)},
                  ${input.estimate == null ? null : String(input.estimate)}, ${input.defectOfItemId ?? null})
          returning id`,
    );
    await syncAgileBlock(tx, a);
    // Fatia 10: gatilho do motor de automações (item criado).
    await emitAutomationEvent(tx, { projectId: a.projectId, kind: "task_created", entityType: "backlog_item", entityId: r.rows[0]!.id, name: input.title });
    return oneItem(tx, a, r.rows[0]!.id);
  });
}

export function updateItem(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, input: BacklogItemUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "edita itens do backlog");
    const it = await oneItem(tx, a, id, true);
    assertNotDone(it);
    if (it.status === "discarded") throw new RuleError(422, "VALIDATION", "Item descartado não é editado.", ["Item não descartado"]);
    if (input.estimate !== undefined) assertEstimate(a, input.estimate);
    if (input.parentId) {
      if (input.parentId === id) throw new RuleError(422, "VALIDATION", "O item não é pai de si mesmo.", ["Outro item como pai"]);
      await assertSameScope(tx, a, input.parentId, "Item pai");
    }
    const set: ReturnType<typeof sql>[] = [];
    if (input.title !== undefined) set.push(sql`title = ${input.title}`);
    if (input.kind !== undefined) set.push(sql`kind = ${input.kind}`);
    if (input.description !== undefined) set.push(sql`description = ${input.description ?? null}`);
    if (input.acceptanceCriteria !== undefined) set.push(sql`acceptance_criteria = ${input.acceptanceCriteria ?? null}`);
    if (input.estimate !== undefined) set.push(sql`estimate = ${input.estimate == null ? null : String(input.estimate)}`);
    if (input.parentId !== undefined) set.push(sql`parent_id = ${input.parentId ?? null}`);
    if (set.length) await tx.execute(sql`update backlog_item set ${sql.join(set, sql`, `)} where id = ${id}`);
    await syncAgileBlock(tx, a);
    return oneItem(tx, a, id);
  });
}

/** Novo → Refinado: só o PO (decisão do Igor). */
export function refineItem(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["po"], "marca o item como Refinado");
    const it = await oneItem(tx, a, id, true);
    if (it.status !== "new") {
      throw new RuleError(422, "VALIDATION", "Só item Novo passa a Refinado.", [
        `Item Novo (situação atual: ${BACKLOG_ITEM_STATUS_LABELS[it.status]})`,
      ]);
    }
    await tx.execute(sql`update backlog_item set status = 'refined' where id = ${id}`);
    return oneItem(tx, a, id);
  });
}

/** Novo ou Refinado → Descartado: só o PO (§3.4, decisão do Igor). */
export function discardItem(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["po"], "descarta itens");
    const it = await oneItem(tx, a, id, true);
    assertNotDone(it);
    if (it.status !== "new" && it.status !== "refined") {
      throw new RuleError(422, "VALIDATION", "Só item Novo ou Refinado é descartado.", [
        `Item fora da sprint (situação atual: ${BACKLOG_ITEM_STATUS_LABELS[it.status]})`,
      ]);
    }
    await tx.execute(sql`update backlog_item set status = 'discarded' where id = ${id}`);
    await syncAgileBlock(tx, a);
    return oneItem(tx, a, id);
  });
}

/** SCR-09: só o PO reordena. `afterItemId` null = topo do backlog. */
export function moveItem(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, afterItemId: string | null) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["po"], "ordena o Product Backlog", "SCR-09");
    await tx.execute(sql`select 1 from agile_scope where id = ${a.scopeId} for update`);
    const it = await oneItem(tx, a, id);
    if (it.status === "done" || it.status === "discarded") {
      throw new RuleError(422, "VALIDATION", "Item Feito ou descartado não muda de posição.", ["Item ainda no Product Backlog"]);
    }
    const list = (await selectItems(tx, a.scopeId)).filter((i) => i.id !== id);
    const idx = afterItemId === null ? -1 : list.findIndex((i) => i.id === afterItemId);
    if (afterItemId !== null && idx < 0) throw new RuleError(422, "VALIDATION", "Posição inválida.", ["Item deste backlog"]);
    const before = idx >= 0 ? list[idx]!.rank : null;
    const after = list[idx + 1]?.rank ?? null;
    await tx.execute(sql`update backlog_item set rank = ${rankBetween(before, after)} where id = ${id}`);
    return oneItem(tx, a, id);
  });
}

/** O item está numa sprint em andamento (trabalho do Sprint Backlog). */
function assertInActiveSprint(it: BacklogItemDto) {
  assertNotDone(it);
  if (it.sprintState !== "active") {
    throw new RuleError(422, "VALIDATION", "O item não está numa sprint em andamento.", ["Item da sprint em andamento"]);
  }
}

/** Critérios da DoD vigente marcados no item. */
export function setDodChecks(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, checked: string[]) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "marca a Definition of Done");
    const it = await oneItem(tx, a, id, true);
    assertInActiveSprint(it);
    const dod = await currentDod(tx, a.scopeId);
    const valid = new Set((dod?.criteria ?? []).map((c) => c.id));
    const bad = checked.filter((c) => !valid.has(c));
    if (bad.length) throw new RuleError(422, "VALIDATION", "Critério fora da DoD vigente.", ["Critérios da DoD vigente"]);
    await tx.execute(sql`update backlog_item set dod_checks = ${JSON.stringify([...new Set(checked)])}::jsonb where id = ${id}`);
    return oneItem(tx, a, id);
  });
}

/** §3.4: na sprint, A fazer ↔ Em andamento. Feito tem rota própria e é final (SCR-19). */
export function setWorkStatus(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, status: "todo" | "in_progress") {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "move itens da sprint");
    const it = await oneItem(tx, a, id, true);
    assertInActiveSprint(it);
    if (it.status !== status) await tx.execute(sql`update backlog_item set status = ${status} where id = ${id}`);
    return oneItem(tx, a, id);
  });
}

/** SCR-10: Feito só com todos os critérios da DoD vigente marcados. */
export function markDone(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "marca itens como Feitos");
    const it = await oneItem(tx, a, id, true);
    assertInActiveSprint(it);
    const dod = await currentDod(tx, a.scopeId);
    const checked = new Set(it.dodChecks);
    const pending = (dod?.criteria ?? []).filter((c) => !checked.has(c.id)).map((c) => c.text);
    if (!dod || pending.length) {
      throw new RuleError(422, "SCR-10", "O item só vira Feito com toda a Definition of Done cumprida.", pending.length ? pending : ["Definition of Done vigente"]);
    }
    await tx.execute(
      sql`update backlog_item set status = 'done', done_at = now(), done_dod_version = ${dod.version} where id = ${id}`,
    );
    await syncAgileBlock(tx, a);
    return oneItem(tx, a, id);
  });
}
