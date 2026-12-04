// Rotas da fatia 3: criação de projeto, tarefas do Simples, status
// configuráveis e importação de planilha. Permissão antes da validação.
import type { FastifyPluginAsync } from "fastify";
import {
  importPreviewSchema,
  importSchema,
  projectInputSchema,
  simpleStatusInputSchema,
  simpleStatusUpdateSchema,
  taskInputSchema,
  taskMoveSchema,
  taskUpdateSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import { assertCan } from "../lib/auth-context.js";
import * as projects from "../services/project-service.js";
import * as tasks from "../services/task-service.js";
import * as statuses from "../services/simple-status-service.js";
import * as imports from "../services/import-service.js";

type Id = { Params: { id: string } };
type TaskP = { Params: { id: string; taskId: string } };

/** Registrado com prefixo /api/projects. */
export const simpleProjectRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.post("/", async (req, reply) => {
      const auth = authOf(req);
      assertCan(auth, "createProject");
      return reply.status(201).send(await projects.createProject(db, auth, projectInputSchema.parse(req.body)));
    });
    app.delete<Id>("/:id", (req) => projects.archiveProject(db, authOf(req), req.params.id));

    app.get<Id>("/:id/tasks", (req) => tasks.listTasks(db, authOf(req), req.params.id));
    app.post<Id>("/:id/tasks", async (req, reply) => {
      const r = await tasks.createTask(db, authOf(req), req.params.id, taskInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<TaskP>("/:id/tasks/:taskId", (req) =>
      tasks.updateTask(db, authOf(req), req.params.id, req.params.taskId, taskUpdateSchema.parse(req.body)),
    );
    app.post<TaskP>("/:id/tasks/:taskId/move", (req) =>
      tasks.moveTask(db, authOf(req), req.params.id, req.params.taskId, taskMoveSchema.parse(req.body).afterTaskId),
    );
    app.delete<TaskP>("/:id/tasks/:taskId", (req) =>
      tasks.archiveTask(db, authOf(req), req.params.id, req.params.taskId),
    );

    // Planilha: até 10 MB (base64 de um .xlsx grande).
    app.post<Id>("/:id/import/preview", { bodyLimit: 10 * 1024 * 1024 }, (req) =>
      imports.preview(db, authOf(req), req.params.id, importPreviewSchema.parse(req.body)),
    );
    app.post<Id>("/:id/import", { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
      const auth = authOf(req);
      const r = await imports.importTasks(db, auth, req.params.id, importSchema.parse(req.body));
      return reply.status(201).send(r);
    });
  };

export const simpleStatusRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/", (req) => statuses.listSimpleStatuses(db, authOf(req)));
    app.post("/", async (req, reply) => {
      const auth = authOf(req);
      assertCan(auth, "manageSimpleStatuses");
      return reply.status(201).send(await statuses.createSimpleStatus(db, auth, simpleStatusInputSchema.parse(req.body)));
    });
    app.patch<Id>("/:id", (req) => {
      const auth = authOf(req);
      assertCan(auth, "manageSimpleStatuses");
      return statuses.updateSimpleStatus(db, auth, req.params.id, simpleStatusUpdateSchema.parse(req.body));
    });
    app.delete<Id>("/:id", (req) => statuses.archiveSimpleStatus(db, authOf(req), req.params.id));
  };
