import pg from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import * as schema from "./schema.js";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function createDb(url: string): { pool: pg.Pool; db: Db } {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // Conexão ociosa derrubada pelo banco (restauração de backup, INS-05, ou
  // reinício do PostgreSQL): o pool descarta e abre outra; sem isto o processo cai.
  pool.on("error", () => undefined);
  return { pool, db: drizzle(pool, { schema }) };
}

/** Contexto gravado na transação e lido pela RLS e pela auditoria. */
export interface DbContext {
  orgId: string;
  userId?: string | null;
  ip?: string | null;
  /** Fatia 10: escrita feita por automação (AUT-03) e a cadeia em curso (AUT-04). */
  automation?: AutomationCtx | null;
}

export interface AutomationCtx {
  id: string;
  chainId: string;
  /** Automações já executadas nesta cadeia, na ordem, incluindo a atual. */
  chain: string[];
}

/**
 * Toda leitura/escrita de negócio passa por aqui: abre transação e define
 * app.org_id / app.user_id / app.ip (SET LOCAL), base da RLS (NUC-03) e da
 * auditoria (NUC-04).
 */
export async function withTx<T>(db: Db, ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.org_id', ${ctx.orgId}, true),
                 set_config('app.user_id', ${ctx.userId ?? ""}, true),
                 set_config('app.ip', ${ctx.ip ?? ""}, true),
                 set_config('app.automation_id', ${ctx.automation?.id ?? ""}, true),
                 set_config('app.automation_chain_id', ${ctx.automation?.chainId ?? ""}, true),
                 set_config('app.automation_chain', ${ctx.automation?.chain.join(",") ?? ""}, true)`,
    );
    return fn(tx);
  });
}

/** Marca as escritas seguintes da transação com ação e motivo de auditoria. */
export async function setAuditTag(tx: Tx, action: string | null, reason: string | null) {
  await tx.execute(
    sql`select set_config('app.audit_action', ${action ?? ""}, true),
               set_config('app.audit_reason', ${reason ?? ""}, true)`,
  );
}
