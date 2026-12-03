import type { FastifyPluginAsync } from "fastify";
import { authOf, type AppDeps } from "../app.js";
import { getProject, listProjects } from "../services/project-service.js";

export const projectRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/", (req) => listProjects(db, authOf(req)));
    app.get<{ Params: { id: string } }>("/:id", (req) => getProject(db, authOf(req), req.params.id));
  };
