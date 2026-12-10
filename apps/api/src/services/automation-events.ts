// Fatia 10 — eventos para o motor de automações (camada 3). O evento é gravado
// na mesma transação da escrita (só existe se ela confirmar) e só quando há
// automação ativa esperando por ele. A cadeia em curso (AUT-04) vem do
// contexto da transação: quando a escrita é de uma automação, o evento herda
// chain_id e a lista de automações já executadas.
import { sql } from "drizzle-orm";
import type { AutomationTrigger } from "@sprezza/shared";
import type { Tx } from "../db/client.js";

export interface AutomationEventInput {
  projectId: string;
  kind: AutomationTrigger;
  entityType: string;
  entityId: string;
  /** Nome da tarefa/item/issue/risco, para o filtro "nome contém". */
  name?: string | null;
}

export async function emitAutomationEvent(tx: Tx, e: AutomationEventInput): Promise<void> {
  await tx.execute(
    sql`insert into automation_event (project_id, kind, entity_type, entity_id, name, chain_id, chain)
        select ${e.projectId}, ${e.kind}, ${e.entityType}, ${e.entityId}, ${e.name ?? null},
               nullif(current_setting('app.automation_chain_id', true), '')::uuid,
               coalesce(string_to_array(nullif(current_setting('app.automation_chain', true), ''), ',')::uuid[], '{}'::uuid[])
        where exists (select 1 from automation a
                      where a.project_id = ${e.projectId} and a.layer = 3 and a.active and a.archived_at is null
                        and a.trigger->>'kind' = ${e.kind})`,
  );
}
