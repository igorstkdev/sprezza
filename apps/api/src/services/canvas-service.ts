// Project Model Canvas (§7.3): concepção rápida antes do TAP ou no Simples; gera o
// rascunho do TAP.
//
// Decisões do Igor (08/12/2026): os 13 blocos clássicos; "Gerar TAP" só no
// Tradicional/Híbrido, na Iniciação e com o TAP ainda em rascunho, e só preenche
// campos vazios (nunca sobrescreve o que foi digitado). No Simples o Canvas é
// registro e vira o TAP na promoção (SIM-05). Mapa aprovado:
//   Justificativas → justificativa · Objetivo SMART → objetivo · Benefícios →
//   critérios de sucesso · Produto + Requisitos + Grupos de entregas → escopo macro ·
//   Stakeholders → partes interessadas principais · Premissas → premissas ·
//   Restrições → restrições · Linha do tempo → marcos · Custos → orçamento (valor).
//   Equipe, Riscos e o texto de Custos ficam só no Canvas.
import { sql } from "drizzle-orm";
import type { CanvasBlocks } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { brDate } from "../lib/format.js";
import { canEditGovernance, assertGovernanceOpen, governanceReadable } from "./governance-service.js";
import { tradReadable } from "./traditional-service.js";

export interface CanvasDto {
  projectId: string;
  blocks: CanvasBlocks;
  canEdit: boolean;
  /** "Gerar rascunho do TAP" disponível (Tradicional/Híbrido na Iniciação, TAP em rascunho). */
  canGenerateCharter: boolean;
}

type CharterKey =
  | "objective" | "justification" | "macroScope" | "assumptions" | "constraints"
  | "keyMilestones" | "estimatedBudget" | "keyStakeholders" | "successCriteria";

const COLUMN: Record<CharterKey, string> = {
  objective: "objective",
  justification: "justification",
  macroScope: "macro_scope",
  assumptions: "assumptions",
  constraints: "constraints",
  keyMilestones: "key_milestones",
  estimatedBudget: "estimated_budget",
  keyStakeholders: "key_stakeholders",
  successCriteria: "success_criteria",
};

const t = (v: string | undefined | null) => (v && v.trim() ? v.trim() : null);

/** Mapa aprovado Canvas → TAP; só os campos que o Canvas tem preenchidos. */
export function canvasToCharter(b: CanvasBlocks): Partial<Record<CharterKey, unknown>> {
  const scope = [
    ["Produto", b.product], ["Requisitos", b.requirements], ["Grupos de entregas", b.deliverableGroups],
  ]
    .filter(([, v]) => t(v))
    .map(([k, v]) => `${k}: ${t(v)}`)
    .join("\n");
  const out: Partial<Record<CharterKey, unknown>> = {
    justification: t(b.justifications),
    objective: t(b.smartObjective),
    successCriteria: t(b.benefits),
    macroScope: scope || null,
    keyStakeholders: t(b.stakeholders),
    assumptions: t(b.assumptions),
    constraints: t(b.constraints),
    keyMilestones: b.timeline?.length ? b.timeline : null,
    estimatedBudget: b.costEstimate ?? null,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null)) as Partial<Record<CharterKey, unknown>>;
}

async function loadBlocks(tx: Tx, projectId: string): Promise<CanvasBlocks | null> {
  const r = await tx.execute<{ blocks: CanvasBlocks } & Record<string, unknown>>(
    sql`select blocks from project_canvas where project_id = ${projectId} and archived_at is null`,
  );
  return r.rows[0]?.blocks ?? null;
}

/**
 * Preenche no TAP (rascunho) só os campos vazios, a partir do Canvas.
 * Devolve os campos preenchidos. Usado pelo "Gerar TAP" e pela promoção (SIM-05).
 */
export async function fillCharterFromCanvas(tx: Tx, projectId: string): Promise<CharterKey[]> {
  const blocks = await loadBlocks(tx, projectId);
  if (!blocks) return [];
  await tx.execute(sql`insert into charter (project_id) values (${projectId}) on conflict (project_id) do nothing`);
  const cur = await tx.execute<Record<string, unknown>>(
    sql`select objective, justification, macro_scope, assumptions, constraints, key_milestones, estimated_budget,
          key_stakeholders, success_criteria
        from charter where project_id = ${projectId} for update`,
  );
  const row = cur.rows[0]!;
  const empty = (v: unknown) =>
    v === null || v === undefined || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);
  const filled: CharterKey[] = [];
  const set: ReturnType<typeof sql>[] = [];
  for (const [k, v] of Object.entries(canvasToCharter(blocks)) as [CharterKey, unknown][]) {
    if (!empty(row[COLUMN[k]])) continue;
    filled.push(k);
    set.push(sql`${sql.identifier(COLUMN[k])} = ${k === "keyMilestones" ? sql`${JSON.stringify(v)}::jsonb` : v}`);
  }
  if (set.length) await tx.execute(sql`update charter set ${sql.join(set, sql`, `)} where project_id = ${projectId}`);
  return filled;
}

interface CanvasCtx {
  canEdit: boolean;
  canGenerateCharter: boolean;
  /** Por que não edita (projeto aberto, mas fora da Iniciação). */
  closedReason: string | null;
}

/**
 * Simples: os papéis dos registros de governança. Tradicional/Híbrido: os do TAP
 * (PMO e Gerente), só na Iniciação. Scrum não tem Canvas.
 */
async function canvasCtx(tx: Tx, auth: AuthCtx, projectId: string, lock = false): Promise<CanvasCtx> {
  const a = await governanceReadable(tx, auth, projectId, lock);
  if (a.type === "simple") {
    return { canEdit: canEditGovernance(auth, a) && a.status !== "closed", canGenerateCharter: false, closedReason: null };
  }
  if (a.type !== "traditional" && a.type !== "hybrid") {
    throw new RuleError(422, "VALIDATION", "O Project Model Canvas é do Simples e da Iniciação do Tradicional/Híbrido.", [
      "Projeto Simples, Tradicional ou Híbrido",
    ]);
  }
  const tr = await tradReadable(tx, auth, projectId);
  const role = auth.role === "pmo" || (auth.role !== "viewer" && tr.isManager);
  const c = await tx.execute<{ approved_at: string | null } & Record<string, unknown>>(
    sql`select to_json(approved_at) #>> '{}' as approved_at from charter where project_id = ${projectId}`,
  );
  const approvedAt = c.rows[0]?.approved_at ?? null;
  const initiation = tr.phase === "initiation" && tr.status === "active";
  return {
    canEdit: role && initiation,
    canGenerateCharter: role && initiation && !approvedAt,
    closedReason: initiation ? null : "Projeto na Iniciação (o Canvas antecede o TAP)",
  };
}

export function getCanvas(db: Db, auth: AuthCtx, projectId: string): Promise<CanvasDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const ctx = await canvasCtx(tx, auth, projectId);
    return { projectId, blocks: (await loadBlocks(tx, projectId)) ?? {}, canEdit: ctx.canEdit, canGenerateCharter: ctx.canGenerateCharter };
  });
}

export function saveCanvas(db: Db, auth: AuthCtx, projectId: string, blocks: CanvasBlocks): Promise<CanvasDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await governanceReadable(tx, auth, projectId);
    const ctx = await canvasCtx(tx, auth, projectId, true);
    if (!ctx.canEdit) {
      if (a.type === "simple") {
        if (!canEditGovernance(auth, a)) {
          throw new RuleError(403, "NUC-01", "Só o PMO, o Responsável e os membros do projeto editam o Canvas.", ["Ser membro do projeto"]);
        }
        assertGovernanceOpen(a);
      }
      if (ctx.closedReason) {
        throw new RuleError(422, "VALIDATION", "Fora da Iniciação o Canvas fica somente leitura.", [ctx.closedReason]);
      }
      throw new RuleError(403, "NUC-01", "Só o PMO ou o Gerente do projeto editam o Canvas.", ["Ser o Gerente do projeto"]);
    }
    await tx.execute(
      sql`insert into project_canvas (project_id, blocks) values (${projectId}, ${JSON.stringify(blocks)}::jsonb)
          on conflict (project_id) do update set blocks = excluded.blocks`,
    );
    return { projectId, blocks, canEdit: true, canGenerateCharter: ctx.canGenerateCharter };
  });
}

export function generateCharter(db: Db, auth: AuthCtx, projectId: string): Promise<{ filled: CharterKey[] }> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await governanceReadable(tx, auth, projectId, true);
    if (a.type === "simple") {
      throw new RuleError(422, "VALIDATION", "No Simples o Canvas é registro; vira o TAP ao promover para Tradicional.", [
        "Projeto Tradicional ou Híbrido na Iniciação",
      ]);
    }
    const ctx = await canvasCtx(tx, auth, projectId);
    if (!ctx.canGenerateCharter) {
      const tr = await tradReadable(tx, auth, projectId);
      if (!(auth.role === "pmo" || (auth.role !== "viewer" && tr.isManager))) {
        throw new RuleError(403, "NUC-01", "Só o PMO ou o Gerente do projeto geram o TAP.", ["Ser o Gerente do projeto"]);
      }
      const c = await tx.execute<{ approved_at: string | null } & Record<string, unknown>>(
        sql`select to_json(approved_at) #>> '{}' as approved_at from charter where project_id = ${projectId}`,
      );
      const approvedAt = c.rows[0]?.approved_at;
      const missing: string[] = [];
      if (approvedAt) missing.push(`TAP em rascunho (aprovado em ${brDate(approvedAt)})`);
      if (ctx.closedReason) missing.push(ctx.closedReason);
      throw new RuleError(422, "TRD-01", "O rascunho do TAP só é gerado na Iniciação, com o TAP ainda não aprovado.", missing);
    }
    return { filled: await fillCharterFromCanvas(tx, projectId) };
  });
}
