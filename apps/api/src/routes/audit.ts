import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { authOf, type AppDeps } from "../app.js";
import { queryAudit } from "../services/audit-service.js";

const query = z.object({
  entityType: z.string().optional(),
  entityId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
});

export const auditRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/", (req) => queryAudit(db, authOf(req), query.parse(req.query)));
  };
