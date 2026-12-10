// Fatia 9a: saúde calculada e declarada (§8.1), Índice de Aderência (§8.4) e pesos do PMO.
import type { FastifyPluginAsync } from "fastify";
import { adherenceWeightsSchema, declareHealthSchema, withdrawHealthSchema } from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as adherence from "../services/adherence-service.js";
import * as health from "../services/health-service.js";

type Id = { Params: { id: string } };

export const healthRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<Id>("/:id/health", (req) => health.getHealth(db, authOf(req), req.params.id));
    app.post<Id>("/:id/health/declared", (req) =>
      health.declareHealth(db, authOf(req), req.params.id, declareHealthSchema.parse(req.body)),
    );
    app.delete<Id>("/:id/health/declared", (req) =>
      health.clearDeclaredHealth(db, authOf(req), req.params.id, withdrawHealthSchema.parse(req.body ?? undefined)),
    );
    app.get<Id>("/:id/adherence", (req) => adherence.getAdherence(db, authOf(req), req.params.id));
  };

export const policyRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/adherence-weights", (req) => adherence.getAdherenceWeights(db, authOf(req)));
    app.post("/adherence-weights", (req) =>
      adherence.setAdherenceWeights(db, authOf(req), adherenceWeightsSchema.parse(req.body)),
    );
  };
