// Documentos (§7.1): arquivo, versão, pasta, vínculo (entrega, gate, decisão,
// risco; despesa como anexo) e autor.
//   FER-05 Documento nunca é sobrescrito: nova versão mantém as anteriores.
//
// Decisões do Igor (08/12/2026): sobem e versionam os mesmos papéis dos registros
// de governança (PMO, Gerente/Responsável, membros; Leitor nunca; projeto encerrado
// só leitura); quem vê o projeto baixa qualquer versão; qualquer tipo de arquivo até
// 50 MB; o documento é arquivado, as versões nunca são apagadas.
import { sql } from "drizzle-orm";
import type { DocumentCreate, DocumentLinkType, DocumentUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import type { FileStore, ReceivedFile, ReceivedUpload } from "../lib/file-store.js";
import { governanceEditor, governanceReadable } from "./governance-service.js";

export interface DocumentVersionDto {
  id: string;
  version: number;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  uploadedAt: string;
  uploadedByName: string | null;
}

export interface DocumentDto {
  id: string;
  title: string;
  folder: string;
  currentVersion: number;
  linkedType: DocumentLinkType | null;
  linkedId: string | null;
  /** Rótulo do alvo do vínculo (código da entrega, do risco, da decisão, do gate…). */
  linkedLabel: string | null;
  versions: DocumentVersionDto[];
}

export const FILE_MISSING = "Arquivo";

export async function selectDocuments(tx: Tx, projectId: string, id?: string): Promise<DocumentDto[]> {
  const r = await tx.execute<DocumentDto & Record<string, unknown>>(
    sql`select d.id, d.title, d.folder, d.current_version as "currentVersion", d.linked_type::text as "linkedType",
          d.linked_id as "linkedId",
          case d.linked_type::text
            when 'deliverable' then (select w.code || ' ' || w.name from wbs_node w where w.id = d.linked_id)
            when 'gate' then (select upper(g.gate::text) from gate g where g.id = d.linked_id)
            when 'decision' then (select x.code || ' ' || x.title from decision x where x.id = d.linked_id)
            when 'risk' then (select x.code || ' ' || x.title from risk x where x.id = d.linked_id)
            when 'expense' then (select 'Despesa ' || to_char(x.spent_on, 'DD/MM/YYYY') || ' — ' || x.description from expense x where x.id = d.linked_id)
          end as "linkedLabel",
          coalesce((
            select json_agg(json_build_object(
                     'id', v.id, 'version', v.version, 'fileName', v.file_name, 'sizeBytes', v.size_bytes,
                     'mimeType', v.mime_type, 'sha256', v.sha256, 'uploadedAt', v.uploaded_at,
                     'uploadedByName', pe.name) order by v.version desc)
            from document_version v
            left join app_user u on u.id = v.uploaded_by
            left join person pe on pe.id = u.person_id
            where v.document_id = d.id), '[]'::json) as versions
        from document d
        where d.project_id = ${projectId} and d.archived_at is null ${id ? sql`and d.id = ${id}` : sql``}
        order by d.folder, d.title`,
  );
  return r.rows;
}

/** O alvo do vínculo existe no mesmo projeto. */
export async function assertLinkTarget(
  tx: Tx, projectId: string, type: DocumentLinkType | null | undefined, id: string | null | undefined,
): Promise<void> {
  if (!type && !id) return;
  if (!type || !id) {
    throw new RuleError(422, "VALIDATION", "Vínculo incompleto.", ["Tipo e alvo do vínculo, ou nenhum dos dois"]);
  }
  const q = {
    deliverable: sql`select 1 from wbs_node where id = ${id} and project_id = ${projectId} and kind = 'deliverable' and archived_at is null`,
    gate: sql`select 1 from gate where id = ${id} and project_id = ${projectId}`,
    decision: sql`select 1 from decision where id = ${id} and project_id = ${projectId} and archived_at is null`,
    risk: sql`select 1 from risk where id = ${id} and project_id = ${projectId} and archived_at is null`,
    expense: sql`select 1 from expense where id = ${id} and project_id = ${projectId} and archived_at is null`,
  }[type];
  if (!(await tx.execute(q)).rows.length) {
    throw new RuleError(422, "VALIDATION", "O vínculo aponta para um registro que não é deste projeto.", [
      "Entrega, gate, decisão, risco ou despesa do projeto",
    ]);
  }
}

function requireFile(up: ReceivedUpload): ReceivedFile {
  if (!up.file) throw new RuleError(422, "VALIDATION", "Envie o arquivo.", [FILE_MISSING]);
  return up.file;
}

async function insertVersion(tx: Tx, files: FileStore, auth: AuthCtx, documentId: string, version: number, f: ReceivedFile) {
  const rel = await files.commit(auth.orgId, f);
  await tx.execute(
    sql`insert into document_version (document_id, version, file_path, file_name, size_bytes, mime_type, sha256, uploaded_by)
        values (${documentId}, ${version}, ${rel}, ${f.fileName}, ${f.sizeBytes}, ${f.mimeType}, ${f.sha256}, ${auth.userId})`,
  );
}

/** Cria o documento com a versão 1 (usado também pelo anexo de despesa). */
export async function insertDocument(
  tx: Tx, files: FileStore, auth: AuthCtx, projectId: string, meta: DocumentCreate, f: ReceivedFile,
): Promise<string> {
  await assertLinkTarget(tx, projectId, meta.linkedType, meta.linkedId);
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`insert into document (project_id, folder, title, current_version, linked_type, linked_id)
        values (${projectId}, ${meta.folder ?? ""}, ${meta.title}, 1, ${meta.linkedType ?? null}, ${meta.linkedId ?? null})
        returning id`,
  );
  const id = r.rows[0]!.id;
  await insertVersion(tx, files, auth, id, 1, f);
  return id;
}

/** FER-05: a nova versão é current + 1; as anteriores ficam como estão. */
export async function appendVersion(tx: Tx, files: FileStore, auth: AuthCtx, projectId: string, documentId: string, f: ReceivedFile) {
  const d = await tx.execute<{ current_version: number } & Record<string, unknown>>(
    sql`select current_version from document where id = ${documentId} and project_id = ${projectId} and archived_at is null for update`,
  );
  const cur = d.rows[0];
  if (!cur) throw notFound("Documento");
  const next = cur.current_version + 1;
  await insertVersion(tx, files, auth, documentId, next, f);
  await tx.execute(sql`update document set current_version = ${next} where id = ${documentId}`);
}

/** Roda a escrita; se recusar, o temporário do upload é apagado. */
export async function withUpload<T>(files: FileStore, up: ReceivedUpload, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    await files.discard(up.file);
    throw e;
  }
}

export function listDocuments(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    return selectDocuments(tx, projectId);
  });
}

export function createDocument(db: Db, files: FileStore, auth: AuthCtx, projectId: string, meta: DocumentCreate, up: ReceivedUpload) {
  return withUpload(files, up, () =>
    withTx(db, dbCtx(auth), async (tx) => {
      await governanceEditor(tx, auth, projectId, "documentos");
      const id = await insertDocument(tx, files, auth, projectId, meta, requireFile(up));
      return (await selectDocuments(tx, projectId, id))[0]!;
    }),
  );
}

export function addVersion(db: Db, files: FileStore, auth: AuthCtx, projectId: string, documentId: string, up: ReceivedUpload) {
  return withUpload(files, up, () =>
    withTx(db, dbCtx(auth), async (tx) => {
      await governanceEditor(tx, auth, projectId, "documentos");
      await appendVersion(tx, files, auth, projectId, documentId, requireFile(up));
      return (await selectDocuments(tx, projectId, documentId))[0]!;
    }),
  );
}

/** FER-05: não existe substituir uma versão. A recusa explica o caminho. */
export function refuseOverwrite(): never {
  throw new RuleError(422, "FER-05", "Documento nunca é sobrescrito: uma versão gravada não muda.", [
    "Subir uma nova versão (as anteriores ficam para download)",
  ]);
}

export function updateDocument(db: Db, auth: AuthCtx, projectId: string, documentId: string, input: DocumentUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "documentos");
    const cur = (await selectDocuments(tx, projectId, documentId))[0];
    if (!cur) throw notFound("Documento");
    const linkTouched = input.linkedType !== undefined || input.linkedId !== undefined;
    const linkedType = input.linkedType !== undefined ? input.linkedType : cur.linkedType;
    const linkedId = input.linkedId !== undefined ? input.linkedId : cur.linkedId;
    if (linkTouched) {
      if (input.linkedType === undefined || input.linkedId === undefined) {
        throw new RuleError(422, "VALIDATION", "Vínculo incompleto.", ["Tipo e alvo do vínculo juntos"]);
      }
      await assertLinkTarget(tx, projectId, linkedType, linkedId);
    }
    await tx.execute(
      sql`update document set title = ${input.title ?? cur.title}, folder = ${input.folder ?? cur.folder},
            linked_type = ${linkedType}, linked_id = ${linkedId}
          where id = ${documentId}`,
    );
    return (await selectDocuments(tx, projectId, documentId))[0]!;
  });
}

/** NUC-08: o documento é arquivado; as versões ficam no banco e no disco. */
export function archiveDocument(db: Db, auth: AuthCtx, projectId: string, documentId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "documentos");
    const r = await tx.execute(
      sql`update document set archived_at = now() where id = ${documentId} and project_id = ${projectId} and archived_at is null returning id`,
    );
    if (!r.rows.length) throw notFound("Documento");
    return { id: documentId, archived: true };
  });
}

/**
 * Download de qualquer versão por quem vê o projeto (USR-05), inclusive encerrado e
 * de documento arquivado (evidência de gate e comprovante continuam acessíveis).
 */
export async function versionFile(db: Db, auth: AuthCtx, projectId: string, documentId: string, version: number) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    const r = await tx.execute<{ filePath: string; fileName: string; mimeType: string; sizeBytes: number } & Record<string, unknown>>(
      sql`select v.file_path as "filePath", v.file_name as "fileName", v.mime_type as "mimeType", v.size_bytes as "sizeBytes"
          from document_version v join document d on d.id = v.document_id
          where d.id = ${documentId} and d.project_id = ${projectId} and v.version = ${version}`,
    );
    const v = r.rows[0];
    if (!v) throw notFound("Versão do documento");
    return v;
  });
}
