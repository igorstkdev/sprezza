// Rotas da fatia 4: TAP, gate G1, EAP, cronograma/CPM do Tradicional e
// promoção do Simples (SIM-05). Registrado com prefixo /api/projects.
import type { FastifyPluginAsync } from "fastify";
import {
  charterInputSchema,
  dependencyInputSchema,
  dependencyUpdateSchema,
  promoteSchema,
  requiredRolesSchema,
  taskMoveSchema,
  traditionalTaskInputSchema,
  traditionalTaskUpdateSchema,
  executionModeInputSchema,
  packageTeamInputSchema,
  wbsMoveSchema,
  wbsNodeInputSchema,
  wbsNodeUpdateSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as hybrid from "../services/hybrid-service.js";
import * as trad from "../services/traditional-service.js";
import * as sched from "../services/schedule-service.js";
import { promoteToTraditional } from "../services/promotion-service.js";

type Id = { Params: { id: string } };
type NodeP = { Params: { id: string; nodeId: string } };
type TaskP = { Params: { id: string; taskId: string } };
type DepP = { Params: { id: string; depId: string } };

export const traditionalRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // TAP e gates
    app.get<Id>("/:id/charter", (req) => trad.getCharter(db, authOf(req), req.params.id));
    app.patch<Id>("/:id/charter", (req) =>
      trad.updateCharter(db, authOf(req), req.params.id, charterInputSchema.parse(req.body ?? {})),
    );
    app.post<Id>("/:id/charter/approve", (req) => trad.approveCharter(db, authOf(req), req.params.id));
    app.post<Id>("/:id/phase/advance", (req) => trad.advancePhase(db, authOf(req), req.params.id));
    app.post<Id>("/:id/required-roles", (req) =>
      trad.changeRequiredRoles(db, authOf(req), req.params.id, requiredRolesSchema.parse(req.body ?? {})),
    );

    // EAP
    app.get<Id>("/:id/wbs", (req) => sched.listWbs(db, authOf(req), req.params.id));
    app.post<Id>("/:id/wbs", async (req, reply) => {
      const r = await sched.createWbsNode(db, authOf(req), req.params.id, wbsNodeInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<NodeP>("/:id/wbs/:nodeId", (req) =>
      sched.updateWbsNode(db, authOf(req), req.params.id, req.params.nodeId, wbsNodeUpdateSchema.parse(req.body)),
    );
    // Fatia 7 (Híbrido): modo de execução do pacote (HIB-01) e pacotes ágeis.
    app.post<NodeP>("/:id/wbs/:nodeId/execution-mode", (req) =>
      hybrid.setExecutionMode(db, authOf(req), req.params.id, req.params.nodeId, executionModeInputSchema.parse(req.body)),
    );
    app.get<Id>("/:id/packages", (req) => hybrid.listPackages(db, authOf(req), req.params.id));
    app.post<NodeP>("/:id/packages/:nodeId/team", (req) =>
      hybrid.setPackageTeam(db, authOf(req), req.params.id, req.params.nodeId, packageTeamInputSchema.parse(req.body ?? {})),
    );
    app.post<NodeP>("/:id/wbs/:nodeId/move", (req) =>
      sched.moveWbsNode(db, authOf(req), req.params.id, req.params.nodeId, wbsMoveSchema.parse(req.body).afterNodeId),
    );
    app.delete<NodeP>("/:id/wbs/:nodeId", (req) =>
      sched.archiveWbsNode(db, authOf(req), req.params.id, req.params.nodeId),
    );

    // Cronograma e CPM
    app.get<Id>("/:id/schedule", (req) => sched.getSchedule(db, authOf(req), req.params.id));
    app.post<Id>("/:id/schedule/tasks", async (req, reply) => {
      const r = await sched.createScheduleTask(db, authOf(req), req.params.id, traditionalTaskInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<TaskP>("/:id/schedule/tasks/:taskId", (req) =>
      sched.updateScheduleTask(db, authOf(req), req.params.id, req.params.taskId, traditionalTaskUpdateSchema.parse(req.body)),
    );
    app.post<TaskP>("/:id/schedule/tasks/:taskId/move", (req) =>
      sched.moveScheduleTask(db, authOf(req), req.params.id, req.params.taskId, taskMoveSchema.parse(req.body).afterTaskId),
    );
    app.delete<TaskP>("/:id/schedule/tasks/:taskId", (req) =>
      sched.archiveScheduleTask(db, authOf(req), req.params.id, req.params.taskId),
    );
    app.post<Id>("/:id/schedule/dependencies", async (req, reply) => {
      const r = await sched.createDependency(db, authOf(req), req.params.id, dependencyInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<DepP>("/:id/schedule/dependencies/:depId", (req) =>
      sched.updateDependency(db, authOf(req), req.params.id, req.params.depId, dependencyUpdateSchema.parse(req.body)),
    );
    app.delete<DepP>("/:id/schedule/dependencies/:depId", (req) =>
      sched.archiveDependency(db, authOf(req), req.params.id, req.params.depId),
    );

    // SIM-05
    app.post<Id>("/:id/promote", (req) =>
      promoteToTraditional(db, authOf(req), req.params.id, promoteSchema.parse(req.body)),
    );
  };
