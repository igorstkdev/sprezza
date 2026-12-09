// Rotas da fatia 8a (Ferramentas de gestão, §7): decisões, partes interessadas,
// Ishikawa (FER-03), matriz GUT e lições sugeridas (FER-07). Riscos, issues e
// lições seguem em traditional-execution.ts e traditional-closing.ts, agora para
// todos os tipos. Prefixo /api/projects.
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  GUT_ENTITIES,
  decisionInputSchema,
  decisionUpdateSchema,
  gutInputSchema,
  ishikawaCreateSchema,
  ishikawaUpdateSchema,
  stakeholderInputSchema,
  stakeholderUpdateSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as decision from "../services/decision-service.js";
import * as gut from "../services/gut-service.js";
import * as ishikawa from "../services/ishikawa-service.js";
import { lessonSuggestions } from "../services/issue-service.js";
import * as stakeholder from "../services/stakeholder-service.js";

type Id = { Params: { id: string } };
type DecP = { Params: { id: string; decisionId: string } };
type StkP = { Params: { id: string; stakeholderId: string } };
type IshP = { Params: { id: string; ishikawaId: string } };

const gutBodySchema = gutInputSchema.extend({ entityType: z.enum(GUT_ENTITIES), entityId: z.string().uuid() });

export const governanceRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // Decisões (FER-04 nasce na CR)
    app.get<Id>("/:id/decisions", (req) => decision.listDecisions(db, authOf(req), req.params.id));
    app.post<Id>("/:id/decisions", async (req, reply) => {
      const r = await decision.createDecision(db, authOf(req), req.params.id, decisionInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<DecP>("/:id/decisions/:decisionId", (req) =>
      decision.updateDecision(db, authOf(req), req.params.id, req.params.decisionId, decisionUpdateSchema.parse(req.body ?? {})),
    );
    app.delete<DecP>("/:id/decisions/:decisionId", (req) =>
      decision.archiveDecision(db, authOf(req), req.params.id, req.params.decisionId),
    );

    // Partes interessadas
    app.get<Id>("/:id/stakeholders", (req) => stakeholder.listStakeholders(db, authOf(req), req.params.id));
    app.post<Id>("/:id/stakeholders", async (req, reply) => {
      const r = await stakeholder.createStakeholder(db, authOf(req), req.params.id, stakeholderInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<StkP>("/:id/stakeholders/:stakeholderId", (req) =>
      stakeholder.updateStakeholder(
        db, authOf(req), req.params.id, req.params.stakeholderId, stakeholderUpdateSchema.parse(req.body ?? {}),
      ),
    );
    app.delete<StkP>("/:id/stakeholders/:stakeholderId", (req) =>
      stakeholder.archiveStakeholder(db, authOf(req), req.params.id, req.params.stakeholderId),
    );

    // Ishikawa + 5 Porquês (FER-03)
    app.get<Id>("/:id/ishikawa", (req) => ishikawa.listIshikawa(db, authOf(req), req.params.id));
    app.post<Id>("/:id/ishikawa", async (req, reply) => {
      const r = await ishikawa.createIshikawa(db, authOf(req), req.params.id, ishikawaCreateSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.get<IshP>("/:id/ishikawa/:ishikawaId", (req) =>
      ishikawa.getIshikawa(db, authOf(req), req.params.id, req.params.ishikawaId),
    );
    app.patch<IshP>("/:id/ishikawa/:ishikawaId", (req) =>
      ishikawa.updateIshikawa(db, authOf(req), req.params.id, req.params.ishikawaId, ishikawaUpdateSchema.parse(req.body ?? {})),
    );
    app.post<IshP>("/:id/ishikawa/:ishikawaId/close", (req) =>
      ishikawa.closeIshikawa(db, authOf(req), req.params.id, req.params.ishikawaId),
    );

    // Matriz GUT (grava ou substitui a pontuação da entidade)
    app.post<Id>("/:id/gut", (req) => {
      const b = gutBodySchema.parse(req.body);
      return gut.setGut(db, authOf(req), req.params.id, b.entityType, b.entityId, b);
    });

    // FER-07
    app.get<Id>("/:id/lesson-suggestions", (req) => lessonSuggestions(db, authOf(req), req.params.id));
  };
