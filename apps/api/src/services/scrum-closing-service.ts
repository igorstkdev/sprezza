// Fatia 9b — encerrar e cancelar projeto Scrum. Decisões do Igor (09/12/2026):
//   - PO ou PMO; só sem sprint aberta (Planning a Retro);
//   - encerrar exige ao menos 1 lição aprendida; com Product Goal ativo, o PO
//     diz se foi alcançado ou abandonado (o PMO não decide por ele);
//   - cancelar exige motivo ≥ 15 (vai para audit_log.reason) e abandona o
//     Product Goal ativo;
//   - o projeto fica somente leitura, a saúde congela, os alertas do projeto
//     são resolvidos e a sobrecarga (NUC-06) é reavaliada, como no G4.
import { sql } from "drizzle-orm";
import { PROJECT_CANCEL_REASON_MIN } from "@sprezza/shared";
import { setAuditTag, withTx, type Db, type Tx } from "../db/client.js";
import { isPmo, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { evaluateOverload } from "./allocation-service.js";
import { insertedSummary, type ProjectSummary } from "./project-service.js";
import { scrumAccess, type ScrumAccess } from "./scrum-service.js";

export const PROJECT_STATUS_LABEL: Record<string, string> = { active: "Ativo", closed: "Encerrado", cancelled: "Cancelado" };
const OPEN_SPRINT_LABEL: Record<string, string> = {
  planning: "Planning",
  active: "Em andamento",
  review: "Em Review",
  retro: "Em Retro",
};

async function closingAccess(tx: Tx, auth: AuthCtx, projectId: string, what: string): Promise<ScrumAccess> {
  const a = await scrumAccess(tx, auth, projectId);
  if (auth.role === "viewer") {
    throw new RuleError(403, "NUC-01", "O perfil Leitor só consulta.", ["Perfil que trabalha no projeto"]);
  }
  if (!isPmo(auth) && !a.roles.has("po")) {
    throw new RuleError(403, "NUC-01", `Só o Product Owner ou o PMO ${what} o projeto.`, ["Ser Product Owner do projeto ou PMO"]);
  }
  const st = await tx.execute<{ status: string } & Record<string, unknown>>(
    sql`select status::text as status from project where id = ${projectId} for update`,
  );
  const status = st.rows[0]!.status;
  if (status !== "active") {
    throw new RuleError(422, "VALIDATION", "O projeto não está ativo.", [
      `Projeto ativo (situação atual: ${PROJECT_STATUS_LABEL[status] ?? status})`,
    ]);
  }
  return a;
}

async function openSprintMissing(tx: Tx, scopeId: string): Promise<string[]> {
  const r = await tx.execute<{ number: number; state: string } & Record<string, unknown>>(
    sql`select number, state::text as state from sprint
        where agile_scope_id = ${scopeId} and archived_at is null and state in ('planning', 'active', 'review', 'retro')
        order by number`,
  );
  return r.rows.map((s) => `Encerrar ou cancelar a sprint ${s.number} (${OPEN_SPRINT_LABEL[s.state] ?? s.state})`);
}

async function activeGoal(tx: Tx, scopeId: string) {
  const r = await tx.execute<{ id: string; text: string } & Record<string, unknown>>(
    sql`select id, text from product_goal where agile_scope_id = ${scopeId} and status = 'active' and archived_at is null for update`,
  );
  return r.rows[0] ?? null;
}

async function finish(
  tx: Tx,
  a: ScrumAccess,
  status: "closed" | "cancelled",
  goal: { id: string; outcome: "achieved" | "abandoned" } | null,
  reason: string | null,
): Promise<ProjectSummary> {
  if (goal) {
    await tx.execute(sql`update product_goal set status = ${goal.outcome}, closed_at = now() where id = ${goal.id}`);
  }
  await setAuditTag(tx, "state_change", reason);
  await tx.execute(sql`update project set status = ${status} where id = ${a.projectId}`);
  await setAuditTag(tx, null, null);
  const people = await tx.execute<{ person_id: string } & Record<string, unknown>>(
    sql`select distinct person_id from project_member where project_id = ${a.projectId} and archived_at is null`,
  );
  for (const p of people.rows) await evaluateOverload(tx, p.person_id);
  await tx.execute(
    sql`update alert set resolved_at = now() where project_id = ${a.projectId} and resolved_at is null and archived_at is null`,
  );
  return insertedSummary(tx, a.projectId);
}

export function closeScrumProject(db: Db, auth: AuthCtx, projectId: string, input: { goalOutcome?: "achieved" | "abandoned" | undefined }) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await closingAccess(tx, auth, projectId, "encerra");
    const missing = await openSprintMissing(tx, a.scopeId);
    const lessons = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int as n from lesson_learned where project_id = ${projectId} and archived_at is null`,
    );
    if (!lessons.rows[0]!.n) missing.push("Ao menos 1 lição aprendida");
    const goal = await activeGoal(tx, a.scopeId);
    if (goal && !a.roles.has("po")) missing.push(`O Product Owner encerrar o Product Goal "${goal.text}"`);
    else if (goal && !input.goalOutcome) missing.push(`Informar se o Product Goal "${goal.text}" foi alcançado ou abandonado`);
    if (missing.length) throw new RuleError(422, "VALIDATION", "O projeto ainda não pode ser encerrado.", missing);
    return finish(tx, a, "closed", goal ? { id: goal.id, outcome: input.goalOutcome! } : null, null);
  });
}

export function cancelScrumProject(db: Db, auth: AuthCtx, projectId: string, input: { reason: string }) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await closingAccess(tx, auth, projectId, "cancela");
    const reason = input.reason.trim();
    const missing: string[] = [];
    if (reason.length < PROJECT_CANCEL_REASON_MIN) missing.push(`Motivo com ao menos ${PROJECT_CANCEL_REASON_MIN} caracteres`);
    missing.push(...(await openSprintMissing(tx, a.scopeId)));
    if (missing.length) throw new RuleError(422, "VALIDATION", "O projeto ainda não pode ser cancelado.", missing);
    const goal = await activeGoal(tx, a.scopeId);
    return finish(tx, a, "cancelled", goal ? { id: goal.id, outcome: "abandoned" } : null, reason);
  });
}
