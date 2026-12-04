// Status configuráveis do Projeto Simples (§6.1). Padrão: Não iniciada, Em
// andamento, Concluída, Cancelada. Decisão do Igor (04/12/2026): o PMO cria
// status com nome livre, cada um numa das 4 categorias; as regras (vencida,
// saúde) usam só a categoria.
//
// Escolhas de implementação (para revisão): a categoria não muda depois de
// criado (mudaria as regras das tarefas que já o usam); status em uso ou
// padrão não é arquivado.
import { sql } from "drizzle-orm";
import { TASK_STATUS_LABELS, type TaskStatus } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";

export interface SimpleStatusDto {
  id: string;
  name: string;
  category: TaskStatus;
  position: number;
  isDefault: boolean;
}

const COLS = sql`id, name, category, position, is_default as "isDefault"`;

export async function listStatusesTx(tx: Tx): Promise<SimpleStatusDto[]> {
  const r = await tx.execute<SimpleStatusDto & Record<string, unknown>>(
    sql`select ${COLS} from simple_task_status where archived_at is null order by position, name`,
  );
  return r.rows;
}

export function listSimpleStatuses(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), listStatusesTx);
}

async function getOne(tx: Tx, id: string): Promise<SimpleStatusDto> {
  const r = await tx.execute<SimpleStatusDto & Record<string, unknown>>(
    sql`select ${COLS} from simple_task_status where id = ${id} and archived_at is null`,
  );
  if (!r.rows[0]) throw notFound("Status");
  return r.rows[0];
}

export function createSimpleStatus(db: Db, auth: AuthCtx, input: { name: string; category: TaskStatus }) {
  assertCan(auth, "manageSimpleStatuses");
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into simple_task_status (name, category, position)
          values (${input.name}, ${input.category},
                  (select coalesce(max(position), -1) + 1 from simple_task_status where archived_at is null))
          returning id`,
    );
    return getOne(tx, r.rows[0]!.id);
  });
}

export function updateSimpleStatus(
  db: Db,
  auth: AuthCtx,
  id: string,
  input: { name?: string | undefined; category?: TaskStatus | undefined; isDefault?: true | undefined; position?: number | undefined },
) {
  assertCan(auth, "manageSimpleStatuses");
  return withTx(db, dbCtx(auth), async (tx) => {
    const cur = await getOne(tx, id);
    if (input.category !== undefined && input.category !== cur.category) {
      throw new RuleError(422, "VALIDATION", "A categoria de um status não muda depois de criado.", [
        `Crie um status novo na categoria ${TASK_STATUS_LABELS[input.category]}`,
      ]);
    }
    if (input.isDefault) {
      await tx.execute(sql`update simple_task_status set is_default = false where is_default and id <> ${id}`);
    }
    await tx.execute(
      sql`update simple_task_status set
            name = coalesce(${input.name ?? null}, name),
            position = coalesce(${input.position ?? null}::int, position),
            is_default = is_default or ${input.isDefault ?? false}
          where id = ${id}`,
    );
    return getOne(tx, id);
  });
}

/** NUC-08: arquivar. Recusado se padrão ou em uso. */
export function archiveSimpleStatus(db: Db, auth: AuthCtx, id: string) {
  assertCan(auth, "manageSimpleStatuses");
  return withTx(db, dbCtx(auth), async (tx) => {
    const cur = await getOne(tx, id);
    if (cur.isDefault) {
      throw new RuleError(422, "VALIDATION", "O status padrão não pode ser arquivado.", ["Escolher outro status padrão antes"]);
    }
    const used = await tx.execute<{ n: number } & Record<string, unknown>>(
      sql`select count(*)::int as n from task where simple_status_id = ${id} and archived_at is null`,
    );
    if (used.rows[0]!.n > 0) {
      throw new RuleError(422, "VALIDATION", `O status "${cur.name}" está em uso em ${used.rows[0]!.n} tarefa(s).`, [
        "Nenhuma tarefa usando o status",
      ]);
    }
    await tx.execute(sql`update simple_task_status set archived_at = now() where id = ${id}`);
    return { id, archived: true };
  });
}
