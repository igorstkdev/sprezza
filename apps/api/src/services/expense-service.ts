// Despesas do projeto (§4.5: AC = custo das horas + despesas lançadas).
// Decisão do Igor (05/12/2026): Gerente e PMO lançam, só na Execução. Fatia 8b:
// o comprovante é um documento do projeto (pasta "Despesas"); trocar o comprovante
// sobe uma nova versão do mesmo documento (FER-05).
import { sql } from "drizzle-orm";
import type { ExpenseInput } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import type { FileStore, ReceivedUpload } from "../lib/file-store.js";
import { FILE_MISSING, appendVersion, insertDocument, withUpload } from "./document-service.js";
import { orgToday } from "./simple-rules-service.js";
import { tradEditable, tradReadable } from "./traditional-service.js";

export interface ExpenseDto {
  id: string;
  spentOn: string;
  amount: string;
  category: "capex" | "opex";
  description: string;
  wbsNodeId: string | null;
  wbsCode: string | null;
  documentId: string | null;
  documentVersion: number | null;
}

async function selectExpenses(tx: Tx, projectId: string, id?: string): Promise<ExpenseDto[]> {
  const r = await tx.execute<ExpenseDto & Record<string, unknown>>(
    sql`select e.id, e.spent_on::text as "spentOn", e.amount::text as amount, e.category::text as category, e.description,
          e.wbs_node_id as "wbsNodeId", w.code as "wbsCode",
          e.document_id as "documentId", d.current_version as "documentVersion"
        from expense e left join wbs_node w on w.id = e.wbs_node_id
        left join document d on d.id = e.document_id
        where e.project_id = ${projectId} and e.archived_at is null ${id ? sql`and e.id = ${id}` : sql``}
        order by e.spent_on desc, e.created_at desc`,
  );
  return r.rows;
}

export function listExpenses(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await tradReadable(tx, auth, projectId);
    return selectExpenses(tx, projectId);
  });
}

async function expenseWriter(tx: Tx, auth: AuthCtx, projectId: string) {
  const a = await tradEditable(tx, auth, projectId, "lança despesas", true);
  if (a.status !== "active" || a.phase !== "execution") {
    throw new RuleError(422, "VALIDATION", "Despesas são lançadas na Execução.", ["Projeto ativo na Execução e controle"]);
  }
  return a;
}

export function createExpense(db: Db, auth: AuthCtx, projectId: string, input: ExpenseInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await expenseWriter(tx, auth, projectId);
    if (input.spentOn > (await orgToday(tx))) {
      throw new RuleError(422, "VALIDATION", "Despesa lançada é despesa feita.", ["Data até hoje"]);
    }
    if (input.wbsNodeId) {
      const w = await tx.execute(sql`select 1 from wbs_node where id = ${input.wbsNodeId} and project_id = ${projectId} and archived_at is null`);
      if (!w.rows.length) throw new RuleError(422, "VALIDATION", "Item da EAP inválido.", ["Item da EAP do projeto"]);
    }
    if (input.documentId) {
      const d = await tx.execute(sql`select 1 from document where id = ${input.documentId} and project_id = ${projectId} and archived_at is null`);
      if (!d.rows.length) throw new RuleError(422, "VALIDATION", "Comprovante inválido.", ["Documento do projeto"]);
    }
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into expense (project_id, wbs_node_id, spent_on, amount, category, description, document_id)
          values (${projectId}, ${input.wbsNodeId ?? null}, ${input.spentOn}, ${input.amount}, ${input.category}, ${input.description},
                  ${input.documentId ?? null})
          returning id`,
    );
    return (await selectExpenses(tx, projectId, r.rows[0]!.id))[0]!;
  });
}

/** NUC-08: exclusão lógica. */
export function archiveExpense(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await expenseWriter(tx, auth, projectId);
    const r = await tx.execute(
      sql`update expense set archived_at = now() where id = ${id} and project_id = ${projectId} and archived_at is null returning id`,
    );
    if (!r.rows.length) throw notFound("Despesa");
    return { id, archived: true };
  });
}

/**
 * Anexo (comprovante) da despesa: o primeiro cria o documento na pasta "Despesas",
 * vinculado à despesa; os seguintes são novas versões dele (FER-05).
 */
export function attachToExpense(db: Db, files: FileStore, auth: AuthCtx, projectId: string, id: string, up: ReceivedUpload) {
  return withUpload(files, up, () =>
    withTx(db, dbCtx(auth), async (tx) => {
      await expenseWriter(tx, auth, projectId);
      if (!up.file) throw new RuleError(422, "VALIDATION", "Envie o arquivo.", [FILE_MISSING]);
      const cur = (await selectExpenses(tx, projectId, id))[0];
      if (!cur) throw notFound("Despesa");
      if (cur.documentId) {
        await appendVersion(tx, files, auth, projectId, cur.documentId, up.file);
      } else {
        const docId = await insertDocument(tx, files, auth, projectId, {
          title: `Comprovante — ${cur.description}`, folder: "Despesas", linkedType: "expense", linkedId: id,
        }, up.file);
        await tx.execute(sql`update expense set document_id = ${docId} where id = ${id}`);
      }
      return (await selectExpenses(tx, projectId, id))[0]!;
    }),
  );
}
