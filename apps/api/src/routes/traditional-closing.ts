// Rotas da fatia 5b: aceite das entregas (TRD-10), issues (TRD-13), lições
// aprendidas e termo de encerramento (TRD-15). Os gates G3/G4 seguem em
// POST /:id/phase/advance (routes/traditional.ts). Prefixo /api/projects.
import type { FastifyPluginAsync } from "fastify";
import {
  closureTermInputSchema,
  issueInputSchema,
  issueUpdateSchema,
  lessonInputSchema,
  lessonUpdateSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as closing from "../services/closing-service.js";
import * as gov from "../services/issue-service.js";

type Id = { Params: { id: string } };
type NodeP = { Params: { id: string; nodeId: string } };
type IssueP = { Params: { id: string; issueId: string } };
type LessonP = { Params: { id: string; lessonId: string } };

export const traditionalClosingRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // Aceite da entrega
    app.post<NodeP>("/:id/wbs/:nodeId/accept", (req) =>
      closing.acceptDeliverable(db, authOf(req), req.params.id, req.params.nodeId),
    );

    // Issues
    // Fatia 8a: issues e lições em todos os tipos; ?order=gut ordena pela matriz GUT.
    app.get<Id & { Querystring: { order?: string } }>("/:id/issues", (req) =>
      gov.listIssues(db, authOf(req), req.params.id, req.query.order === "gut" ? "gut" : "default"),
    );
    app.post<Id>("/:id/issues", async (req, reply) => {
      const r = await gov.createIssue(db, authOf(req), req.params.id, issueInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<IssueP>("/:id/issues/:issueId", (req) =>
      gov.updateIssue(db, authOf(req), req.params.id, req.params.issueId, issueUpdateSchema.parse(req.body ?? {})),
    );

    // Lições aprendidas
    app.get<Id>("/:id/lessons", (req) => gov.listLessons(db, authOf(req), req.params.id));
    app.post<Id>("/:id/lessons", async (req, reply) => {
      const r = await gov.createLesson(db, authOf(req), req.params.id, lessonInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<LessonP>("/:id/lessons/:lessonId", (req) =>
      gov.updateLesson(db, authOf(req), req.params.id, req.params.lessonId, lessonUpdateSchema.parse(req.body ?? {})),
    );
    app.delete<LessonP>("/:id/lessons/:lessonId", (req) =>
      gov.archiveLesson(db, authOf(req), req.params.id, req.params.lessonId),
    );

    // Termo de encerramento e checklist do G4
    app.get<Id>("/:id/closure-term", (req) => closing.getClosure(db, authOf(req), req.params.id));
    app.patch<Id>("/:id/closure-term", (req) =>
      closing.updateClosureTerm(db, authOf(req), req.params.id, closureTermInputSchema.parse(req.body ?? {})),
    );
    app.post<Id>("/:id/closure-term/approve", (req) => closing.approveClosureTerm(db, authOf(req), req.params.id));
  };
