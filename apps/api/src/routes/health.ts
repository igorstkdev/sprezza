// Fatia 9a: saúde calculada e declarada (§8.1), Índice de Aderência (§8.4) e pesos do PMO.
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import * as opsBoards from "../services/ops-board-service.js";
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
    // Fatia 11: WIP obrigatório em todos os quadros (OPS-02); só o PMO grava.
    app.get("/wip", (req) => opsBoards.getWipPolicy(db, authOf(req)));
    app.post("/wip", (req) =>
      opsBoards.setWipPolicy(db, authOf(req), z.object({ enforced: z.boolean() }).parse(req.body).enforced),
    );
  };
