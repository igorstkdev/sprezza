// Gates do Tradicional e do Híbrido (§4.1): G1 a G4, únicos por projeto, só avançam.
// A aprovação é gravada quando a fase avança (advancePhase); a evidência são
// documentos do projeto (§7.1).
//
// Decisão do Igor (08/12/2026): evidência é opcional e nunca bloqueia o gate; pode
// ser acrescentada também depois do gate aprovado, nunca removida (trigger
// gate_forward_only). Anexam o Gerente e o PMO, como quem avança a fase, inclusive
// com o projeto encerrado (o G4 é aprovado no mesmo passo que encerra o projeto).
import { sql } from "drizzle-orm";
import { GATE_CODES, type GateCode, type GateStatus } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { governanceReadable } from "./governance-service.js";
import { tradEditable } from "./traditional-service.js";

export interface GateDto {
  id: string;
  gate: GateCode;
  status: GateStatus;
  approvedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  evidence: { id: string; title: string; currentVersion: number; archived: boolean }[];
}

/** Os quatro gates pendentes de um Tradicional/Híbrido novo (ou promovido). */
export async function ensureGates(tx: Tx, projectId: string): Promise<void> {
  for (const g of GATE_CODES) {
    await tx.execute(sql`insert into gate (project_id, gate) values (${projectId}, ${g}) on conflict (project_id, gate) do nothing`);
  }
}

/** Gate cumprido: aprovado por quem avançou a fase. Chamado com o projeto travado. */
export async function approveGate(tx: Tx, auth: AuthCtx, projectId: string, gate: GateCode): Promise<void> {
  await ensureGates(tx, projectId);
  await tx.execute(
    sql`update gate set status = 'approved', approved_by = ${auth.userId}, approved_at = now()
        where project_id = ${projectId} and gate = ${gate} and status = 'pending'`,
  );
}

async function selectGates(tx: Tx, projectId: string, gate?: GateCode): Promise<GateDto[]> {
  const r = await tx.execute<GateDto & Record<string, unknown>>(
    sql`select g.id, g.gate::text as gate, g.status::text as status, to_json(g.approved_at) #>> '{}' as "approvedAt",
          g.approved_by as "approvedBy", pe.name as "approvedByName",
          coalesce((select json_agg(json_build_object('id', d.id, 'title', d.title, 'currentVersion', d.current_version,
                                                      'archived', d.archived_at is not null) order by d.title)
                    from document d where d.id = any(g.evidence_document_ids)), '[]'::json) as evidence
        from gate g
        left join app_user u on u.id = g.approved_by
        left join person pe on pe.id = u.person_id
        where g.project_id = ${projectId} ${gate ? sql`and g.gate = ${gate}` : sql``}
        order by g.gate`,
  );
  return r.rows;
}

/** Quem vê o projeto consulta; Simples e Scrum não têm gates (lista vazia). */
export function listGates(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    return selectGates(tx, projectId);
  });
}

export function addGateEvidence(db: Db, auth: AuthCtx, projectId: string, gate: GateCode, documentIds: string[]) {
  return withTx(db, dbCtx(auth), async (tx) => {
    // Decisão do Igor (08/12/2026): vale também com o projeto encerrado (evidência do G4).
    await tradEditable(tx, auth, projectId, "anexa evidência aos gates", true);
    const ids = [...new Set(documentIds)];
    const ok = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`select id from document where project_id = ${projectId} and archived_at is null
            and id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`,
    );
    if (ok.rows.length !== ids.length) {
      throw new RuleError(422, "VALIDATION", "Evidência é documento deste projeto.", ["Documentos do projeto"]);
    }
    await ensureGates(tx, projectId);
    await tx.execute(
      sql`update gate set evidence_document_ids = array(
              select distinct unnest(evidence_document_ids || ${sql`array[${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}]`}))
          where project_id = ${projectId} and gate = ${gate}`,
    );
    return (await selectGates(tx, projectId, gate))[0]!;
  });
}
