import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { authOf, type AppDeps } from "../app.js";
import { correctRecord } from "../services/correction-service.js";

// O motivo é checado no serviço (COR-03), para responder com o código da regra.
const body = z.object({
  entityType: z.string().min(1),
  entityId: z.string().uuid(),
  changes: z.record(z.string(), z.unknown()),
  reason: z.string().optional(),
});

export const correctionRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.post("/", (req) => correctRecord(db, authOf(req), body.parse(req.body)));
  };
