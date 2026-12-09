// Decisões (§7.1): "por que fizemos assim".
//   FER-04 CR aprovada ou rejeitada gera registro de Decisão automaticamente.
//
// Decisões do Igor (08/12/2026): decisões manuais pelos mesmos papéis dos
// registros de governança (PMO, Gerente/Responsável, membros; Leitor só
// consulta); decisão gerada por CR não é editada nem arquivada (só por
// correção de registro do PMO).
import { sql } from "drizzle-orm";
import type { DecisionInput, DecisionUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { governanceEditor, governanceReadable, nextProjectCode } from "./governance-service.js";
import { orgToday } from "./simple-rules-service.js";
import { assertPerson } from "./task-service.js";

export interface DecisionDto {
  id: string;
  code: string;
  title: string;
  context: string | null;
  options: string[];
  decision: string;
  rationale: string | null;
  decidedByPersonId: string | null;
  decidedByName: string | null;
  decidedOn: string;
  impact: string | null;
  changeRequestId: string | null;
  changeRequestCode: string | null;
  /** FER-04: gerada pela CR (somente leitura). */
  fromChangeRequest: boolean;
  /** Fatia 8b: gate em que a decisão foi tomada. */
  gateId: string | null;
  gateCode: string | null;
}

/** O gate precisa ser do mesmo projeto. */
async function assertGate(tx: Tx, projectId: string, gateId: string | null | undefined): Promise<void> {
  if (!gateId) return;
  const g = await tx.execute(sql`select 1 from gate where id = ${gateId} and project_id = ${projectId}`);
  if (!g.rows.length) throw new RuleError(422, "VALIDATION", "Gate inválido.", ["Gate do projeto"]);
}

async function selectDecisions(tx: Tx, projectId: string, id?: string): Promise<DecisionDto[]> {
  const r = await tx.execute<DecisionDto & Record<string, unknown>>(
    sql`select d.id, d.code, d.title, d.context, d.options, d.decision, d.rationale,
          d.decided_by as "decidedByPersonId", pe.name as "decidedByName", d.decided_on::text as "decidedOn", d.impact,
          d.change_request_id as "changeRequestId", c.code as "changeRequestCode",
          d.change_request_id is not null as "fromChangeRequest",
          d.gate_id as "gateId", g.gate::text as "gateCode"
        from decision d
        left join gate g on g.id = d.gate_id
        left join person pe on pe.id = d.decided_by
        left join change_request c on c.id = d.change_request_id
        where d.project_id = ${projectId} and d.archived_at is null ${id ? sql`and d.id = ${id}` : sql``}
        order by d.decided_on desc, d.code desc`,
  );
  return r.rows;
}

export function listDecisions(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    return selectDecisions(tx, projectId);
  });
}

export function createDecision(db: Db, auth: AuthCtx, projectId: string, input: DecisionInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "decisões");
    await assertPerson(tx, input.decidedByPersonId);
    await assertGate(tx, projectId, input.gateId);
    const code = await nextProjectCode(tx, "decision", projectId, "DEC");
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into decision (project_id, code, title, context, options, decision, rationale, decided_by, decided_on, impact, gate_id)
          values (${projectId}, ${code}, ${input.title}, ${input.context ?? null}, ${JSON.stringify(input.options)}::jsonb,
                  ${input.decision}, ${input.rationale ?? null}, ${input.decidedByPersonId ?? null}, ${input.decidedOn},
                  ${input.impact ?? null}, ${input.gateId ?? null})
          returning id`,
    );
    return (await selectDecisions(tx, projectId, r.rows[0]!.id))[0]!;
  });
}

async function manualDecision(tx: Tx, projectId: string, id: string) {
  await tx.execute(sql`select 1 from decision where id = ${id} for update`);
  const cur = (await selectDecisions(tx, projectId, id))[0];
  if (!cur) throw notFound("Decisão");
  if (cur.fromChangeRequest) {
    throw new RuleError(422, "FER-04", "Decisão gerada pela change request não é editada nem arquivada.", [
      `Ajuste por correção de registro do PMO (${cur.changeRequestCode})`,
    ]);
  }
  return cur;
}

export function updateDecision(db: Db, auth: AuthCtx, projectId: string, id: string, input: DecisionUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "decisões");
    await manualDecision(tx, projectId, id);
    if (input.decidedByPersonId !== undefined) await assertPerson(tx, input.decidedByPersonId);
    if (input.gateId !== undefined) await assertGate(tx, projectId, input.gateId);
    const cols: [Exclude<keyof DecisionUpdate, "options">, string][] = [
      ["title", "title"], ["context", "context"], ["decision", "decision"], ["rationale", "rationale"],
      ["decidedByPersonId", "decided_by"], ["decidedOn", "decided_on"], ["impact", "impact"],
      ["gateId", "gate_id"],
    ];
    const set = cols
      .filter(([k]) => input[k] !== undefined)
      .map(([k, c]) => sql`${sql.identifier(c)} = ${input[k] ?? null}`);
    if (input.options !== undefined) set.push(sql`options = ${JSON.stringify(input.options)}::jsonb`);
    if (set.length) await tx.execute(sql`update decision set ${sql.join(set, sql`, `)} where id = ${id}`);
    return (await selectDecisions(tx, projectId, id))[0]!;
  });
}

/** Exclusão lógica (NUC-08). */
export function archiveDecision(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "decisões");
    await manualDecision(tx, projectId, id);
    await tx.execute(sql`update decision set archived_at = now() where id = ${id}`);
    return { id, archived: true };
  });
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/**
 * FER-04: registro de Decisão da CR aprovada ou rejeitada (chamado na mesma
 * transação da decisão da CR, depois de gravado o status).
 */
export async function recordChangeRequestDecision(tx: Tx, projectId: string, crId: string, decidedByPersonId: string) {
  const r = await tx.execute<
    {
      code: string; title: string; justification: string | null; alternatives: string | null; status: string;
      note: string | null; days: number | null; cost: string | null;
    } & Record<string, unknown>
  >(
    sql`select code, title, justification, alternatives, status::text as status, decision_note as note,
          impact_days as days, impact_cost::text as cost
        from change_request where id = ${crId}`,
  );
  const cr = r.rows[0]!;
  const parts: string[] = [];
  if (cr.days !== null) parts.push(`Prazo: ${cr.days > 0 ? "+" : ""}${cr.days} dias úteis`);
  if (cr.cost !== null) parts.push(`Custo: ${Number(cr.cost) > 0 ? "+" : ""}${brl.format(Number(cr.cost))}`);
  const code = await nextProjectCode(tx, "decision", projectId, "DEC");
  const options = cr.alternatives?.trim() ? [cr.alternatives.trim()] : [];
  await tx.execute(
    sql`insert into decision (project_id, code, title, context, options, decision, rationale, decided_by, decided_on,
                              impact, change_request_id)
        values (${projectId}, ${code}, ${`${cr.code} — ${cr.title}`}, ${cr.justification}, ${JSON.stringify(options)}::jsonb,
                ${cr.status === "approved" ? "Change request aprovada" : "Change request rejeitada"}, ${cr.note},
                ${decidedByPersonId}, ${await orgToday(tx)}, ${parts.length ? parts.join(" · ") : null}, ${crId})`,
  );
}
