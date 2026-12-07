// RACI (§7.2): linhas = entregas da EAP, colunas = pessoas cadastradas.
//   TRD-03 exatamente um "A" por entrega (o segundo é recusado; a falta bloqueia o G2).
//   FER-06 só pessoas cadastradas, nunca nomes em texto (person_id).
//
// Escolhas de implementação (para revisão): Gerente e PMO editam, em qualquer
// fase (a spec não põe o RACI na baseline).
import { sql } from "drizzle-orm";
import type { RaciCellInput, RaciLetter } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { assertPerson } from "./task-service.js";
import { assertNotClosed, tradEditable, tradReadable } from "./traditional-service.js";

export interface RaciDto {
  deliverables: { id: string; code: string; name: string; cells: { personId: string; letter: RaciLetter }[] }[];
  people: { id: string; name: string }[];
}

async function selectRaci(tx: Tx, projectId: string): Promise<RaciDto> {
  const d = await tx.execute<{ id: string; code: string; name: string } & Record<string, unknown>>(
    sql`select id, code, name from wbs_node
        where project_id = ${projectId} and kind = 'deliverable' and archived_at is null order by code`,
  );
  const c = await tx.execute<{ wbsNodeId: string; personId: string; letter: RaciLetter } & Record<string, unknown>>(
    sql`select wbs_node_id as "wbsNodeId", person_id as "personId", letter::text as letter
        from raci_assignment where project_id = ${projectId} and archived_at is null`,
  );
  // Colunas: membros do projeto mais quem já aparece no RACI.
  const p = await tx.execute<{ id: string; name: string } & Record<string, unknown>>(
    sql`select distinct pe.id, pe.name from person pe
        where pe.id in (select person_id from project_member where project_id = ${projectId} and archived_at is null
                        union select person_id from raci_assignment where project_id = ${projectId} and archived_at is null)
        order by pe.name`,
  );
  return {
    deliverables: d.rows.map((x) => ({
      ...x,
      cells: c.rows.filter((y) => y.wbsNodeId === x.id).map(({ personId, letter }) => ({ personId, letter })),
    })),
    people: p.rows,
  };
}

export function getRaci(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    return selectRaci(tx, projectId);
  });
}

export function setRaciCell(db: Db, auth: AuthCtx, projectId: string, input: RaciCellInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    assertNotClosed(await tradEditable(tx, auth, projectId, "edita o RACI", true));
    const n = await tx.execute<{ code: string; name: string } & Record<string, unknown>>(
      sql`select code, name from wbs_node
          where id = ${input.wbsNodeId} and project_id = ${projectId} and kind = 'deliverable' and archived_at is null`,
    );
    const node = n.rows[0];
    if (!node) throw new RuleError(422, "VALIDATION", "As linhas do RACI são as entregas da EAP.", ["Entrega da EAP do projeto"]);
    await assertPerson(tx, input.personId);
    if (input.letter === "a") {
      const other = await tx.execute<{ name: string } & Record<string, unknown>>(
        sql`select pe.name from raci_assignment r join person pe on pe.id = r.person_id
            where r.wbs_node_id = ${input.wbsNodeId} and r.letter = 'a' and r.archived_at is null
              and r.person_id <> ${input.personId}`,
      );
      if (other.rows[0]) {
        throw new RuleError(422, "TRD-03", `A entrega ${node.code} ${node.name} já tem um "A" (${other.rows[0].name}).`, [
          `Exatamente um "A" por entrega: troque o "A" de ${other.rows[0].name} antes`,
        ]);
      }
    }
    await tx.execute(
      sql`update raci_assignment set archived_at = now()
          where wbs_node_id = ${input.wbsNodeId} and person_id = ${input.personId} and archived_at is null`,
    );
    if (input.letter) {
      await tx.execute(
        sql`insert into raci_assignment (project_id, wbs_node_id, person_id, letter)
            values (${projectId}, ${input.wbsNodeId}, ${input.personId}, ${input.letter})`,
      );
    }
    return selectRaci(tx, projectId);
  });
}
