// Change request (docs/spec/04-projeto-tradicional.md §4.4).
//   TRD-05 Após o G2, escopo, datas e custo planejados só mudam por CR aprovada.
//   TRD-06 CR acima do valor definido na política exige aprovação do patrocinador.
//   TRD-11 Retrabalho vira nova tarefa vinculada (operação create_task com reworkOfTaskId).
//
// Decisões do Igor (05/12/2026):
//   - a CR é uma lista de operações; o impacto em prazo vem do CPM simulado e o
//     impacto em custo é calculado, nunca digitado; aprovada, aplica as operações
//     e gera a baseline vN+1 (a anterior fica preservada);
//   - abaixo do limite (cr_sponsor_threshold) o Gerente aprova; acima, só o
//     patrocinador; conta o valor absoluto do impacto em custo; sem limite na
//     política, toda CR vai ao patrocinador.
//
// Escolhas de implementação (para revisão, docs/progresso.md):
//   - rascunho → submetida → aprovada | rejeitada; quem não é Leitor e é membro
//     (ou o PMO) cria e submete; o impacto é recalculado ao editar e congelado ao submeter;
//   - o patrocinador também aprova CR abaixo do limite;
//   - aprovar e rejeitar exigem nota de decisão e são `method_action` auditadas;
//   - CR só existe depois da baseline v1.
//
// Fatia 8a: FER-04 — aprovar ou rejeitar grava o registro de Decisão vinculado.
//
// Fatia 5b (decisões do Igor, 07/12/2026):
//   - operação cancel_deliverable (TRD-14): cancela as tarefas abertas da entrega e
//     marca a entrega como cancelada por esta CR; ela sai da baseline nova;
//   - aceite é final: operação que mexe em entrega aceita ou cancelada é recusada;
//   - CR só na Execução (no Encerramento o plano está fechado).
import { sql } from "drizzle-orm";
import { PROJECT_PHASE_LABELS, type ChangeRequestInput, type ChangeRequestUpdate, type CrOperation, type CrStatus } from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { recordChangeRequestDecision } from "./decision-service.js";
import { applyExecutionMode, evaluateSprintsBeyondPackage } from "./hybrid-service.js";
import { createBaselineVersion } from "./baseline-service.js";
import { isProjectMember, loadPolicy } from "./policy-service.js";
import {
  getDependency,
  getTask,
  hasBaseline,
  insertDependency,
  insertTask,
  insertWbsNode,
  lockSchedule,
  patchTask,
  patchWbsNode,
  recomputeCpm,
  recomputeForecast,
} from "./schedule-service.js";
import { orgToday } from "./simple-rules-service.js";
import { tradReadable, type TradAccess } from "./traditional-service.js";

export interface ChangeRequestDto {
  id: string;
  code: string;
  title: string;
  description: string;
  justification: string;
  alternatives: string | null;
  status: CrStatus;
  impactDays: number;
  impactCost: string;
  operations: CrOperation[];
  requestedByName: string | null;
  submittedAt: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  baselineVersion: number | null;
  /** TRD-06: |impacto em custo| acima do limite (ou sem limite): só o patrocinador aprova. */
  needsSponsor: boolean;
  canDecide: boolean;
}

// ---------------------------------------------------------------- operações

/** Aplica as operações na transação atual. "new:<i>" aponta o id criado pela operação i. */
async function applyOps(tx: Tx, projectId: string, ops: readonly CrOperation[], crId: string | null): Promise<void> {
  const created = new Map<number, string>();
  const resolve = (ref: string, what: string): string => {
    const m = /^new:(\d+)$/i.exec(ref);
    if (!m) return ref;
    const id = created.get(Number(m[1]));
    if (!id) throw new RuleError(422, "VALIDATION", `Referência inválida na operação: ${ref}.`, [`${what} criado por uma operação anterior`]);
    return id;
  };
  for (const [i, op] of ops.entries()) {
    switch (op.op) {
      case "update_task": {
        await assertOpenTask(tx, projectId, op.taskId);
        await assertDeliverableOpenForTask(tx, op.taskId);
        const { op: _o, taskId, ...rest } = op;
        await patchTask(tx, projectId, taskId, rest);
        break;
      }
      case "create_task": {
        if (op.reworkOfTaskId) {
          const s = await taskStatus(tx, projectId, op.reworkOfTaskId);
          if (s !== "completed") {
            throw new RuleError(422, "VALIDATION", "Retrabalho é de uma tarefa concluída.", ["Tarefa concluída como origem do retrabalho"]);
          }
        }
        await assertDeliverableOpen(tx, projectId, resolve(op.wbsNodeId, "Pacote"));
        created.set(
          i,
          await insertTask(tx, projectId, {
            wbsNodeId: resolve(op.wbsNodeId, "Pacote"),
            name: op.name,
            kind: op.kind,
            durationDays: op.durationDays,
            plannedHours: op.plannedHours,
            plannedCost: op.plannedCost,
            responsiblePersonId: op.responsiblePersonId,
            reworkOfTaskId: op.reworkOfTaskId,
          }),
        );
        break;
      }
      case "cancel_task": {
        await assertOpenTask(tx, projectId, op.taskId);
        await assertNotAgileBlock(tx, op.taskId);
        await assertDeliverableOpenForTask(tx, op.taskId);
        await tx.execute(sql`update task set status = 'cancelled' where id = ${op.taskId}`);
        break;
      }
      case "cancel_deliverable": {
        const d = await deliverableOf(tx, projectId, op.wbsNodeId);
        if (!d || d.id !== op.wbsNodeId) {
          throw new RuleError(422, "VALIDATION", "Só uma entrega da EAP é cancelada por esta operação.", ["Entrega da EAP"]);
        }
        assertOpen(d);
        await tx.execute(
          sql`update task set status = 'cancelled'
              where project_id = ${projectId} and archived_at is null and status in ('not_started', 'in_progress')
                and wbs_node_id in (select id from wbs_node where parent_id = ${d.id} and archived_at is null)`,
        );
        // Na simulação do impacto (sem CR gravada) só as tarefas mudam.
        if (crId) {
          await tx.execute(sql`update wbs_node set cancelled_at = now(), cancelled_by_cr_id = ${crId} where id = ${d.id}`);
        }
        break;
      }
      case "add_dependency":
        if (!/^new:/i.test(op.successorId)) await assertDeliverableOpenForTask(tx, op.successorId);
        created.set(
          i,
          await insertDependency(tx, projectId, {
            predecessorId: resolve(op.predecessorId, "Tarefa"),
            successorId: resolve(op.successorId, "Tarefa"),
            type: op.type,
            lagDays: op.lagDays,
          }),
        );
        break;
      case "remove_dependency": {
        const dep = await getDependency(tx, projectId, op.dependencyId);
        await assertDeliverableOpenForTask(tx, dep.successorId);
        await tx.execute(sql`update task_dependency set archived_at = now() where id = ${op.dependencyId}`);
        break;
      }
      case "create_wbs_node":
        if (op.parentId && !/^new:/i.test(op.parentId)) await assertDeliverableOpen(tx, projectId, op.parentId);
        created.set(
          i,
          await insertWbsNode(tx, projectId, {
            kind: op.kind,
            parentId: op.parentId ? resolve(op.parentId, "Item da EAP") : null,
            name: op.name,
            responsiblePersonId: op.responsiblePersonId,
            acceptanceCriteria: op.acceptanceCriteria,
            dictionary: op.dictionary,
          }),
        );
        break;
      case "set_execution_mode": {
        // HIB-01: depois do G2, o modo do pacote muda só por CR (decisão do Igor, 08/12/2026).
        await assertDeliverableOpen(tx, projectId, op.wbsNodeId);
        const { op: _o, wbsNodeId, ...rest } = op;
        await applyExecutionMode(tx, projectId, wbsNodeId, rest, true);
        break;
      }
      case "update_wbs_node": {
        const { op: _o, wbsNodeId, ...rest } = op;
        await assertDeliverableOpen(tx, projectId, wbsNodeId);
        await patchWbsNode(tx, projectId, wbsNodeId, rest);
        break;
      }
    }
  }
}

/** HIB-06: a tarefa-bloco sai só com a mudança do modo do pacote. */
async function assertNotAgileBlock(tx: Tx, taskId: string) {
  const r = await tx.execute<{ b: boolean } & Record<string, unknown>>(sql`select is_agile_block as b from task where id = ${taskId}`);
  if (r.rows[0]?.b) {
    throw new RuleError(422, "HIB-06", "A tarefa-bloco representa o pacote ágil no cronograma.", [
      "Operação \"Mudar modo do pacote\" para execução preditiva",
    ]);
  }
}

interface DeliverableState {
  id: string;
  code: string;
  name: string;
  accepted: boolean;
  cancelled: boolean;
}

/** A entrega de um nó da EAP (ela mesma, ou a mãe do pacote); null para fase. */
async function deliverableOf(tx: Tx, projectId: string, nodeId: string): Promise<DeliverableState | null> {
  const r = await tx.execute<{ kind: string; found: boolean } & Partial<DeliverableState> & Record<string, unknown>>(
    sql`select n.kind::text as kind, d.id, d.code, d.name, d.accepted_at is not null as accepted, d.cancelled_at is not null as cancelled
        from wbs_node n
        left join wbs_node d on d.id = case n.kind when 'deliverable' then n.id when 'work_package' then n.parent_id end
        where n.id = ${nodeId} and n.project_id = ${projectId} and n.archived_at is null`,
  );
  const row = r.rows[0];
  if (!row) throw notFound("Item da EAP");
  return row.id ? (row as unknown as DeliverableState) : null;
}

/** Aceite é final (decisão do Igor, 07/12/2026): entrega aceita ou cancelada não muda por CR. */
function assertOpen(d: DeliverableState | null) {
  if (!d) return;
  if (d.accepted) {
    throw new RuleError(422, "VALIDATION", `A entrega ${d.code} ${d.name} já foi aceita; o aceite é final.`, [
      `Entrega ${d.code} ${d.name} sem aceite registrado`,
    ]);
  }
  if (d.cancelled) {
    throw new RuleError(422, "VALIDATION", `A entrega ${d.code} ${d.name} foi cancelada por change request.`, [
      `Entrega ${d.code} ${d.name} não cancelada`,
    ]);
  }
}

async function assertDeliverableOpen(tx: Tx, projectId: string, nodeId: string) {
  assertOpen(await deliverableOf(tx, projectId, nodeId));
}

async function assertDeliverableOpenForTask(tx: Tx, taskId: string) {
  const r = await tx.execute<{ w: string | null; p: string } & Record<string, unknown>>(
    sql`select wbs_node_id as w, project_id as p from task where id = ${taskId}`,
  );
  const t = r.rows[0];
  if (t?.w) await assertDeliverableOpen(tx, t.p, t.w);
}

async function taskStatus(tx: Tx, projectId: string, id: string): Promise<string> {
  await getTask(tx, projectId, id);
  const r = await tx.execute<{ s: string } & Record<string, unknown>>(sql`select status::text as s from task where id = ${id}`);
  return r.rows[0]!.s;
}

/** TRD-11: tarefa concluída não muda; cancelada já saiu do plano. */
async function assertOpenTask(tx: Tx, projectId: string, id: string) {
  const s = await taskStatus(tx, projectId, id);
  if (s === "completed") {
    throw new RuleError(422, "TRD-11", "Tarefa concluída não muda nem reabre.", ["Retrabalho como nova tarefa vinculada"]);
  }
  if (s === "cancelled") throw new RuleError(422, "VALIDATION", "A tarefa já foi cancelada.", ["Tarefa não cancelada"]);
}

/** Plano corrente: duração (dias úteis do CPM) e custo planejado total. */
async function planTotals(tx: Tx, projectId: string) {
  const cpm = await recomputeCpm(tx, projectId);
  const c = await tx.execute<{ cost: string } & Record<string, unknown>>(
    sql`select coalesce(sum(planned_cost), 0)::text as cost from task
        where project_id = ${projectId} and archived_at is null and status <> 'cancelled'`,
  );
  return { days: cpm.projectDuration, cost: c.rows[0]!.cost };
}

const ROLLBACK = Symbol("rollback");

/** Simula as operações num savepoint e devolve o impacto; nada fica gravado. */
async function computeImpact(tx: Tx, projectId: string, ops: readonly CrOperation[]) {
  let impact = { days: 0, cost: "0" };
  try {
    await tx.transaction(async (sp) => {
      // O "antes" também roda no savepoint: recalcular o CPM não pode gravar nada fora da CR.
      const before = await planTotals(sp, projectId);
      await applyOps(sp, projectId, ops, null);
      const after = await planTotals(sp, projectId);
      const d = await sp.execute<{ cost: string } & Record<string, unknown>>(
        sql`select (${after.cost}::numeric - ${before.cost}::numeric)::numeric(14,2)::text as cost`,
      );
      impact = { days: after.days - before.days, cost: d.rows[0]!.cost };
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
  return impact;
}

// ---------------------------------------------------------------- acesso

async function crAccess(tx: Tx, auth: AuthCtx, projectId: string, write: boolean): Promise<TradAccess> {
  const a = await tradReadable(tx, auth, projectId, write);
  if (!write) return a;
  if (auth.role === "viewer" || !(auth.role === "pmo" || a.isManager || (await isProjectMember(tx, projectId, auth.personId)))) {
    throw new RuleError(403, "NUC-01", "Só o PMO e os membros do projeto propõem change requests.", ["Ser membro do projeto"]);
  }
  await lockSchedule(tx, projectId);
  if (!(await hasBaseline(tx, projectId))) {
    throw new RuleError(422, "VALIDATION", "Change request existe depois da baseline aprovada; antes dela, edite o plano direto.", [
      "Baseline aprovada (gate G2)",
    ]);
  }
  if (a.status !== "active") throw new RuleError(422, "VALIDATION", "Projeto encerrado ou cancelado não recebe change request.", ["Projeto ativo"]);
  assertExecution(a);
  return a;
}

/** Decisão do Igor (07/12/2026): depois do G3 não há mais change request. */
function assertExecution(a: TradAccess) {
  if (a.phase !== "execution") {
    throw new RuleError(422, "VALIDATION", "Change request só na Execução.", [
      `Projeto na Execução (fase atual: ${a.phase ? PROJECT_PHASE_LABELS[a.phase] : "—"})`,
    ]);
  }
}

async function needsSponsor(tx: Tx, impactCost: string): Promise<boolean> {
  const { crSponsorThreshold } = await loadPolicy(tx);
  return crSponsorThreshold === null || Math.abs(Number(impactCost)) > crSponsorThreshold;
}

async function selectCrs(tx: Tx, auth: AuthCtx, a: TradAccess, id?: string): Promise<ChangeRequestDto[]> {
  const r = await tx.execute<Omit<ChangeRequestDto, "needsSponsor" | "canDecide"> & Record<string, unknown>>(
    sql`select c.id, c.code, c.title, c.description, c.justification, c.alternatives, c.status::text as status,
          c.impact_days as "impactDays", c.impact_cost::text as "impactCost", c.proposed_changes as operations,
          rp.name as "requestedByName", to_json(c.submitted_at) #>> '{}' as "submittedAt",
          dp.name as "decidedByName", to_json(c.decided_at) #>> '{}' as "decidedAt", c.decision_note as "decisionNote",
          (select b.version from baseline b where b.change_request_id = c.id) as "baselineVersion"
        from change_request c
        left join app_user ru on ru.id = c.requested_by left join person rp on rp.id = ru.person_id
        left join app_user du on du.id = c.decided_by left join person dp on dp.id = du.person_id
        where c.project_id = ${a.id} and c.archived_at is null ${id ? sql`and c.id = ${id}` : sql``}
        order by c.code desc`,
  );
  const out: ChangeRequestDto[] = [];
  for (const c of r.rows) {
    const ns = await needsSponsor(tx, c.impactCost);
    const isSponsor = !!a.sponsorPersonId && a.sponsorPersonId === auth.personId;
    const canDecide = c.status === "submitted" && (isSponsor || (!ns && auth.role !== "viewer" && a.isManager));
    out.push({ ...c, needsSponsor: ns, canDecide });
  }
  return out;
}

async function getCr(tx: Tx, auth: AuthCtx, a: TradAccess, id: string, lock = false) {
  if (lock) await tx.execute(sql`select 1 from change_request where id = ${id} for update`);
  const c = (await selectCrs(tx, auth, a, id))[0];
  if (!c) throw notFound("Change request");
  return c;
}

// ---------------------------------------------------------------- serviço

export function listChangeRequests(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => selectCrs(tx, auth, await tradReadable(tx, auth, projectId)));
}

export function getChangeRequest(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => getCr(tx, auth, await tradReadable(tx, auth, projectId), id));
}

export function createChangeRequest(db: Db, auth: AuthCtx, projectId: string, input: ChangeRequestInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await crAccess(tx, auth, projectId, true);
    const impact = await computeImpact(tx, projectId, input.operations);
    const n = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int + 1 as n from change_request where project_id = ${projectId}`,
    );
    const code = `CR-${String(n.rows[0]!.n).padStart(3, "0")}`;
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into change_request (project_id, code, title, description, justification, alternatives, requested_by,
                                      impact_days, impact_cost, proposed_changes)
          values (${projectId}, ${code}, ${input.title}, ${input.description}, ${input.justification},
                  ${input.alternatives ?? null}, ${auth.userId}, ${impact.days}, ${impact.cost},
                  ${JSON.stringify(input.operations)}::jsonb)
          returning id`,
    );
    return getCr(tx, auth, a, r.rows[0]!.id);
  });
}

export function updateChangeRequest(db: Db, auth: AuthCtx, projectId: string, id: string, input: ChangeRequestUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await crAccess(tx, auth, projectId, true);
    const cur = await getCr(tx, auth, a, id, true);
    if (cur.status !== "draft") throw new RuleError(422, "VALIDATION", "Só o rascunho da CR é editado.", ["CR em rascunho"]);
    const ops = input.operations ?? cur.operations;
    const impact = await computeImpact(tx, projectId, ops);
    await tx.execute(
      sql`update change_request set
            title = ${input.title ?? cur.title}, description = ${input.description ?? cur.description},
            justification = ${input.justification ?? cur.justification},
            alternatives = ${input.alternatives !== undefined ? input.alternatives ?? null : cur.alternatives},
            proposed_changes = ${JSON.stringify(ops)}::jsonb, impact_days = ${impact.days}, impact_cost = ${impact.cost}
          where id = ${id}`,
    );
    return getCr(tx, auth, a, id);
  });
}

/** Submete: recalcula e congela o impacto. */
export function submitChangeRequest(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await crAccess(tx, auth, projectId, true);
    const cur = await getCr(tx, auth, a, id, true);
    if (cur.status !== "draft") throw new RuleError(422, "VALIDATION", "A CR já foi submetida.", ["CR em rascunho"]);
    const impact = await computeImpact(tx, projectId, cur.operations);
    await setAuditTag(tx, "state_change", null);
    await tx.execute(
      sql`update change_request set status = 'submitted', submitted_at = now(),
            impact_days = ${impact.days}, impact_cost = ${impact.cost} where id = ${id}`,
    );
    await setAuditTag(tx, null, null);
    return getCr(tx, auth, a, id);
  });
}

function requireNote(note: string) {
  if (!note.trim()) throw new RuleError(422, "VALIDATION", "A decisão precisa de uma nota.", ["Nota da decisão"]);
}

/** TRD-06: quem decide; o patrocinador sempre pode, o Gerente só abaixo do limite. */
async function assertDecider(tx: Tx, auth: AuthCtx, a: TradAccess, cr: ChangeRequestDto) {
  const isSponsor = !!a.sponsorPersonId && a.sponsorPersonId === auth.personId;
  if (isSponsor) return;
  if (cr.needsSponsor) {
    const { crSponsorThreshold } = await loadPolicy(tx);
    throw new RuleError(403, "TRD-06", "Esta change request exige a aprovação do patrocinador.", [
      crSponsorThreshold === null
        ? "Aprovação do patrocinador (a política não define limite para o Gerente)"
        : `Aprovação do patrocinador (impacto de R$ ${Math.abs(Number(cr.impactCost)).toFixed(2)} acima do limite de R$ ${crSponsorThreshold.toFixed(2)})`,
    ]);
  }
  if (auth.role === "viewer" || !a.isManager) {
    throw new RuleError(403, "TRD-06", "Só o Gerente do projeto ou o patrocinador decidem a change request.", [
      "Ser o Gerente do projeto ou o patrocinador",
    ]);
  }
}

export function approveChangeRequest(db: Db, auth: AuthCtx, projectId: string, id: string, note: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    await lockSchedule(tx, projectId);
    const submitted = await getCr(tx, auth, a, id, true);
    if (submitted.status !== "submitted") throw new RuleError(422, "VALIDATION", "Só CR submetida é decidida.", ["CR submetida"]);
    // TRD-06 sobre o impacto de agora: outra CR aprovada depois da submissão pode tê-lo mudado.
    const impact = await computeImpact(tx, projectId, submitted.operations);
    await tx.execute(
      sql`update change_request set impact_days = ${impact.days}, impact_cost = ${impact.cost}
          where id = ${id} and (impact_days <> ${impact.days} or impact_cost <> ${impact.cost}::numeric)`,
    );
    const cr = await getCr(tx, auth, a, id);
    await assertDecider(tx, auth, a, cr);
    requireNote(note);
    if (a.status !== "active") throw new RuleError(422, "VALIDATION", "Projeto encerrado ou cancelado.", ["Projeto ativo"]);
    assertExecution(a);
    await setAuditTag(tx, "method_action", note.trim());
    await applyOps(tx, projectId, cr.operations, id);
    await tx.execute(
      sql`update change_request set status = 'approved', decided_by = ${auth.userId}, decided_at = now(),
            decision_note = ${note.trim()} where id = ${id}`,
    );
    await recordChangeRequestDecision(tx, projectId, id, auth.personId);
    await createBaselineVersion(tx, projectId, auth.userId, id);
    await setAuditTag(tx, null, null);
    await recomputeForecast(tx, projectId, await orgToday(tx));
    await evaluateSprintsBeyondPackage(tx, projectId);
    return getCr(tx, auth, a, id);
  });
}

export function rejectChangeRequest(db: Db, auth: AuthCtx, projectId: string, id: string, note: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    const cr = await getCr(tx, auth, a, id, true);
    if (cr.status !== "submitted") throw new RuleError(422, "VALIDATION", "Só CR submetida é decidida.", ["CR submetida"]);
    // A TRD-06 trata da aprovação: rejeitar não muda o plano, e o Gerente rejeita qualquer CR.
    await assertDecider(tx, auth, a, { ...cr, needsSponsor: false });
    requireNote(note);
    await setAuditTag(tx, "method_action", note.trim());
    await tx.execute(
      sql`update change_request set status = 'rejected', decided_by = ${auth.userId}, decided_at = now(),
            decision_note = ${note.trim()} where id = ${id}`,
    );
    await recordChangeRequestDecision(tx, projectId, id, auth.personId);
    await setAuditTag(tx, null, null);
    return getCr(tx, auth, a, id);
  });
}
