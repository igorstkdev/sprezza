// Baseline e gate G2 (docs/spec/04-projeto-tradicional.md §4.1, §4.4).
//   TRD-02 Baseline só aprova com todo pacote tendo responsável, datas, custo, horas e critério de aceite.
//   TRD-03 Baseline só aprova com riscos revisados e RACI com exatamente um "A" por entrega.
//
// Decisões do Igor (05/12/2026):
//   - "Riscos revisados" = ação "Revisar riscos" do Gerente posterior à última
//     mudança em risco; risco crítico sem dono ou plano também bloqueia (TRD-12).
//   - BAC = soma do custo planejado das tarefas; PV linear por dia útil.
//
// Escolhas de implementação (para revisão, docs/progresso.md):
//   - G2 em dois passos, como o G1: o patrocinador aprova a baseline (v1) e o
//     Gerente ou o PMO avança para a Execução (traditional-service.advancePhase).
//   - Pacote completo: responsável, ao menos uma tarefa (datas pelo CPM), custo e
//     horas > 0 (somas das tarefas) e critério de aceite.
//   - A baseline guarda um item por tarefa não cancelada e um por nó da EAP.
import { sql } from "drizzle-orm";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { pvCurve, type PvTask } from "../lib/evm.js";
import { loadPolicy } from "./policy-service.js";
import { loadCalendar } from "./simple-rules-service.js";
import { hasBaseline, lockSchedule, recomputeCpm, selectWbs } from "./schedule-service.js";
import { tradReadable } from "./traditional-service.js";

// ---------------------------------------------------------------- G2

/** TRD-02: pacotes incompletos, um texto por pacote. */
export async function packageGaps(tx: Tx, projectId: string): Promise<string[]> {
  const nodes = await selectWbs(tx, projectId);
  const out: string[] = [];
  for (const n of nodes) {
    if (n.kind !== "work_package") continue;
    const gaps: string[] = [];
    if (!n.responsiblePersonId) gaps.push("responsável");
    if (!n.taskCount) gaps.push("datas (nenhuma tarefa)");
    if (!(Number(n.plannedCost) > 0)) gaps.push("custo");
    if (!(Number(n.plannedHours) > 0)) gaps.push("horas");
    if (!n.acceptanceCriteria?.trim()) gaps.push("critério de aceite");
    if (gaps.length) out.push(`Pacote ${n.code} ${n.name}: falta ${gaps.join(", ")}`);
  }
  // Decisão do Igor (07/12/2026): o plano tem ao menos uma entrega (garante o G3).
  if (!nodes.some((n) => n.kind === "deliverable")) out.push("Ao menos uma entrega na EAP");
  if (!nodes.some((n) => n.kind === "work_package")) out.push("Ao menos um pacote de trabalho na EAP");
  return out;
}

export const RISKS_REVIEWED = "Riscos revisados pelo Gerente";

/** TRD-03: entregas sem exatamente um "A", riscos não revisados e riscos críticos sem dono/plano. */
export async function governanceGaps(tx: Tx, projectId: string): Promise<string[]> {
  const out: string[] = [];
  const d = await tx.execute<{ code: string; name: string; n: number } & Record<string, unknown>>(
    sql`select w.code, w.name,
          (select count(*) from raci_assignment r where r.wbs_node_id = w.id and r.letter = 'a' and r.archived_at is null)::int as n
        from wbs_node w where w.project_id = ${projectId} and w.kind = 'deliverable' and w.archived_at is null
        order by w.code`,
  );
  for (const x of d.rows) if (x.n !== 1) out.push(`Entrega ${x.code} ${x.name}: exatamente um "A" no RACI`);
  const reviewed = await tx.execute<{ ok: boolean } & Record<string, unknown>>(
    sql`select coalesce(
          (select max(reviewed_at) from risk_review where project_id = ${projectId} and archived_at is null)
            >= coalesce((select max(updated_at) from risk where project_id = ${projectId}), '-infinity'::timestamptz),
          false) as ok`,
  );
  if (!reviewed.rows[0]!.ok) out.push(RISKS_REVIEWED);
  const policy = await loadPolicy(tx);
  const crit = await tx.execute<{ code: string; title: string } & Record<string, unknown>>(
    sql`select code, title from risk
        where project_id = ${projectId} and archived_at is null and status not in ('closed')
          and score >= ${policy.criticalRiskScore}
          and (owner_person_id is null or coalesce(trim(response_plan), '') = '')
        order by code`,
  );
  for (const r of crit.rows) out.push(`Risco ${r.code} ${r.title}: dono e plano de resposta (TRD-12)`);
  return out;
}

// ---------------------------------------------------------------- versões

/**
 * Grava a baseline vN: itens por tarefa e por nó da EAP e a curva S (PV
 * acumulado por semana). As datas vêm do CPM recalculado agora.
 */
export async function createBaselineVersion(
  tx: Tx,
  projectId: string,
  userId: string,
  changeRequestId: string | null,
): Promise<number> {
  await recomputeCpm(tx, projectId);
  const v = await tx.execute<{ v: number } & Record<string, unknown>>(
    sql`select coalesce(max(version), 0)::int + 1 as v from baseline where project_id = ${projectId}`,
  );
  const version = v.rows[0]!.v;
  const b = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`insert into baseline (project_id, version, approved_by, approved_at, change_request_id)
        values (${projectId}, ${version}, ${userId}, now(), ${changeRequestId}) returning id`,
  );
  const baselineId = b.rows[0]!.id;
  await tx.execute(
    sql`insert into baseline_item (baseline_id, task_id, planned_start, planned_finish, planned_hours, planned_cost, snapshot)
        select ${baselineId}, t.id, t.planned_start, t.planned_finish, t.planned_hours, t.planned_cost,
               jsonb_build_object('code', t.code, 'name', t.name, 'kind', t.kind, 'durationDays', t.duration_days,
                                  'wbsNodeId', t.wbs_node_id, 'responsiblePersonId', t.responsible_person_id)
        from task t where t.project_id = ${projectId} and t.archived_at is null and t.status <> 'cancelled'`,
  );
  // TRD-14 (fatia 5b): entrega cancelada por CR e o que está abaixo dela saem da baseline nova.
  // As tarefas já concluídas dessa entrega continuam nos itens de tarefa acima (o EV delas não some);
  // as abertas foram canceladas pela operação e já ficaram de fora.
  const nodes = await selectWbs(tx, projectId);
  const dropped = new Set<string>();
  for (const n of nodes) {
    if (n.deliverableStatus === "cancelled" || (n.parentId && dropped.has(n.parentId))) dropped.add(n.id);
  }
  for (const n of nodes) {
    if (dropped.has(n.id)) continue;
    const dates = await tx.execute<{ s: string | null; f: string | null } & Record<string, unknown>>(
      sql`with recursive sub as (select id from wbs_node where id = ${n.id}
                                 union all select w.id from wbs_node w join sub on w.parent_id = sub.id where w.archived_at is null)
          select min(t.planned_start)::text as s, max(t.planned_finish)::text as f
          from task t where t.wbs_node_id in (select id from sub) and t.archived_at is null and t.status <> 'cancelled'`,
    );
    await tx.execute(
      sql`insert into baseline_item (baseline_id, wbs_node_id, planned_start, planned_finish, planned_hours, planned_cost, snapshot)
          values (${baselineId}, ${n.id}, ${dates.rows[0]?.s ?? null}, ${dates.rows[0]?.f ?? null},
                  ${n.plannedHours}, ${n.plannedCost},
                  ${JSON.stringify({
                    code: n.code, name: n.name, kind: n.kind, responsiblePersonId: n.responsiblePersonId,
                    acceptanceCriteria: n.acceptanceCriteria, dictionary: n.dictionary,
                  })}::jsonb)`,
    );
  }
  const curve = pvCurve(await baselinePvTasks(tx, baselineId), await loadCalendar(tx));
  for (const c of curve) {
    await tx.execute(
      sql`insert into baseline_pv (baseline_id, period_start, pv_cumulative) values (${baselineId}, ${c.weekStart}, ${c.pvCumulative})`,
    );
  }
  return version;
}

/** Tarefas da baseline como entrada do PV. */
export async function baselinePvTasks(tx: Tx, baselineId: string): Promise<PvTask[]> {
  const r = await tx.execute<{ id: string; cost: number; start: string; finish: string; milestone: boolean } & Record<string, unknown>>(
    sql`select task_id as id, coalesce(planned_cost, 0)::float8 as cost, planned_start::text as start,
          planned_finish::text as finish, (snapshot->>'kind') = 'milestone' as milestone
        from baseline_item where baseline_id = ${baselineId} and task_id is not null and planned_start is not null`,
  );
  return r.rows;
}

export interface BaselineVersionDto {
  id: string;
  version: number;
  approvedAt: string;
  approvedByName: string | null;
  changeRequestId: string | null;
  changeRequestCode: string | null;
  bac: string;
  plannedFinish: string | null;
  items: {
    taskId: string | null;
    wbsNodeId: string | null;
    code: string;
    name: string;
    plannedStart: string | null;
    plannedFinish: string | null;
    plannedHours: string | null;
    plannedCost: string | null;
  }[];
}

export interface BaselineDto {
  versions: BaselineVersionDto[];
  /** O que falta para aprovar a v1 (TRD-02 e TRD-03), vazio se já existe. */
  missing: { code: "TRD-02" | "TRD-03"; items: string[] }[];
  canApprove: boolean;
}

export function getBaseline(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx): Promise<BaselineDto> => {
    const a = await tradReadable(tx, auth, projectId);
    const v = await tx.execute<Omit<BaselineVersionDto, "items"> & Record<string, unknown>>(
      sql`select b.id, b.version, to_json(b.approved_at) #>> '{}' as "approvedAt", pe.name as "approvedByName",
            b.change_request_id as "changeRequestId", cr.code as "changeRequestCode",
            coalesce((select sum(planned_cost) from baseline_item where baseline_id = b.id and task_id is not null), 0)::text as bac,
            (select max(planned_finish)::text from baseline_item where baseline_id = b.id and task_id is not null) as "plannedFinish"
          from baseline b
          left join app_user u on u.id = b.approved_by
          left join person pe on pe.id = u.person_id
          left join change_request cr on cr.id = b.change_request_id
          where b.project_id = ${projectId} order by b.version`,
    );
    const versions: BaselineVersionDto[] = [];
    for (const row of v.rows) {
      const items = await tx.execute<BaselineVersionDto["items"][number] & Record<string, unknown>>(
        sql`select task_id as "taskId", wbs_node_id as "wbsNodeId", snapshot->>'code' as code, snapshot->>'name' as name,
              planned_start::text as "plannedStart", planned_finish::text as "plannedFinish",
              planned_hours::text as "plannedHours", planned_cost::text as "plannedCost"
            from baseline_item where baseline_id = ${row.id}
            order by (task_id is null) desc, snapshot->>'code'`,
      );
      versions.push({ ...row, items: items.rows });
    }
    const missing: BaselineDto["missing"] = [];
    if (!versions.length && a.phase === "planning") {
      const p = await packageGaps(tx, projectId);
      if (p.length) missing.push({ code: "TRD-02", items: p });
      const g = await governanceGaps(tx, projectId);
      if (g.length) missing.push({ code: "TRD-03", items: g });
    }
    return {
      versions,
      missing,
      canApprove: !versions.length && a.phase === "planning" && a.sponsorPersonId === auth.personId,
    };
  });
}

/** G2: o patrocinador aprova a baseline v1 (TRD-02, TRD-03). */
export function approveBaseline(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    if (!a.sponsorPersonId || a.sponsorPersonId !== auth.personId) {
      throw new RuleError(403, "TRD-04", "Só o patrocinador do projeto aprova a baseline.", [
        `Ser o patrocinador do projeto${a.sponsorName ? ` (${a.sponsorName})` : ""}`,
      ]);
    }
    await lockSchedule(tx, projectId);
    if (await hasBaseline(tx, projectId)) {
      throw new RuleError(422, "VALIDATION", "A baseline já foi aprovada; mudanças agora só por change request.", [
        "Change request aprovada",
      ]);
    }
    if (a.phase !== "planning") {
      throw new RuleError(422, "VALIDATION", "A baseline é aprovada no Planejamento.", ["Projeto no Planejamento"]);
    }
    const p = await packageGaps(tx, projectId);
    if (p.length) throw new RuleError(422, "TRD-02", "Há pacotes de trabalho incompletos: a baseline não pode ser aprovada.", p);
    const g = await governanceGaps(tx, projectId);
    if (g.length) throw new RuleError(422, "TRD-03", "Faltam riscos revisados ou o RACI das entregas.", g);
    await setAuditTag(tx, "method_action", null);
    const version = await createBaselineVersion(tx, projectId, auth.userId, null);
    await setAuditTag(tx, null, null);
    return { projectId, version };
  });
}
