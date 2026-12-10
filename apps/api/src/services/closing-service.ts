// Tradicional — aceite das entregas, gates G3 e G4 e termo de encerramento
// (docs/spec/04-projeto-tradicional.md §4.1 e §4.6).
//   TRD-10 Pacote só é concluído com todas as tarefas concluídas e aceite da entrega registrado.
//   TRD-14 Encerramento só abre com todas as entregas aceitas ou canceladas por CR.
//   TRD-15 Projeto só encerra com lições aprendidas, riscos/issues fechados ou transferidos e termo aprovado.
//
// Decisões do Igor:
//   - 05/12/2026: o aceite é de quem tem o "A" no RACI, com todas as tarefas concluídas ou canceladas.
//   - 07/12/2026: pacote concluído é derivado (sem ação própria); aceite é final;
//     entrega cancelada só pela operação cancel_deliverable da CR; status
//     "transferido" em risco e issue; termo redigido por Gerente/PMO e aprovado só
//     pelo patrocinador; no Encerramento só a governança segue aberta; depois do G4,
//     fase e situação do projeto ficam "encerrado".
import { sql } from "drizzle-orm";
import { TASK_STATUS_LABELS, type ClosureTermInput, type TaskStatus } from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { brDate } from "../lib/format.js";
import { agilePackageGaps } from "./hybrid-service.js";
import { evaluateOverload } from "./allocation-service.js";
import { selectWbs } from "./schedule-service.js";
import { tradReadable, type TradAccess } from "./traditional-service.js";

// ---------------------------------------------------------------- aceite (TRD-10)

export function acceptDeliverable(db: Db, auth: AuthCtx, projectId: string, nodeId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    await tx.execute(sql`select 1 from wbs_node where id = ${nodeId} and project_id = ${projectId} for update`);
    const node = (await selectWbs(tx, projectId)).find((n) => n.id === nodeId);
    if (!node) throw notFound("Item da EAP");
    if (node.kind !== "deliverable") {
      throw new RuleError(422, "VALIDATION", "O aceite é registrado na entrega.", ["Entrega da EAP"]);
    }
    const label = `${node.code} ${node.name}`;
    if (!node.accountablePersonId || node.accountablePersonId !== auth.personId) {
      throw new RuleError(403, "TRD-10", `Só quem tem o "A" no RACI registra o aceite da entrega ${label}.`, [
        node.accountableName ? `Ser o "A" do RACI da entrega (${node.accountableName})` : `Um "A" no RACI da entrega ${label}`,
      ]);
    }
    if (a.status !== "active" || a.phase !== "execution") {
      throw new RuleError(422, "VALIDATION", "O aceite das entregas é registrado na Execução.", ["Projeto ativo na Execução e controle"]);
    }
    if (node.deliverableStatus === "accepted") {
      throw new RuleError(422, "VALIDATION", `A entrega ${label} já foi aceita; o aceite é final.`, [
        `Entrega sem aceite (aceita em ${brDate(node.acceptedAt!)})`,
      ]);
    }
    if (node.deliverableStatus === "cancelled") {
      throw new RuleError(422, "VALIDATION", `A entrega ${label} foi cancelada pela ${node.cancelledByCrCode}.`, ["Entrega não cancelada"]);
    }
    // HIB-05: o pacote ágil só é aceito com o backlog concluído ou com os restantes descartados pelo PO.
    const agile = await agilePackageGaps(tx, nodeId);
    if (agile.length) {
      throw new RuleError(422, "HIB-05", `A entrega ${label} tem itens ativos no backlog de pacote ágil.`, agile);
    }
    const open = await tx.execute<{ code: string; name: string; status: TaskStatus } & Record<string, unknown>>(
      sql`select t.code, t.name, t.status::text as status
          from task t join wbs_node w on w.id = t.wbs_node_id
          where w.parent_id = ${nodeId} and w.archived_at is null and t.archived_at is null
            and t.status not in ('completed', 'cancelled')
          order by w.rank, t.rank`,
    );
    if (open.rows.length) {
      throw new RuleError(
        422,
        "TRD-10",
        `A entrega ${label} só é aceita com todas as tarefas concluídas ou canceladas.`,
        open.rows.map((t) => `Tarefa ${t.code} ${t.name}: ${TASK_STATUS_LABELS[t.status]}`),
      );
    }
    await setAuditTag(tx, "method_action", null);
    await tx.execute(sql`update wbs_node set accepted_by = ${auth.userId}, accepted_at = now() where id = ${nodeId}`);
    await setAuditTag(tx, null, null);
    return (await selectWbs(tx, projectId)).find((n) => n.id === nodeId)!;
  });
}

// ---------------------------------------------------------------- gates G3 e G4

/**
 * TRD-14: entregas ainda sem aceite nem cancelamento por CR, na ordem da EAP.
 * Decisão do Igor (07/12/2026): CR submetida e não decidida também bloqueia o G3.
 */
export async function g3Missing(tx: Tx, projectId: string): Promise<string[]> {
  const out = (await selectWbs(tx, projectId))
    .filter((n) => n.deliverableStatus === "open")
    .map((n) => `Entrega ${n.code} ${n.name}: aceite ou cancelamento por change request`);
  const crs = await tx.execute<{ code: string; title: string } & Record<string, unknown>>(
    sql`select code, title from change_request
        where project_id = ${projectId} and archived_at is null and status = 'submitted' order by code`,
  );
  for (const c of crs.rows) out.push(`Change request ${c.code} ${c.title}: aprovar ou rejeitar`);
  return out;
}

export const TERM_APPROVAL_MISSING = "Termo de encerramento aprovado pelo patrocinador";

/** TRD-15: o que falta para encerrar, na ordem da §4.1. */
export async function g4Missing(tx: Tx, projectId: string): Promise<string[]> {
  const out: string[] = [];
  const l = await tx.execute<{ n: number } & Record<string, unknown>>(
    sql`select count(*)::int as n from lesson_learned where project_id = ${projectId} and archived_at is null`,
  );
  if (!l.rows[0]!.n) out.push("Ao menos uma lição aprendida");
  const risks = await tx.execute<{ code: string; title: string } & Record<string, unknown>>(
    sql`select code, title from risk where project_id = ${projectId} and archived_at is null
          and status not in ('closed', 'transferred') order by code`,
  );
  for (const r of risks.rows) out.push(`Risco ${r.code} ${r.title}: fechado ou transferido`);
  const issues = await tx.execute<{ code: string; title: string } & Record<string, unknown>>(
    sql`select code, title from issue where project_id = ${projectId} and archived_at is null
          and status not in ('closed', 'transferred') order by code`,
  );
  for (const i of issues.rows) out.push(`Issue ${i.code} ${i.title}: fechada ou transferida`);
  const t = await tx.execute(
    sql`select 1 from closure_term where project_id = ${projectId} and approved_at is not null and archived_at is null`,
  );
  if (!t.rows.length) out.push(TERM_APPROVAL_MISSING);
  return out;
}

/** G3: Execução → Encerramento. Chamado por advancePhase com o projeto travado. */
export async function passG3(tx: Tx, projectId: string): Promise<void> {
  const missing = await g3Missing(tx, projectId);
  if (missing.length) {
    throw new RuleError(422, "TRD-14", "O Encerramento só abre com todas as entregas aceitas ou canceladas por change request.", missing);
  }
  await setAuditTag(tx, "state_change", null);
  await tx.execute(sql`update project set phase = 'closing' where id = ${projectId}`);
  await setAuditTag(tx, null, null);
}

/** G4: Encerramento → projeto encerrado. Reavalia a sobrecarga (NUC-06) e resolve os alertas do projeto. */
export async function passG4(tx: Tx, projectId: string): Promise<void> {
  const missing = await g4Missing(tx, projectId);
  if (missing.length) {
    throw new RuleError(422, "TRD-15", "O projeto só encerra com lições aprendidas, riscos e issues fechados ou transferidos e o termo aprovado.", missing);
  }
  await setAuditTag(tx, "state_change", null);
  await tx.execute(sql`update project set phase = 'closed', status = 'closed' where id = ${projectId}`);
  await setAuditTag(tx, null, null);
  const people = await tx.execute<{ person_id: string } & Record<string, unknown>>(
    sql`select distinct person_id from project_member where project_id = ${projectId} and archived_at is null`,
  );
  for (const p of people.rows) await evaluateOverload(tx, p.person_id);
  await tx.execute(
    sql`update alert set resolved_at = now() where project_id = ${projectId} and resolved_at is null and archived_at is null`,
  );
}

// ---------------------------------------------------------------- termo de encerramento

export interface ClosureTermDto {
  summary: string | null;
  resultsVsObjectives: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
}

export interface ClosureDto {
  term: ClosureTermDto;
  /** Campos do termo que faltam para a aprovação. */
  termMissing: string[];
  /** Checklist do G4 (TRD-15), calculado no servidor. */
  missing: string[];
  canEdit: boolean;
  canApprove: boolean;
}

const EMPTY_TERM: ClosureTermDto = { summary: null, resultsVsObjectives: null, approvedAt: null, approvedByName: null };

export function termMissing(t: ClosureTermDto): string[] {
  const out: string[] = [];
  if (!t.summary?.trim()) out.push("Resumo");
  if (!t.resultsVsObjectives?.trim()) out.push("Resultados × objetivos");
  return out;
}

async function loadTerm(tx: Tx, projectId: string, lock = false): Promise<ClosureTermDto> {
  const r = await tx.execute<ClosureTermDto & Record<string, unknown>>(
    sql`select c.summary, c.results_vs_objectives as "resultsVsObjectives",
          to_json(c.approved_at) #>> '{}' as "approvedAt", ap.name as "approvedByName"
        from closure_term c
        left join app_user u on u.id = c.approved_by left join person ap on ap.id = u.person_id
        where c.project_id = ${projectId} and c.archived_at is null ${lock ? sql`for update of c` : sql``}`,
  );
  return r.rows[0] ?? EMPTY_TERM;
}

const isEditor = (auth: AuthCtx, a: TradAccess) => auth.role === "pmo" || (auth.role !== "viewer" && a.isManager);
const isSponsor = (auth: AuthCtx, a: TradAccess) => !!a.sponsorPersonId && a.sponsorPersonId === auth.personId;

async function closureDto(tx: Tx, auth: AuthCtx, a: TradAccess): Promise<ClosureDto> {
  const term = await loadTerm(tx, a.id);
  const open = a.phase === "closing" && a.status === "active" && !term.approvedAt;
  return {
    term,
    termMissing: termMissing(term),
    missing: a.phase === "closing" || a.phase === "closed" ? await g4Missing(tx, a.id) : [],
    canEdit: open && isEditor(auth, a),
    canApprove: open && isSponsor(auth, a),
  };
}

function assertClosingPhase(a: TradAccess) {
  if (a.status !== "active" || a.phase !== "closing") {
    throw new RuleError(422, "VALIDATION", "O termo de encerramento é redigido no Encerramento.", [
      "Projeto ativo no Encerramento (gate G3)",
    ]);
  }
}

export function getClosure(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => closureDto(tx, auth, await tradReadable(tx, auth, projectId)));
}

/** Rascunho do termo: Gerente e PMO; aprovado, fica somente leitura. */
export function updateClosureTerm(db: Db, auth: AuthCtx, projectId: string, input: ClosureTermInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    if (!isEditor(auth, a)) {
      throw new RuleError(403, "NUC-01", "Só o PMO ou o Gerente do projeto redigem o termo de encerramento.", ["Ser o Gerente do projeto"]);
    }
    assertClosingPhase(a);
    await tx.execute(sql`insert into closure_term (project_id) values (${projectId}) on conflict (project_id) do nothing`);
    const cur = await loadTerm(tx, projectId, true);
    if (cur.approvedAt) {
      throw new RuleError(422, "TRD-15", "O termo aprovado pelo patrocinador não muda mais.", [
        `Termo em rascunho (aprovado em ${brDate(cur.approvedAt)})`,
      ]);
    }
    const blank = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
    const set: ReturnType<typeof sql>[] = [];
    if (input.summary !== undefined) set.push(sql`summary = ${blank(input.summary)}`);
    if (input.resultsVsObjectives !== undefined) set.push(sql`results_vs_objectives = ${blank(input.resultsVsObjectives)}`);
    if (set.length) await tx.execute(sql`update closure_term set ${sql.join(set, sql`, `)} where project_id = ${projectId}`);
    return closureDto(tx, auth, a);
  });
}

/** TRD-15: só o patrocinador aprova, e só o termo completo. */
export function approveClosureTerm(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await tradReadable(tx, auth, projectId, true);
    if (!isSponsor(auth, a)) {
      throw new RuleError(403, "TRD-15", "Só o patrocinador do projeto aprova o termo de encerramento.", [
        `Ser o patrocinador do projeto${a.sponsorName ? ` (${a.sponsorName})` : ""}`,
      ]);
    }
    assertClosingPhase(a);
    const cur = await loadTerm(tx, projectId, true);
    if (cur.approvedAt) {
      throw new RuleError(422, "VALIDATION", "O termo de encerramento já foi aprovado.", [
        `Termo em rascunho (aprovado em ${brDate(cur.approvedAt)})`,
      ]);
    }
    const missing = termMissing(cur);
    if (missing.length) throw new RuleError(422, "TRD-15", "O termo de encerramento está incompleto.", missing);
    await setAuditTag(tx, "method_action", null);
    await tx.execute(sql`update closure_term set approved_by = ${auth.userId}, approved_at = now() where project_id = ${projectId}`);
    await setAuditTag(tx, null, null);
    return closureDto(tx, auth, a);
  });
}
