// Acesso aos registros de governança (§7.1) em qualquer tipo de projeto.
//
// Decisão do Igor (08/12/2026): riscos, issues, decisões, lições e partes
// interessadas valem em todos os tipos; registram e editam o PMO, o
// Gerente/Responsável e os membros do projeto (no Scrum, PO, SM e Developers,
// que são `project_member`). O Leitor só consulta. Projeto encerrado é somente
// leitura (ajustes só por correção de registro do PMO).
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client.js";
import type { AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { assertVisible, projectAccess, type ProjectAccess } from "./project-service.js";

export interface GovAccess extends ProjectAccess {
  /** Fase do Tradicional/Híbrido; null nos demais tipos. */
  phase: string | null;
}

/** Quem vê o projeto (USR-05) consulta os registros. `lock` serializa as escritas do projeto. */
export async function governanceReadable(tx: Tx, auth: AuthCtx, projectId: string, lock = false): Promise<GovAccess> {
  const a = await projectAccess(tx, auth, projectId);
  assertVisible(a);
  const r = await tx.execute<{ phase: string | null } & Record<string, unknown>>(
    sql`select phase::text as phase from project where id = ${projectId} ${lock ? sql`for update` : sql``}`,
  );
  return { ...a, phase: r.rows[0]!.phase };
}

export function canEditGovernance(auth: AuthCtx, a: ProjectAccess): boolean {
  return auth.role !== "viewer" && (auth.role === "pmo" || a.manages || a.member);
}

export function assertGovernanceOpen(a: ProjectAccess): void {
  // Fatia 9b: o projeto Scrum cancelado também fica somente leitura (decisão do Igor, 09/12/2026).
  if (a.status !== "active") {
    const label = a.status === "cancelled" ? "Cancelado" : "Encerrado";
    throw new RuleError(422, "VALIDATION", `Projeto ${label.toLowerCase()} é somente leitura.`, [
      `Projeto ativo (situação atual: ${label}); ajustes só por correção de registro do PMO`,
    ]);
  }
}

/** Escrita: PMO, Gerente/Responsável e membros (Leitor nunca), com o projeto aberto. */
export async function governanceEditor(tx: Tx, auth: AuthCtx, projectId: string, what: string): Promise<GovAccess> {
  const a = await governanceReadable(tx, auth, projectId, true);
  if (!canEditGovernance(auth, a)) {
    throw new RuleError(403, "NUC-01", `Só o PMO, o Gerente/Responsável e os membros do projeto registram ${what}.`, [
      "Ser membro do projeto",
    ]);
  }
  assertGovernanceOpen(a);
  return a;
}

/** Próximo código sequencial do projeto (R-001, ISS-001, DEC-001…). */
export async function nextProjectCode(tx: Tx, table: string, projectId: string, prefix: string): Promise<string> {
  const n = await tx.execute<{ n: number } & Record<string, unknown>>(
    sql`select count(*)::int + 1 as n from ${sql.identifier(table)} where project_id = ${projectId}`,
  );
  return `${prefix}-${String(n.rows[0]!.n).padStart(3, "0")}`;
}

export interface GutDto {
  gravity: number;
  urgency: number;
  trend: number;
  score: number;
}

/** Colunas da matriz GUT para um select com `left join gut_score g`. */
export const gutColumns = sql`case when g.id is null then null
  else json_build_object('gravity', g.gravity, 'urgency', g.urgency, 'trend', g.trend, 'score', g.score) end as gut`;
