// Correção de registro (§2.4): só PMO (COR-01), só dados e nunca estado (COR-02),
// motivo >= 15 caracteres (COR-03). Grava audit_log.action = 'correction',
// base da marca "corrigido" (COR-04, fatia 5) e do Índice de Aderência (COR-05, fatia 9).
import { sql } from "drizzle-orm";
import { CORRECTION_REASON_MIN, type RuleWarning } from "@sprezza/shared";
import { evaluateOverload } from "./allocation-service.js";
import { recomputeCpm, recomputeForecast } from "./schedule-service.js";
import { orgToday } from "./simple-rules-service.js";
import { setAuditTag, withTx, type Db } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";

interface Correctable {
  /** Campos de dado: datas, valores, textos, responsável. */
  data: readonly string[];
  /** Campos de estado: nunca mudam por correção. */
  state: readonly string[];
}

// Entidades corrigíveis nesta fatia. Cada fatia nova acrescenta as suas.
export const CORRECTABLE: Record<string, Correctable> = {
  person: { data: ["name", "email", "job_title", "department", "hours_per_week"], state: ["active"] },
  project: {
    data: [
      "code", "name", "sponsor_person_id", "manager_person_id", "department", "start_date",
      "end_date", "budget_total", "description", "objectives", "tags", "program_id",
    ],
    state: ["status", "phase", "type", "promoted_from_simple_at"],
  },
  project_member: { data: ["allocation_pct", "start_date", "end_date"], state: [] },
  holiday: { data: ["date", "name"], state: [] },
  absence: { data: ["start_date", "end_date", "reason"], state: [] },
  rate_card: { data: ["hourly_rate", "valid_from", "valid_to"], state: [] },
  // Fatia 5a (COR-04): só dados da tarefa. Planejados mudam por CR (TRD-05);
  // % e status são estado (TRD-09/11).
  task: {
    data: ["name", "responsible_person_id", "notes", "actual_start", "actual_finish"],
    state: ["status", "percent_complete", "kind", "wbs_node_id", "rework_of_task_id", "simple_status_id", "last_progress_on"],
  },
  // Fatia 8a: decisão gerada por CR (FER-04) só muda por correção; o vínculo com a CR e o projeto são estado.
  decision: {
    data: ["title", "context", "options", "decision", "rationale", "decided_by", "decided_on", "impact"],
    state: ["code", "project_id", "change_request_id", "gate_id"],
  },
  stakeholder: {
    data: ["organization", "interest", "influence", "engagement_strategy"],
    state: ["project_id", "person_id", "external_name"],
  },
  // Fatia 8b: só metadados do documento; a versão (FER-05) e o vínculo não mudam por correção.
  document: {
    data: ["title", "folder"],
    state: ["project_id", "current_version", "linked_type", "linked_id"],
  },
};

/** Colunas jsonb corrigíveis. */
const JSONB_COLUMNS: Record<string, readonly string[]> = { decision: ["options"] };

/** Campos do plano: depois da baseline só mudam por change request (TRD-05). */
const PLANNED: Record<string, readonly string[]> = {
  task: ["planned_start", "planned_finish", "planned_hours", "planned_cost", "duration_days"],
  project: ["start_date"],
};

/** Colunas de controle: arquivar é mudança de estado; o resto é do sistema. */
const CONTROL = ["id", "org_id", "created_at", "created_by", "updated_at", "updated_by", "archived_at"];

export async function correctRecord(
  db: Db,
  auth: AuthCtx,
  input: { entityType: string; entityId: string; changes: Record<string, unknown>; reason?: string | undefined },
) {
  assertCan(auth, "correctRecord", "COR-01");

  const reason = (input.reason ?? "").trim();
  if (reason.length < CORRECTION_REASON_MIN) {
    throw new RuleError(422, "COR-03", "A correção precisa de um motivo.", [
      `Motivo com no mínimo ${CORRECTION_REASON_MIN} caracteres (faltam ${CORRECTION_REASON_MIN - reason.length})`,
    ]);
  }

  const spec = CORRECTABLE[input.entityType];
  if (!spec) {
    throw new RuleError(422, "VALIDATION", "Este tipo de registro não aceita correção.", [
      `Tipo entre: ${Object.keys(CORRECTABLE).join(", ")}`,
    ]);
  }
  const fields = Object.keys(input.changes);
  if (fields.length === 0) {
    throw new RuleError(422, "VALIDATION", "Nada a corrigir.", ["Ao menos um campo alterado"]);
  }
  const stateFields = fields.filter((f) => spec.state.includes(f) || CONTROL.includes(f));
  if (stateFields.length) {
    throw new RuleError(422, "COR-02", "A correção altera dados, nunca o estado.", [
      `Remover da correção: ${stateFields.join(", ")}`,
      "Para mudar estado, use a ação própria do método",
    ]);
  }
  if (input.entityType === "task") {
    const planned = fields.filter((f) => PLANNED.task!.includes(f));
    if (planned.length) {
      throw new RuleError(422, "TRD-05", "Escopo, datas e custo planejados mudam pela change request, não por correção.", [
        `Remover da correção: ${planned.join(", ")}`,
        "Change request aprovada",
      ]);
    }
  }
  const unknown = fields.filter((f) => !spec.data.includes(f));
  if (unknown.length) {
    throw new RuleError(422, "VALIDATION", "Campos que não existem ou não aceitam correção.", unknown);
  }

  return withTx(db, dbCtx(auth), async (tx) => {
    const table = sql.identifier(input.entityType);
    // Decisão do Igor (03/12/2026): sem nenhum valor diferente do atual, nada a corrigir.
    // A comparação é no banco, no tipo da coluna (40 e 40.00 são o mesmo valor).
    // Colunas jsonb (decision.options) vão como JSON; o driver mandaria um array JS como array do Postgres.
    const valueOf = (f: string) =>
      JSONB_COLUMNS[input.entityType]?.includes(f)
        ? sql`${JSON.stringify(input.changes[f])}::jsonb`
        : sql`${sql.param(input.changes[f])}`;
    const diffs = fields.map((f) => sql`${sql.identifier(f)} is distinct from ${valueOf(f)}`);
    const cur = await tx.execute<{ changed: boolean } & Record<string, unknown>>(
      sql`select (${sql.join(diffs, sql` or `)}) as changed from ${table}
          where id = ${input.entityId} and archived_at is null for update`,
    );
    if (!cur.rows[0]) throw notFound("Registro");
    if (input.entityType === "task" && (fields.includes("actual_start") || fields.includes("actual_finish"))) {
      const b = await tx.execute<{ b: boolean } & Record<string, unknown>>(
        sql`select is_agile_block as b from task where id = ${input.entityId}`,
      );
      if (b.rows[0]?.b) {
        throw new RuleError(422, "HIB-03", "As datas reais do pacote ágil vêm das sprints e dos itens Feitos.", [
          "Remover da correção: actual_start, actual_finish",
        ]);
      }
    }
    let predictive = false;
    if (input.entityType === "project") {
      const t = await tx.execute<{ type: string } & Record<string, unknown>>(
        sql`select type::text as type from project where id = ${input.entityId}`,
      );
      predictive = t.rows[0]?.type === "traditional" || t.rows[0]?.type === "hybrid";
      // Decisão do Igor (04/12/2026): patrocinador e gerente do Tradicional só
      // mudam pela ação própria do PMO ("Trocar patrocinador ou gerente").
      const roles = fields.filter((f) => f === "sponsor_person_id" || f === "manager_person_id");
      if (predictive && roles.length) {
        throw new RuleError(422, "COR-02", "Patrocinador e gerente mudam pela ação própria, não por correção.", [
          `Remover da correção: ${roles.join(", ")}`,
          "Usar \"Trocar patrocinador ou gerente\" (PMO)",
        ]);
      }
    }
    // TRD-05: com baseline, o início do Tradicional (que move todas as datas planejadas) só muda por CR.
    if (predictive && fields.some((f) => PLANNED.project!.includes(f))) {
      const b = await tx.execute(sql`select 1 from baseline where project_id = ${input.entityId} limit 1`);
      if (b.rows.length) {
        throw new RuleError(422, "TRD-05", "Com a baseline aprovada, o início do projeto só muda por change request.", [
          "Remover da correção: start_date",
        ]);
      }
    }
    if (!cur.rows[0].changed) {
      throw new RuleError(422, "COR-02", "Nada a corrigir: os valores informados são iguais aos atuais.", [
        "Ao menos um campo com valor diferente do atual",
      ]);
    }

    await setAuditTag(tx, "correction", reason);
    const sets = fields.map((f) => sql`${sql.identifier(f)} = ${valueOf(f)}`);
    const r = await tx.execute(
      sql`update ${table} set ${sql.join(sets, sql`, `)}
          where id = ${input.entityId} and archived_at is null returning id`,
    );
    await setAuditTag(tx, null, null);
    if (!r.rowCount) throw notFound("Registro");
    if (input.entityType === "task" && (fields.includes("actual_start") || fields.includes("actual_finish"))) {
      // TRD-09 continua valendo sobre os dados corrigidos.
      const t = await tx.execute<{ ok: boolean } & Record<string, unknown>>(
        sql`select (coalesce(percent_complete, 0) = 0 or actual_start is not null)
                 and (actual_finish is null or (actual_start is not null and actual_finish >= actual_start))
                 and ((status = 'completed') = (actual_finish is not null) or status = 'cancelled')
                 and (status <> 'not_started' or actual_start is null)
                 and greatest(actual_start, actual_finish) is not distinct from least(greatest(actual_start, actual_finish),
                       (select (now() at time zone o.timezone)::date from organization o where o.id = app_org_id())) as ok,
                 project_id as "projectId"
            from task where id = ${input.entityId}`,
      );
      if (!t.rows[0]?.ok) {
        throw new RuleError(422, "TRD-09", "A correção deixaria as datas reais incoerentes com o avanço.", [
          "Início real quando há avanço (e só em tarefa iniciada); término real só em tarefa concluída e depois do início; datas reais até hoje",
        ]);
      }
      await recomputeForecast(tx, t.rows[0].projectId as string, await orgToday(tx));
    }
    // Corrigir % ou período de alocação reavalia a sobrecarga (NUC-06).
    // TRD-07: corrigir o início do Tradicional recalcula o cronograma.
    if (predictive && fields.includes("start_date")) await recomputeCpm(tx, input.entityId);
    let warnings: RuleWarning[] = [];
    if (input.entityType === "project_member") {
      const m = await tx.execute<{ person_id: string } & Record<string, unknown>>(
        sql`select person_id from project_member where id = ${input.entityId}`,
      );
      warnings = await evaluateOverload(tx, m.rows[0]!.person_id);
    }
    return { entityType: input.entityType, entityId: input.entityId, corrected: fields, warnings };
  });
}
