// Fatia 9b: portfólio e programa (cadastro do PMO), programa do projeto e painel do PMO (§8.3).
import type { FastifyPluginAsync } from "fastify";
import {
  dashboardFilterSchema,
  portfolioInputSchema,
  portfolioUpdateSchema,
  programInputSchema,
  programUpdateSchema,
  projectProgramSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as svc from "../services/portfolio-service.js";
import { getKpis } from "../services/kpi-service.js";

type Id = { Params: { id: string } };

export const portfolioRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/", (req) => svc.listPortfolios(db, authOf(req)));
    app.post("/", async (req, reply) => {
      const r = await svc.createPortfolio(db, authOf(req), portfolioInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<Id>("/:id", (req) => svc.updatePortfolio(db, authOf(req), req.params.id, portfolioUpdateSchema.parse(req.body ?? {})));
    app.delete<Id>("/:id", (req) => svc.archivePortfolio(db, authOf(req), req.params.id));
  };

export const programRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/", (req) => svc.listPrograms(db, authOf(req)));
    app.post("/", async (req, reply) => {
      const r = await svc.createProgram(db, authOf(req), programInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<Id>("/:id", (req) => svc.updateProgram(db, authOf(req), req.params.id, programUpdateSchema.parse(req.body ?? {})));
    app.delete<Id>("/:id", (req) => svc.archiveProgram(db, authOf(req), req.params.id));
  };

/** Prefixo /api/portfolio. */
export const dashboardRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/dashboard", (req) => svc.getDashboard(db, authOf(req), dashboardFilterSchema.parse(req.query ?? {})));
    // Pedido do Igor (15/12/2026): Painel de KPIs; o /dashboard segue como o Relatório.
    app.get("/kpis", (req) => getKpis(db, authOf(req), dashboardFilterSchema.parse(req.query ?? {})));
  };

/** Prefixo /api/projects. */
export const projectProgramRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.patch<Id>("/:id/program", (req) =>
      svc.setProjectProgram(db, authOf(req), req.params.id, projectProgramSchema.parse(req.body).programId),
    );
  };
