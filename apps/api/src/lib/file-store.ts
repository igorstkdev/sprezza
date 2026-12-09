// Anexos em disco no servidor do cliente (docs/spec/13: até 50 MB por arquivo,
// metadados em document_version). O arquivo é gravado por conteúdo:
// <pasta>/<org>/<sha256>. Uma versão nunca aponta para um arquivo que muda (FER-05).
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyRequest } from "fastify";
import { DOCUMENT_MAX_BYTES } from "@sprezza/shared";
import { RuleError } from "./errors.js";

export interface ReceivedFile {
  tmpPath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

export interface ReceivedUpload {
  fields: Record<string, string>;
  file: ReceivedFile | null;
}

export const SIZE_MISSING = "Arquivo de até 50 MB";

export class FileStore {
  readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }

  /**
   * Lê o multipart da requisição: campos de texto e um arquivo (campo "file"),
   * gravado num temporário enquanto calcula o sha256. Acima de 50 MB, apaga o
   * temporário e recusa.
   */
  async receive(req: FastifyRequest): Promise<ReceivedUpload> {
    if (!req.isMultipart()) {
      throw new RuleError(422, "VALIDATION", "Envie o arquivo como formulário (multipart).", ["Arquivo"]);
    }
    const fields: Record<string, string> = {};
    let file: ReceivedFile | null = null;
    let tooLarge = false;
    const tmpDir = join(this.root, "tmp");
    await mkdir(tmpDir, { recursive: true });
    try {
      for await (const part of req.parts({ limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1 } })) {
        if (part.type === "field") {
          fields[part.fieldname] = String(part.value ?? "");
          continue;
        }
        const tmpPath = join(tmpDir, randomUUID());
        const hash = createHash("sha256");
        let size = 0;
        try {
          await pipeline(
            part.file,
            new Transform({
              transform(chunk: Buffer, _enc, cb) {
                size += chunk.length;
                hash.update(chunk);
                cb(null, chunk);
              },
            }),
            createWriteStream(tmpPath),
          );
        } catch (e) {
          await rm(tmpPath, { force: true });
          throw e;
        }
        if (part.file.truncated) {
          tooLarge = true;
          await rm(tmpPath, { force: true });
          continue;
        }
        file = { tmpPath, fileName: part.filename || "arquivo", mimeType: part.mimetype || "application/octet-stream", sizeBytes: size, sha256: hash.digest("hex") };
      }
    } catch (e) {
      if (file) await rm(file.tmpPath, { force: true });
      throw e;
    }
    if (tooLarge) {
      if (file) await rm(file.tmpPath, { force: true });
      throw new RuleError(422, "VALIDATION", "O arquivo passa de 50 MB.", [SIZE_MISSING]);
    }
    return { fields, file };
  }

  /** Move o temporário para o lugar definitivo; devolve o caminho relativo gravado no banco. */
  async commit(orgId: string, f: ReceivedFile): Promise<string> {
    const rel = `${orgId}/${f.sha256}`;
    const target = this.abs(rel);
    await mkdir(dirname(target), { recursive: true });
    const exists = await stat(target).then(() => true, () => false);
    if (exists) await rm(f.tmpPath, { force: true });
    else await rename(f.tmpPath, target);
    return rel;
  }

  async discard(f: ReceivedFile | null): Promise<void> {
    if (f) await rm(f.tmpPath, { force: true });
  }

  open(rel: string) {
    return createReadStream(this.abs(rel));
  }

  private abs(rel: string): string {
    const p = resolve(this.root, rel);
    if (!p.startsWith(this.root + sep)) throw new Error("Caminho de arquivo fora da pasta de anexos");
    return p;
  }
}
