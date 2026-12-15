// Sprint do Scrum (§3.3, §3.4): máquina de estados. Estado muda só por estas
// funções de transição.
//
//   planning ─start─▶ active ─openReview─▶ review ─openRetro─▶ retro ─close─▶ closed
//       └──────────────┴─cancel (PO)─▶ cancelled
//
// Regras: SCR-02, 03, 04, 05, 06, 07, 08, 11, 12, 13, 14, 15, 16, 17, 18, 20.
// Decisões do Igor (07/12/2026): iniciar é do Scrum Team (PO, SM ou Developer);
// abrir Review, abrir Retro e encerrar são do SM; o SM registra a Retro e depois
// encerra; cancelada é final e não passa por Review; timebox proporcional à
// duração da sprint (Daily sempre 15 min); datas sugeridas pela duração padrão
// e editáveis até o início; o PMO não faz transição de método.
import { sql } from "drizzle-orm";
import {
  BACKLOG_ITEM_STATUS_LABELS,
  SPRINT_EVENT_KIND_LABELS,
  SPRINT_EVENT_TIMEBOX_MONTH_MINUTES,
  SPRINT_STATE_LABELS,
  type BacklogItemStatus,
  type ReviewInput,
  type RetroInput,
  type RuleWarning,
  type SprintEventInput,
  type SprintEventKind,
  type SprintPlanningInput,
  type SprintState,
} from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { brDate, pgUuidArray } from "../lib/format.js";
import { raiseAlert, resolveAlert } from "./alert-service.js";
import { itemLabel, oneItem, selectItems, type BacklogItemDto } from "./backlog-service.js";
import { assertActivePerson } from "./project-service.js";
import {
  OPEN_IMPEDIMENT,
  TEAM,
  assertRole,
  currentDod,
  scrumAccess,
  type ScopeRef,
  selectImpediments,
  type ScrumAccess,
} from "./scrum-service.js";
import { orgToday } from "./simple-rules-service.js";
import { assertPackageCanSprint, evaluateSprintsBeyondPackage, syncAgileBlock } from "./hybrid-service.js";
import { notifyAssigned } from "./notification-service.js";

export interface SprintDto {
  id: string;
  number: number;
  goal: string | null;
  plan: string | null;
  startDate: string;
  endDate: string;
  state: SprintState;
  startedAt: string | null;
  closedAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
}

const SPRINT_COLS = sql`s.id, s.number, s.goal, s.plan, s.start_date::text as "startDate", s.end_date::text as "endDate",
  s.state::text as state, s.started_at as "startedAt", s.closed_at as "closedAt", s.cancelled_by as "cancelledBy",
  s.cancel_reason as "cancelReason"`;

async function loadSprint(tx: Tx, a: ScrumAccess, id: string, lock = false): Promise<SprintDto> {
  const r = await tx.execute<SprintDto & Record<string, unknown>>(
    sql`select ${SPRINT_COLS} from sprint s where s.id = ${id} and s.agile_scope_id = ${a.scopeId} and s.archived_at is null
        ${lock ? sql`for update` : sql``}`,
  );
  if (!r.rows[0]) throw notFound("Sprint");
  return r.rows[0];
}

function assertState(sp: SprintDto, allowed: SprintState[], what: string) {
  if (!allowed.includes(sp.state)) {
    throw new RuleError(422, "VALIDATION", `A Sprint ${sp.number} está ${SPRINT_STATE_LABELS[sp.state].toLowerCase()}: ${what}.`, [
      `Sprint ${allowed.map((s) => SPRINT_STATE_LABELS[s].toLowerCase()).join(" ou ")}`,
    ]);
  }
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const addMonth = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m, d)); // mês seguinte (Date ajusta 31 → 1º do outro)
  if (t.getUTCDate() !== d) t.setUTCDate(0); // como o Postgres: 31/01 + 1 mês = 28/02
  return t.toISOString().slice(0, 10);
};

/** SCR-05: duração de até 1 mês (término antes de início + 1 mês). */
function assertDates(start: string, end: string) {
  if (end < start) throw new RuleError(422, "VALIDATION", "Período da sprint inválido.", ["Término em ou após o início"]);
  if (end >= addMonth(start)) {
    throw new RuleError(422, "SCR-05", "A sprint dura no máximo 1 mês.", [`Término até ${brDate(addDays(addMonth(start), -1))}`]);
  }
}

// ---------------------------------------------------------------- SCR-20 timebox

export function fmtMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
}

/** Limite proporcional à duração (decisão do Igor): teto × dias corridos / 30; Daily sempre 15 min. */
export function timeboxLimit(kind: SprintEventKind, sprintDays: number): number {
  const month = SPRINT_EVENT_TIMEBOX_MONTH_MINUTES[kind];
  if (kind === "daily") return month;
  return Math.floor((month * Math.min(sprintDays, 30)) / 30);
}

async function recordEvent(
  tx: Tx,
  a: ScrumAccess,
  sp: SprintDto,
  kind: SprintEventKind,
  input: SprintEventInput,
  data: Record<string, unknown> = {},
): Promise<{ event: Record<string, unknown>; warnings: RuleWarning[] }> {
  const today = await orgToday(tx);
  if (input.heldOn > today) {
    throw new RuleError(422, "VALIDATION", "O evento não pode ter data futura.", [`Data até ${brDate(today)}`]);
  }
  if (input.heldOn < sp.startDate && kind !== "planning") {
    throw new RuleError(422, "VALIDATION", "O evento é da sprint.", [`Data a partir de ${brDate(sp.startDate)}`]);
  }
  const values = sql`${sp.id}, ${kind}, ${input.heldOn}, ${input.durationMinutes}, ${input.notes ?? null}, ${JSON.stringify(data)}::jsonb`;
  const r =
    kind === "daily"
      ? await tx.execute<{ id: string } & Record<string, unknown>>(
          sql`insert into sprint_event (sprint_id, kind, held_on, duration_minutes, notes, data) values (${values}) returning id`,
        )
      : await tx.execute<{ id: string } & Record<string, unknown>>(
          sql`insert into sprint_event (sprint_id, kind, held_on, duration_minutes, notes, data) values (${values})
              on conflict (sprint_id, kind) where kind <> 'daily' and archived_at is null
              do update set held_on = excluded.held_on, duration_minutes = excluded.duration_minutes,
                            notes = excluded.notes, data = excluded.data
              returning id`,
        );
  const id = r.rows[0]!.id;
  const warnings: RuleWarning[] = [];
  const limit = timeboxLimit(kind, daysBetween(sp.startDate, sp.endDate) + 1);
  if (input.durationMinutes > limit) {
    const message = `${SPRINT_EVENT_KIND_LABELS[kind]} da Sprint ${sp.number} durou ${fmtMinutes(input.durationMinutes)}; o timebox desta sprint é ${fmtMinutes(limit)}.`;
    await raiseAlert(tx, {
      ruleCode: "SCR-20", severity: "warning", title: message, entityType: "sprint_event", entityId: id,
      projectId: a.projectId, ownerPersonId: a.smId,
    });
    warnings.push({ code: "SCR-20", message });
  } else {
    await resolveAlert(tx, "SCR-20", id);
  }
  const ev = await tx.execute(
    sql`select id, kind::text as kind, held_on::text as "heldOn", duration_minutes as "durationMinutes", notes, data
        from sprint_event where id = ${id}`,
  );
  return { event: ev.rows[0]!, warnings };
}

// ---------------------------------------------------------------- SCR-17

interface RetroActionDto {
  id: string;
  sprintId: string;
  description: string;
  ownerPersonId: string | null;
  ownerName: string | null;
  backlogItemId: string | null;
  backlogItemCode: string | null;
  status: string;
}

async function retroActions(tx: Tx, where: ReturnType<typeof sql>): Promise<RetroActionDto[]> {
  const r = await tx.execute<RetroActionDto & Record<string, unknown>>(
    sql`select ra.id, ra.sprint_id as "sprintId", ra.description, ra.owner_person_id as "ownerPersonId", pe.name as "ownerName",
          ra.backlog_item_id as "backlogItemId", b.code as "backlogItemCode", ra.status::text as status
        from retro_action ra
        left join person pe on pe.id = ra.owner_person_id
        left join backlog_item b on b.id = ra.backlog_item_id
        where ra.archived_at is null and ${where}
        order by ra.created_at`,
  );
  return r.rows;
}

/** Ações da Retro da última sprint encerrada antes desta. */
async function previousActions(tx: Tx, a: ScrumAccess, sp: SprintDto): Promise<{ number: number | null; actions: RetroActionDto[] }> {
  const prev = await tx.execute<{ id: string; number: number } & Record<string, unknown>>(
    sql`select id, number from sprint where agile_scope_id = ${a.scopeId} and number < ${sp.number} and state = 'closed'
        and archived_at is null order by number desc limit 1`,
  );
  const p = prev.rows[0];
  if (!p) return { number: null, actions: [] };
  return { number: p.number, actions: await retroActions(tx, sql`ra.sprint_id = ${p.id}`) };
}

/** SCR-17: se nenhuma ação da Retro anterior entrou no Sprint Backlog, alerta. */
async function scr17(tx: Tx, a: ScrumAccess, sp: SprintDto): Promise<RuleWarning[]> {
  const prev = await previousActions(tx, a, sp);
  if (!prev.actions.length) return [];
  const inSprint = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`select backlog_item_id as id from sprint_item where sprint_id = ${sp.id} and archived_at is null`,
  );
  const ids = new Set(inSprint.rows.map((x) => x.id));
  if (prev.actions.some((x) => x.backlogItemId && ids.has(x.backlogItemId))) return [];
  return [{
    code: "SCR-17",
    message: `Nenhuma ação de melhoria da Retro da Sprint ${prev.number} entrou no Sprint Backlog.`,
  }];
}

// ---------------------------------------------------------------- leitura

export function listSprints(db: Db, auth: AuthCtx, projectId: ScopeRef) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    const r = await tx.execute<SprintDto & Record<string, unknown>>(
      sql`select ${SPRINT_COLS} from sprint s where s.agile_scope_id = ${a.scopeId} and s.archived_at is null order by s.number desc`,
    );
    return r.rows;
  });
}

async function sprintItems(tx: Tx, a: ScrumAccess, sp: SprintDto) {
  const r = await tx.execute<{ id: string; outcome: string | null; addedMidSprint: boolean; renegotiationNote: string | null } & Record<string, unknown>>(
    sql`select si.backlog_item_id as id, si.outcome::text as outcome, si.added_mid_sprint as "addedMidSprint",
          si.renegotiation_note as "renegotiationNote"
        from sprint_item si where si.sprint_id = ${sp.id} and si.archived_at is null`,
  );
  const meta = new Map(r.rows.map((x) => [x.id, x]));
  const items = await selectItems(tx, a.scopeId, sql`and i.id = any(${pgUuidArray([...meta.keys()])}::uuid[])`);
  return items.map((i) => ({ ...i, outcome: meta.get(i.id)!.outcome, addedMidSprint: meta.get(i.id)!.addedMidSprint, renegotiationNote: meta.get(i.id)!.renegotiationNote }));
}

async function detail(tx: Tx, a: ScrumAccess, id: string) {
  const sp = await loadSprint(tx, a, id);
  const events = await tx.execute(
    sql`select id, kind::text as kind, held_on::text as "heldOn", duration_minutes as "durationMinutes", notes, data
        from sprint_event where sprint_id = ${id} and archived_at is null order by held_on, created_at`,
  );
  const impediments = await selectImpediments(tx, a.scopeId, sql`and i.sprint_id = ${id}`);
  const prev = await previousActions(tx, a, sp);
  return {
    sprint: sp,
    items: await sprintItems(tx, a, sp),
    events: events.rows,
    impediments,
    // SCR-18: aberto fica visível até ser resolvido, inclusive o de sprint anterior.
    openImpediments: ["closed", "cancelled"].includes(sp.state)
      ? []
      : await selectImpediments(tx, a.scopeId, OPEN_IMPEDIMENT),
    retroActions: await retroActions(tx, sql`ra.sprint_id = ${id}`),
    previousSprintNumber: prev.number,
    previousRetroActions: prev.actions,
    dod: await currentDod(tx, a.scopeId),
    warnings: sp.state === "planning" ? await scr17(tx, a, sp) : [],
  };
}

export function getSprint(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => detail(tx, await scrumAccess(tx, auth, projectId), id));
}

// ---------------------------------------------------------------- Planning

/** SCR-02 (DoD), SCR-04 (uma sprint aberta) e SCR-16 (anterior encerrada). */
export function openPlanning(db: Db, auth: AuthCtx, projectId: ScopeRef) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "abre a Planning");
    await assertPackageCanSprint(tx, a);
    await tx.execute(sql`select 1 from agile_scope where id = ${a.scopeId} for update`);
    const open = await tx.execute<{ number: number; state: SprintState } & Record<string, unknown>>(
      sql`select number, state::text as state from sprint
          where agile_scope_id = ${a.scopeId} and state in ('planning', 'active', 'review', 'retro') and archived_at is null`,
    );
    const o = open.rows[0];
    if (o) {
      const label = `Encerrar a Sprint ${o.number} (situação atual: ${SPRINT_STATE_LABELS[o.state]})`;
      if (o.state === "review" || o.state === "retro") {
        throw new RuleError(422, "SCR-16", "A próxima Planning só abre depois do encerramento da sprint anterior.", [label]);
      }
      throw new RuleError(422, "SCR-04", "Já existe uma sprint aberta neste Scrum Team.", [label]);
    }
    if (!(await currentDod(tx, a.scopeId))) {
      throw new RuleError(422, "SCR-02", "A primeira Planning exige uma Definition of Done vigente.", [
        "Definition of Done vigente (PO, SM ou PMO publicam)",
      ]);
    }
    const last = await tx.execute<{ n: number; end: string | null } & Record<string, unknown>>(
      sql`select coalesce(max(number), 0)::int as n, max(end_date)::text as "end" from sprint where agile_scope_id = ${a.scopeId}`,
    );
    const today = await orgToday(tx);
    const prevEnd = last.rows[0]!.end;
    const start = prevEnd && addDays(prevEnd, 1) > today ? addDays(prevEnd, 1) : today;
    const end = addDays(start, a.sprintLengthDays - 1);
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into sprint (agile_scope_id, number, start_date, end_date) values (${a.scopeId}, ${last.rows[0]!.n + 1}, ${start}, ${end})
          returning id`,
    );
    return loadSprint(tx, a, r.rows[0]!.id);
  });
}

/** Sprint Goal, plano e datas. Goal e datas só na Planning (SCR-05, SCR-06); o plano é dos Developers. */
export function updatePlanning(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, input: SprintPlanningInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "edita a sprint");
    const sp = await loadSprint(tx, a, id, true);
    const goal = input.goal !== undefined ? input.goal ?? null : sp.goal;
    const plan = input.plan !== undefined ? input.plan ?? null : sp.plan;
    const start = input.startDate ?? sp.startDate;
    const end = input.endDate ?? sp.endDate;
    if (sp.state !== "planning") {
      if (goal !== sp.goal) {
        throw new RuleError(422, "SCR-06", "O Sprint Goal não muda depois do início da sprint.", ["Sprint em planejamento"]);
      }
      if (start !== sp.startDate || end !== sp.endDate) {
        throw new RuleError(422, "SCR-05", "As datas da sprint não mudam depois do início.", ["Sprint em planejamento"]);
      }
      assertState(sp, ["active"], "o plano não muda mais");
    } else {
      assertDates(start, end);
    }
    await tx.execute(
      sql`update sprint set goal = ${goal}, plan = ${plan}, start_date = ${start}, end_date = ${end} where id = ${id}`,
    );
    return loadSprint(tx, a, id);
  });
}

/**
 * Item na sprint. Na Planning, qualquer pessoa do Scrum Team seleciona itens
 * Refinados. Durante a execução, só o PO, com registro da renegociação (SCR-08).
 */
export function addItem(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, itemId: string, note: string | null | undefined) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    const sp = await loadSprint(tx, a, id, true);
    let mid = false;
    if (sp.state === "active") {
      assertRole(auth, a, ["po"], "inclui item na sprint em andamento, renegociando o escopo", "SCR-08");
      if (!note?.trim()) {
        throw new RuleError(422, "SCR-08", "Item no meio da sprint exige o registro da renegociação.", ["Registro da renegociação"]);
      }
      mid = true;
    } else {
      assertRole(auth, a, TEAM, "seleciona itens na Planning");
      assertState(sp, ["planning"], "não recebe itens");
    }
    const it = await oneItem(tx, a, itemId, true);
    if (it.status !== "refined") {
      throw new RuleError(422, "VALIDATION", "Só item Refinado entra na sprint.", [
        `${itemLabel(it)} Refinado (situação atual: ${BACKLOG_ITEM_STATUS_LABELS[it.status]})`,
      ]);
    }
    if (mid) await setAuditTag(tx, "method_action", note!.trim());
    await tx.execute(sql`update backlog_item set status = 'todo', sprint_id = ${id} where id = ${itemId}`);
    await tx.execute(
      sql`insert into sprint_item (sprint_id, backlog_item_id, added_mid_sprint, renegotiated_by_po_id, renegotiation_note)
          values (${id}, ${itemId}, ${mid}, ${mid ? auth.personId : null}, ${mid ? note!.trim() : null})
          on conflict (sprint_id, backlog_item_id) where archived_at is null do nothing`,
    );
    if (mid) await setAuditTag(tx, null, null);
    return oneItem(tx, a, itemId);
  });
}

/** Tira o item da sprint ainda na Planning: volta a Refinado. */
export function removeItem(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, itemId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "edita a seleção da Planning");
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["planning"], "a seleção não muda mais");
    const it = await oneItem(tx, a, itemId, true);
    if (it.sprintId !== id) throw notFound("Item da sprint");
    await tx.execute(sql`update backlog_item set status = 'refined', sprint_id = null, dod_checks = '[]' where id = ${itemId}`);
    await tx.execute(sql`update sprint_item set archived_at = now() where sprint_id = ${id} and backlog_item_id = ${itemId} and archived_at is null`);
    return { id: itemId, removed: true };
  });
}

/** SCR-03: Sprint Goal, ao menos 1 item e plano. A Planning fica registrada com o timebox (SCR-20). */
export function startSprint(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, input: SprintEventInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "inicia a sprint");
    await assertPackageCanSprint(tx, a);
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["planning"], "não pode ser iniciada");
    const items = await sprintItems(tx, a, sp);
    const missing: string[] = [];
    if (!sp.goal?.trim()) missing.push("Sprint Goal");
    if (!items.length) missing.push("Ao menos 1 item selecionado");
    if (!sp.plan?.trim()) missing.push("Plano da sprint");
    if (missing.length) throw new RuleError(422, "SCR-03", "A sprint só inicia com Sprint Goal, itens e plano registrados.", missing);
    assertDates(sp.startDate, sp.endDate);
    const warnings = await scr17(tx, a, sp);
    for (const w of warnings) {
      await raiseAlert(tx, {
        ruleCode: "SCR-17", severity: "warning", title: w.message, entityType: "sprint", entityId: sp.id,
        projectId: a.projectId, ownerPersonId: a.smId,
      });
    }
    const ev = await recordEvent(tx, a, sp, "planning", input, {
      goal: sp.goal, plan: sp.plan, itemIds: items.map((i) => i.id),
    });
    await setAuditTag(tx, "state_change", null);
    await tx.execute(sql`update sprint set state = 'active', started_at = now() where id = ${id}`);
    await setAuditTag(tx, null, null);
    // Híbrido: o pacote começa com a 1ª sprint (HIB-03) e a sprint é comparada com o pacote (HIB-04).
    const hib: RuleWarning[] = [];
    if (a.packageId) {
      await syncAgileBlock(tx, a);
      hib.push(...(await evaluateSprintsBeyondPackage(tx, a.projectId, id)));
    }
    return { sprint: await loadSprint(tx, a, id), warnings: [...warnings, ...ev.warnings, ...hib] };
  });
}

// ---------------------------------------------------------------- Daily e impedimentos

export function registerDaily(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, input: SprintEventInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "registra a Daily");
    const sp = await loadSprint(tx, a, id);
    assertState(sp, ["active"], "a Daily acontece com a sprint em andamento");
    return recordEvent(tx, a, sp, "daily", input);
  });
}

// ---------------------------------------------------------------- Review (SCR-11, 13, 18)

/** SCR-13: Review só a partir da data de término (cancelada não tem Review). Só o SM. */
export function openReview(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["sm"], "abre a Review");
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["active"], "a Review não abre");
    const today = await orgToday(tx);
    if (today < sp.endDate) {
      throw new RuleError(422, "SCR-13", "A Review não abre antes da data de término da sprint.", [
        `Data de término da sprint (${brDate(sp.endDate)})`,
      ]);
    }
    await setAuditTag(tx, "state_change", null);
    await tx.execute(sql`update sprint set state = 'review' where id = ${id}`);
    await setAuditTag(tx, null, null);
    return loadSprint(tx, a, id);
  });
}

/** Registro da Review: só itens Feitos são apresentados (SCR-11); impedimentos abertos são listados (SCR-18). */
export function registerReview(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, input: ReviewInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["sm"], "registra a Review");
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["review"], "a Review não está aberta");
    const items = await sprintItems(tx, a, sp);
    const byId = new Map(items.map((i) => [i.id, i]));
    const presented = [...new Set(input.presentedItemIds)];
    const notInSprint = presented.filter((x) => !byId.has(x));
    if (notInSprint.length) throw new RuleError(422, "VALIDATION", "Item apresentado não é desta sprint.", ["Itens da sprint"]);
    const notDone = presented.map((x) => byId.get(x)!).filter((i) => i.status !== "done");
    if (notDone.length) {
      throw new RuleError(422, "SCR-11", "Na Review só aparecem itens Feitos.", notDone.map(
        (i) => `${itemLabel(i)} (situação: ${BACKLOG_ITEM_STATUS_LABELS[i.status]})`,
      ));
    }
    const open = await selectImpediments(tx, a.scopeId, OPEN_IMPEDIMENT);
    return recordEvent(tx, a, sp, "review", input, {
      presentedItemIds: presented,
      feedback: input.feedback?.trim() || null,
      backlogAdjustments: input.backlogAdjustments?.trim() || null,
      openImpediments: open.map((i) => ({ id: i.id, code: i.code, title: i.title, status: i.status })),
    });
  });
}

async function eventData(tx: Tx, sprintId: string, kind: SprintEventKind): Promise<Record<string, unknown> | null> {
  const r = await tx.execute<{ data: Record<string, unknown> } & Record<string, unknown>>(
    sql`select data from sprint_event where sprint_id = ${sprintId} and kind = ${kind} and archived_at is null`,
  );
  return r.rows[0]?.data ?? null;
}

/** SCR-12: Retro só abre com a Review registrada (itens, feedback, ajustes). Só o SM. */
export function openRetro(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["sm"], "abre a Retro");
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["review"], "a Retro não abre");
    const data = await eventData(tx, id, "review");
    const doneCount = (await sprintItems(tx, a, sp)).filter((i) => i.status === "done").length;
    const missing: string[] = [];
    if (doneCount > 0 && !((data?.presentedItemIds as string[] | undefined)?.length)) missing.push("Itens Feitos apresentados");
    if (!data?.feedback) missing.push("Feedback das partes interessadas");
    if (!data?.backlogAdjustments) missing.push("Ajustes no Product Backlog");
    if (missing.length) throw new RuleError(422, "SCR-12", "A Retro só abre com a Review registrada.", missing);
    await setAuditTag(tx, "state_change", null);
    await tx.execute(sql`update sprint set state = 'retro' where id = ${id}`);
    await setAuditTag(tx, null, null);
    return loadSprint(tx, a, id);
  });
}

// ---------------------------------------------------------------- Retro e encerramento (SCR-14, 15)

/** O SM registra a Retro; as ações de melhoria são acrescentadas. */
export function registerRetro(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, input: RetroInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["sm"], "registra a Retro");
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["retro"], "a Retro não está aberta");
    for (const act of input.actions) if (act.ownerPersonId) await assertActivePerson(tx, act.ownerPersonId, "Responsável da ação");
    const ev = await recordEvent(tx, a, sp, "retro", input, {
      wentWell: input.wentWell?.trim() || null,
      toImprove: input.toImprove?.trim() || null,
    });
    for (const act of input.actions) {
      const ra = await tx.execute<{ id: string } & Record<string, unknown>>(
        sql`insert into retro_action (sprint_id, description, owner_person_id) values (${id}, ${act.description}, ${act.ownerPersonId ?? null})
            returning id`,
      );
      // Fatia 10 (§9.2): ação da Retro atribuída a mim.
      await notifyAssigned(tx, {
        projectId: a.projectId, entityType: "retro_action", entityId: ra.rows[0]!.id, personId: act.ownerPersonId,
        title: `Ação da Retro atribuída a você: ${act.description}`,
      });
    }
    return { ...ev, actions: await retroActions(tx, sql`ra.sprint_id = ${id}`) };
  });
}

/** SCR-15: itens não Feitos voltam ao Product Backlog, com o histórico da sprint e a marca de retorno. */
async function returnUnfinished(tx: Tx, sprintId: string, started = true) {
  await tx.execute(
    sql`update sprint_item si set outcome = case when b.status = 'done' then 'done'::sprint_item_outcome else 'returned'::sprint_item_outcome end
        from backlog_item b where b.id = si.backlog_item_id and si.sprint_id = ${sprintId} and si.archived_at is null`,
  );
  await tx.execute(
    sql`update backlog_item set status = 'refined', sprint_id = null,
          returned_count = returned_count + ${started ? 1 : 0}
        where sprint_id = ${sprintId} and status <> 'done'`,
  );
}

export function closeSprint(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["sm"], "encerra a sprint");
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["retro"], "não pode ser encerrada");
    const data = await eventData(tx, id, "retro");
    const actions = await retroActions(tx, sql`ra.sprint_id = ${id}`);
    const missing: string[] = [];
    if (!data) missing.push("Retro registrada");
    if (data && !data.wentWell) missing.push("O que funcionou");
    if (data && !data.toImprove) missing.push("O que melhorar");
    if (!actions.some((x) => x.ownerPersonId)) missing.push("Ao menos 1 ação de melhoria com responsável");
    if (missing.length) throw new RuleError(422, "SCR-14", "A sprint só encerra com a Retro registrada.", missing);
    await setAuditTag(tx, "state_change", null);
    await returnUnfinished(tx, id);
    await tx.execute(sql`update sprint set state = 'closed', closed_at = now() where id = ${id}`);
    await setAuditTag(tx, null, null);
    return { sprint: await loadSprint(tx, a, id) };
  });
}

/** SCR-07: só o PO cancela, com motivo. Itens não Feitos voltam; cancelada é final. */
export function cancelSprint(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, reason: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, ["po"], "cancela a sprint", "SCR-07");
    const sp = await loadSprint(tx, a, id, true);
    assertState(sp, ["planning", "active"], "não pode ser cancelada");
    if (!reason.trim()) throw new RuleError(422, "SCR-07", "O cancelamento exige motivo.", ["Motivo do cancelamento"]);
    await setAuditTag(tx, "method_action", reason.trim());
    await returnUnfinished(tx, id, sp.state !== "planning");
    await tx.execute(
      sql`update sprint set state = 'cancelled', closed_at = now(), cancelled_by = ${auth.userId}, cancel_reason = ${reason.trim()}
          where id = ${id}`,
    );
    await setAuditTag(tx, null, null);
    return { sprint: await loadSprint(tx, a, id) };
  });
}

// ---------------------------------------------------------------- ações da Retro (SCR-17)

async function loadAction(tx: Tx, a: ScrumAccess, id: string) {
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`select ra.id from retro_action ra join sprint s on s.id = ra.sprint_id
        where ra.id = ${id} and s.agile_scope_id = ${a.scopeId} and ra.archived_at is null`,
  );
  if (!r.rows[0]) throw notFound("Ação da Retro");
}

/** Liga a ação a um item do backlog: assim ela entra no Sprint Backlog seguinte (SCR-17). */
export function linkRetroAction(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, itemId: string | null) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "liga ações da Retro ao backlog");
    await loadAction(tx, a, id);
    if (itemId) await oneItem(tx, a, itemId);
    await tx.execute(sql`update retro_action set backlog_item_id = ${itemId} where id = ${id}`);
    // SCR-17: reavalia o alerta da sprint aberta.
    const open = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select id from sprint where agile_scope_id = ${a.scopeId} and state in ('planning', 'active') and archived_at is null`,
    );
    if (open.rows[0]) {
      const sp = await loadSprint(tx, a, open.rows[0].id);
      if (!(await scr17(tx, a, sp)).length) await resolveAlert(tx, "SCR-17", sp.id);
    }
    return (await retroActions(tx, sql`ra.id = ${id}`))[0]!;
  });
}

export function setRetroActionStatus(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string, status: "open" | "done") {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    assertRole(auth, a, TEAM, "atualiza ações da Retro");
    await loadAction(tx, a, id);
    await tx.execute(sql`update retro_action set status = ${status} where id = ${id}`);
    return (await retroActions(tx, sql`ra.id = ${id}`))[0]!;
  });
}

// ---------------------------------------------------------------- burndown (§3.6)

/**
 * Burndown calculado (nunca digitado): restante por dia, em pontos/horas
 * quando o projeto estima, ou em número de itens. Dias futuros ficam nulos.
 */
export function burndown(db: Db, auth: AuthCtx, projectId: ScopeRef, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, projectId);
    const sp = await loadSprint(tx, a, id);
    const unit = a.practices.estimation === "none" ? "items" : a.practices.estimation;
    const { total, days } = await burndownSeries(tx, { id, startDate: sp.startDate, endDate: sp.endDate }, unit, await orgToday(tx));
    return { sprintId: id, unit, total, days };
  });
}

/**
 * Série do burndown (também usada pela saúde da sprint, §8.1): restante por
 * dia até `today` e a linha ideal.
 */
export async function burndownSeries(
  tx: Tx,
  sp: { id: string; startDate: string; endDate: string },
  unit: "items" | "points" | "hours",
  today: string,
) {
  const r = await tx.execute<{ added: string; done: string | null; estimate: number | null; status: BacklogItemStatus } & Record<string, unknown>>(
    // Itens da Planning contam desde o início; os incluídos na renegociação (SCR-08), desde o dia em que entraram.
    sql`select case when si.added_mid_sprint then (si.added_at at time zone o.timezone)::date::text
                    else ${sp.startDate} end as added,
               case when si.outcome = 'returned' then null
                    else (b.done_at at time zone o.timezone)::date::text end as done,
               b.estimate::float8 as estimate, b.status::text as status
        from sprint_item si join backlog_item b on b.id = si.backlog_item_id
        join organization o on o.id = app_org_id()
        where si.sprint_id = ${sp.id} and si.archived_at is null`,
  );
  const weight = (x: { estimate: number | null }) => (unit === "items" ? 1 : x.estimate ?? 0);
  const n = daysBetween(sp.startDate, sp.endDate) + 1;
  const total = r.rows.filter((x) => x.added <= sp.startDate).reduce((s, x) => s + weight(x), 0);
  const days = Array.from({ length: n }, (_, i) => {
    const date = addDays(sp.startDate, i);
    const remaining =
      date > today
        ? null
        : r.rows.filter((x) => x.added <= date && !(x.done && x.done <= date)).reduce((s, x) => s + weight(x), 0);
    const ideal = n === 1 ? 0 : Math.round(total * (1 - i / (n - 1)) * 100) / 100;
    return { date, ideal, remaining };
  });
  return { total, days };
}

export type { BacklogItemDto };

// ---------------------------------------------------------------- relatório da sprint (pedido do Igor, 14/12/2026)

export interface SprintReportDto {
  sprintId: string;
  number: number;
  goal: string | null;
  state: SprintState;
  startDate: string;
  endDate: string;
  closedAt: string | null;
  unit: "items" | "points" | "hours";
  /** Compromisso da Planning (itens que entraram antes do início). */
  committed: { items: number; value: number };
  /** Incluídos na renegociação com o PO (SCR-08). */
  added: { items: number; value: number };
  done: { items: number; value: number };
  /** Feito depois do término (conta na velocity, não no compromisso). */
  doneLate: { items: number; value: number };
  /** Restante no último dia do burndown (null enquanto a sprint não chegou ao fim). */
  remainingAtEnd: number | null;
  returned: { items: number; value: number };
  /** Feito até o término, do compromisso, ÷ compromisso, de 0 a 1 (null sem compromisso). */
  commitmentRate: number | null;
  /** Velocity desta sprint e média das até 3 encerradas antes dela (null sem estimativa ou sem histórico). */
  velocity: number | null;
  previousAverage: number | null;
  burndown: { total: number; days: { date: string; ideal: number; remaining: number | null }[] };
  dailies: number;
  impediments: { opened: number; resolved: number };
  retroActions: { open: number; done: number };
  review: { feedback: string | null; backlogAdjustments: string | null } | null;
  retro: { wentWell: string | null; toImprove: string | null } | null;
}

/**
 * Como a sprint performou: tudo calculado dos registros (indicador nunca é digitado).
 * Serve para a sprint em andamento e para as encerradas.
 */
export function sprintReport(db: Db, auth: AuthCtx, ref: ScopeRef, id: string): Promise<SprintReportDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, ref);
    const sp = await loadSprint(tx, a, id);
    const unit = a.practices.estimation === "none" ? "items" : a.practices.estimation;
    const items = await tx.execute<{ mid: boolean; outcome: string | null; status: string; estimate: number | null; done_on: string | null } & Record<string, unknown>>(
      sql`select si.added_mid_sprint as mid, si.outcome::text as outcome, b.status::text as status, b.estimate::float8 as estimate,
                 (b.done_at at time zone o.timezone)::date::text as done_on
          from sprint_item si join backlog_item b on b.id = si.backlog_item_id
          join organization o on o.id = app_org_id()
          where si.sprint_id = ${id} and si.archived_at is null`,
    );
    const w = (x: { estimate: number | null }) => (unit === "items" ? 1 : x.estimate ?? 0);
    const sum = (rows: typeof items.rows) => ({ items: rows.length, value: rows.reduce((s, x) => s + w(x), 0) });
    const isDone = (x: { outcome: string | null; status: string }) => x.outcome === "done" || (x.outcome === null && x.status === "done");
    // Mesma régua do burndown: cumprido é o que ficou Feito até o término da sprint. O que
    // ficou pronto depois (e foi apresentado na Review) entra na velocity, mas aparece à parte.
    const onTime = (x: { done_on: string | null }) => !!x.done_on && x.done_on <= sp.endDate;
    const planned = items.rows.filter((x) => !x.mid);
    const committed = sum(planned);
    const doneRows = items.rows.filter(isDone);
    const donePlanned = sum(planned.filter((x) => isDone(x) && onTime(x)));
    const prev = await tx.execute<{ v: number } & Record<string, unknown>>(
      sql`select coalesce((select sum(b.estimate) from sprint_item si join backlog_item b on b.id = si.backlog_item_id
                            where si.sprint_id = s.id and si.archived_at is null and si.outcome = 'done'), 0)::float8 as v
          from sprint s where s.agile_scope_id = ${a.scopeId} and s.state = 'closed' and s.archived_at is null and s.number < ${sp.number}
          order by s.number desc limit 3`,
    );
    const counts = await tx.execute<{ dailies: number; opened: number; resolved: number; ra_open: number; ra_done: number } & Record<string, unknown>>(
      sql`select (select count(*)::int from sprint_event where sprint_id = ${id} and kind = 'daily' and archived_at is null) as dailies,
                 (select count(*)::int from issue where sprint_id = ${id} and kind = 'impediment' and archived_at is null) as opened,
                 (select count(*)::int from issue where sprint_id = ${id} and kind = 'impediment' and archived_at is null and status <> 'open') as resolved,
                 (select count(*)::int from retro_action where sprint_id = ${id} and archived_at is null and status = 'open') as ra_open,
                 (select count(*)::int from retro_action where sprint_id = ${id} and archived_at is null and status = 'done') as ra_done`,
    );
    const c = counts.rows[0]!;
    const review = await eventData(tx, id, "review");
    const retro = await eventData(tx, id, "retro");
    const today = await orgToday(tx);
    const bd = await burndownSeries(tx, { id, startDate: sp.startDate, endDate: sp.endDate }, unit, today);
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
    return {
      sprintId: id,
      number: sp.number,
      goal: sp.goal,
      state: sp.state,
      startDate: sp.startDate,
      endDate: sp.endDate,
      closedAt: sp.closedAt,
      unit,
      committed,
      added: sum(items.rows.filter((x) => x.mid)),
      done: sum(doneRows),
      doneLate: sum(doneRows.filter((x) => !onTime(x))),
      remainingAtEnd: bd.days.at(-1)?.remaining ?? null,
      returned: sum(items.rows.filter((x) => x.outcome === "returned")),
      commitmentRate: committed.value > 0 ? donePlanned.value / committed.value : null,
      velocity: unit === "items" ? null : doneRows.reduce((s, x) => s + w(x), 0),
      previousAverage: unit === "items" || !prev.rows.length ? null : prev.rows.reduce((s, x) => s + x.v, 0) / prev.rows.length,
      burndown: bd,
      dailies: c.dailies,
      impediments: { opened: c.opened, resolved: c.resolved },
      retroActions: { open: c.ra_open, done: c.ra_done },
      review: review ? { feedback: str(review.feedback), backlogAdjustments: str(review.backlogAdjustments) } : null,
      retro: retro ? { wentWell: str(retro.wentWell), toImprove: str(retro.toImprove) } : null,
    };
  });
}
