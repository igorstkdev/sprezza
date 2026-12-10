// Fatia 10 (§9.2): "CR aguardando minha aprovação" e "gate aguardando aprovação
// do patrocinador". Avaliado depois de toda escrita no projeto e na varredura;
// a chave inclui o dia, então o lembrete se repete uma vez por dia enquanto a
// aprovação estiver pendente. AUT-05: estes avisos não podem ser silenciados.
//
// Escolha 4 aprovada pelo Igor (10/12/2026): o gate não tem estado "aguardando";
// conta como aguardando o patrocinador o que só ele aprova e já está pronto:
//   G1 — TAP completo e não aprovado (Iniciação);
//   G2 — Planejamento sem baseline e sem pendências de TRD-02/03;
//   G4 — termo de encerramento completo e não aprovado (Encerramento).
import { sql } from "drizzle-orm";
import type { Tx } from "../db/client.js";
import { governanceGaps, packageGaps } from "./baseline-service.js";
import { hasBaseline } from "./schedule-service.js";
import { termMissing } from "./closing-service.js";
import { notify, projectManagers } from "./notification-service.js";
import { charterMissing } from "./traditional-service.js";

interface ProjectRow {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  phase: string | null;
  sponsor: string | null;
  manager: string | null;
}

export async function evaluateApprovals(tx: Tx, projectId: string, today: string): Promise<void> {
  const r = await tx.execute<ProjectRow & Record<string, unknown>>(
    sql`select id, code, name, type::text as type, status::text as status, phase::text as phase,
               sponsor_person_id as sponsor, manager_person_id as manager
        from project where id = ${projectId} and archived_at is null`,
  );
  const p = r.rows[0];
  if (!p || p.status !== "active" || (p.type !== "traditional" && p.type !== "hybrid")) return;
  await crApprovals(tx, p, today);
  const gate = await pendingGate(tx, p);
  if (gate && p.sponsor) {
    await notify(tx, {
      kind: "gate_approval",
      title: `${p.code} ${p.name}: ${gate.what} aguarda a sua aprovação (gate ${gate.gate})`,
      projectId: p.id,
      entityType: "project",
      entityId: p.id,
      payload: { gate: gate.gate },
      dedupeKey: `gate_approval:${p.id}:${gate.gate}:${today}`,
      personIds: [p.sponsor],
    });
  }
}

async function crApprovals(tx: Tx, p: ProjectRow, today: string) {
  const crs = await tx.execute<{ id: string; code: string; title: string; needsSponsor: boolean } & Record<string, unknown>>(
    sql`select c.id, c.code, c.title,
               (pol.cr_sponsor_threshold is null or abs(coalesce(c.impact_cost, 0)) > pol.cr_sponsor_threshold) as "needsSponsor"
        from change_request c left join org_policy pol on pol.org_id = app_org_id()
        where c.project_id = ${p.id} and c.status = 'submitted' and c.archived_at is null`,
  );
  if (!crs.rows.length) return;
  const managers = await projectManagers(tx, p.id);
  for (const c of crs.rows) {
    // TRD-06: o patrocinador sempre decide; o Gerente só abaixo do limite.
    await notify(tx, {
      kind: "cr_approval",
      title: `${c.code} ${c.title} aguarda a sua aprovação (${p.code})`,
      projectId: p.id,
      entityType: "change_request",
      entityId: c.id,
      dedupeKey: `cr_approval:${c.id}:${today}`,
      personIds: [p.sponsor, ...(c.needsSponsor ? [] : managers)],
    });
  }
}

async function pendingGate(tx: Tx, p: ProjectRow): Promise<{ gate: "G1" | "G2" | "G4"; what: string } | null> {
  if (p.phase === "initiation") {
    const c = await tx.execute<Record<string, unknown>>(
      sql`select objective, justification, macro_scope as "macroScope", out_of_scope as "outOfScope", assumptions, constraints,
                 key_milestones as "keyMilestones", estimated_budget::text as "estimatedBudget", key_stakeholders as "keyStakeholders",
                 success_criteria as "successCriteria", approved_at as "approvedAt"
          from charter where project_id = ${p.id} and archived_at is null`,
    );
    const row = c.rows[0];
    if (!row || row.approvedAt) return null;
    const missing = charterMissing({ ...row, sponsorPersonId: p.sponsor, managerPersonId: p.manager } as unknown as Parameters<typeof charterMissing>[0]);
    return missing.length ? null : { gate: "G1", what: "o TAP" };
  }
  if (p.phase === "planning") {
    if (await hasBaseline(tx, p.id)) return null;
    if ((await packageGaps(tx, p.id)).length || (await governanceGaps(tx, p.id)).length) return null;
    return { gate: "G2", what: "a baseline" };
  }
  if (p.phase === "closing") {
    const t = await tx.execute<{ summary: string | null; resultsVsObjectives: string | null; approvedAt: string | null } & Record<string, unknown>>(
      sql`select summary, results_vs_objectives as "resultsVsObjectives", approved_at as "approvedAt"
          from closure_term where project_id = ${p.id} and archived_at is null`,
    );
    const row = t.rows[0];
    if (!row || row.approvedAt) return null;
    return termMissing({ ...row, approvedByName: null }).length ? null : { gate: "G4", what: "o termo de encerramento" };
  }
  return null;
}
