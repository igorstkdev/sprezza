// Rotas da fatia 8b (Ferramentas de gestão II): documentos com versões (FER-05),
// gates com evidência, anexo de despesa e Project Model Canvas. Prefixo /api/projects.
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  canvasBlocksSchema,
  documentCreateSchema,
  documentUpdateSchema,
  gateCodeSchema,
  gateEvidenceSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as canvas from "../services/canvas-service.js";
import * as doc from "../services/document-service.js";
import { attachToExpense } from "../services/expense-service.js";
import * as gates from "../services/gate-service.js";

type Id = { Params: { id: string } };
type DocP = { Params: { id: string; documentId: string } };
type VerP = { Params: { id: string; documentId: string; version: string } };
type GateP = { Params: { id: string; gate: string } };
type ExpP = { Params: { id: string; expenseId: string } };

/** Campos vazios do formulário viram "não informado". */
function formFields(fields: Record<string, string>) {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v.trim() !== ""));
}

/** Nome do arquivo no cabeçalho de download (RFC 6266/5987). */
function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export const documentRoutes =
  ({ db, files }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // Documentos (§7.1, FER-05)
    app.get<Id>("/:id/documents", (req) => doc.listDocuments(db, authOf(req), req.params.id));
    app.post<Id>("/:id/documents", async (req, reply) => {
      const auth = authOf(req);
      const up = await files.receive(req);
      const meta = await doc.withUpload(files, up, async () => documentCreateSchema.parse(formFields(up.fields)));
      const r = await doc.createDocument(db, files, auth, req.params.id, meta, up);
      return reply.status(201).send(r);
    });
    app.post<DocP>("/:id/documents/:documentId/versions", async (req, reply) => {
      const auth = authOf(req);
      const up = await files.receive(req);
      const r = await doc.addVersion(db, files, auth, req.params.id, req.params.documentId, up);
      return reply.status(201).send(r);
    });
    // FER-05: uma versão gravada nunca é substituída; a recusa diz o caminho.
    app.put<VerP>("/:id/documents/:documentId/versions/:version", async (req) => {
      authOf(req);
      if (req.isMultipart()) await files.discard((await files.receive(req)).file);
      doc.refuseOverwrite();
    });
    app.get<VerP>("/:id/documents/:documentId/versions/:version/download", async (req, reply) => {
      const version = z.coerce.number().int().positive().parse(req.params.version);
      const v = await doc.versionFile(db, authOf(req), req.params.id, req.params.documentId, version);
      return reply
        .header("content-type", v.mimeType)
        .header("content-length", v.sizeBytes)
        .header("content-disposition", disposition(v.fileName))
        .header("x-content-type-options", "nosniff")
        .send(files.open(v.filePath));
    });
    app.patch<DocP>("/:id/documents/:documentId", (req) =>
      doc.updateDocument(db, authOf(req), req.params.id, req.params.documentId, documentUpdateSchema.parse(req.body ?? {})),
    );
    app.post<DocP>("/:id/documents/:documentId/archive", (req) =>
      doc.archiveDocument(db, authOf(req), req.params.id, req.params.documentId),
    );

    // Gates (§4.1) e evidência
    app.get<Id>("/:id/gates", (req) => gates.listGates(db, authOf(req), req.params.id));
    app.post<GateP>("/:id/gates/:gate/evidence", (req) =>
      gates.addGateEvidence(
        db, authOf(req), req.params.id, gateCodeSchema.parse(req.params.gate), gateEvidenceSchema.parse(req.body).documentIds,
      ),
    );

    // Anexo de despesa
    app.post<ExpP>("/:id/expenses/:expenseId/attachment", async (req, reply) => {
      const auth = authOf(req);
      const up = await files.receive(req);
      const r = await attachToExpense(db, files, auth, req.params.id, req.params.expenseId, up);
      return reply.status(201).send(r);
    });

    // Project Model Canvas (§7.3)
    app.get<Id>("/:id/canvas", (req) => canvas.getCanvas(db, authOf(req), req.params.id));
    app.put<Id>("/:id/canvas", (req) => canvas.saveCanvas(db, authOf(req), req.params.id, canvasBlocksSchema.parse(req.body ?? {})));
    app.post<Id>("/:id/canvas/generate-charter", (req) => canvas.generateCharter(db, authOf(req), req.params.id));
  };
