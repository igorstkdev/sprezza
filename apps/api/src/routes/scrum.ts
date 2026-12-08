// Rotas do Scrum (fatia 6). Prefixo /api/projects; tudo em /:id/scrum.
import type { FastifyPluginAsync } from "fastify";
import {
  backlogItemInputSchema,
  backlogItemUpdateSchema,
  backlogMoveSchema,
  dodChecksSchema,
  dodInputSchema,
  issueInputSchema,
  issueUpdateSchema,
  itemWorkStatusSchema,
  productGoalCloseSchema,
  productGoalInputSchema,
  retroActionLinkSchema,
  retroActionStatusSchema,
  retroInputSchema,
  reviewInputSchema,
  scrumPracticesSchema,
  scrumRolesSchema,
  sprintAddItemSchema,
  sprintCancelSchema,
  sprintEventInputSchema,
  sprintPlanningSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as backlog from "../services/backlog-service.js";
import * as scrum from "../services/scrum-service.js";
import * as sprint from "../services/sprint-service.js";

type Id = { Params: { id: string } };
type GoalP = { Params: { id: string; goalId: string } };
type ItemP = { Params: { id: string; itemId: string } };
type SprintP = { Params: { id: string; sprintId: string } };
type SprintItemP = { Params: { id: string; sprintId: string; itemId: string } };
type ActionP = { Params: { id: string; actionId: string } };
type ImpP = { Params: { id: string; impId: string } };

export const scrumRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // Visão geral, papéis e práticas
    app.get<Id>("/:id/scrum", (req) => scrum.getOverview(db, authOf(req), req.params.id));
    app.post<Id>("/:id/scrum/roles", (req) =>
      scrum.changeScrumRoles(db, authOf(req), req.params.id, scrumRolesSchema.parse(req.body ?? {})),
    );
    app.patch<Id>("/:id/scrum/practices", (req) =>
      scrum.updatePractices(db, authOf(req), req.params.id, scrumPracticesSchema.parse(req.body ?? {})),
    );

    // Product Goal
    app.get<Id>("/:id/scrum/product-goals", (req) => scrum.listProductGoals(db, authOf(req), req.params.id));
    app.post<Id>("/:id/scrum/product-goals", async (req, reply) => {
      const r = await scrum.createProductGoal(db, authOf(req), req.params.id, productGoalInputSchema.parse(req.body).text);
      return reply.status(201).send(r);
    });
    app.post<GoalP>("/:id/scrum/product-goals/:goalId/close", (req) =>
      scrum.closeProductGoal(db, authOf(req), req.params.id, req.params.goalId, productGoalCloseSchema.parse(req.body).outcome),
    );

    // Definition of Done
    app.get<Id>("/:id/scrum/dod", (req) => scrum.getDod(db, authOf(req), req.params.id));
    app.post<Id>("/:id/scrum/dod", async (req, reply) => {
      const r = await scrum.publishDod(db, authOf(req), req.params.id, dodInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });

    // Product Backlog
    app.get<Id>("/:id/scrum/backlog", (req) => backlog.listBacklog(db, authOf(req), req.params.id));
    app.post<Id>("/:id/scrum/backlog", async (req, reply) => {
      const r = await backlog.createItem(db, authOf(req), req.params.id, backlogItemInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.get<ItemP>("/:id/scrum/backlog/:itemId", (req) => backlog.getItem(db, authOf(req), req.params.id, req.params.itemId));
    app.patch<ItemP>("/:id/scrum/backlog/:itemId", (req) =>
      backlog.updateItem(db, authOf(req), req.params.id, req.params.itemId, backlogItemUpdateSchema.parse(req.body ?? {})),
    );
    app.post<ItemP>("/:id/scrum/backlog/:itemId/refine", (req) => backlog.refineItem(db, authOf(req), req.params.id, req.params.itemId));
    app.post<ItemP>("/:id/scrum/backlog/:itemId/discard", (req) => backlog.discardItem(db, authOf(req), req.params.id, req.params.itemId));
    app.post<ItemP>("/:id/scrum/backlog/:itemId/move", (req) =>
      backlog.moveItem(db, authOf(req), req.params.id, req.params.itemId, backlogMoveSchema.parse(req.body).afterItemId),
    );
    app.post<ItemP>("/:id/scrum/backlog/:itemId/dod-checks", (req) =>
      backlog.setDodChecks(db, authOf(req), req.params.id, req.params.itemId, dodChecksSchema.parse(req.body).checked),
    );
    app.post<ItemP>("/:id/scrum/backlog/:itemId/status", (req) =>
      backlog.setWorkStatus(db, authOf(req), req.params.id, req.params.itemId, itemWorkStatusSchema.parse(req.body).status),
    );
    app.post<ItemP>("/:id/scrum/backlog/:itemId/done", (req) => backlog.markDone(db, authOf(req), req.params.id, req.params.itemId));

    // Sprints
    app.get<Id>("/:id/scrum/sprints", (req) => sprint.listSprints(db, authOf(req), req.params.id));
    app.post<Id>("/:id/scrum/sprints", async (req, reply) => {
      const r = await sprint.openPlanning(db, authOf(req), req.params.id);
      return reply.status(201).send(r);
    });
    app.get<SprintP>("/:id/scrum/sprints/:sprintId", (req) => sprint.getSprint(db, authOf(req), req.params.id, req.params.sprintId));
    app.patch<SprintP>("/:id/scrum/sprints/:sprintId", (req) =>
      sprint.updatePlanning(db, authOf(req), req.params.id, req.params.sprintId, sprintPlanningSchema.parse(req.body ?? {})),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/items", async (req, reply) => {
      const b = sprintAddItemSchema.parse(req.body);
      const r = await sprint.addItem(db, authOf(req), req.params.id, req.params.sprintId, b.backlogItemId, b.renegotiationNote);
      return reply.status(201).send(r);
    });
    app.delete<SprintItemP>("/:id/scrum/sprints/:sprintId/items/:itemId", (req) =>
      sprint.removeItem(db, authOf(req), req.params.id, req.params.sprintId, req.params.itemId),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/start", (req) =>
      sprint.startSprint(db, authOf(req), req.params.id, req.params.sprintId, sprintEventInputSchema.parse(req.body)),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/dailies", async (req, reply) => {
      const r = await sprint.registerDaily(db, authOf(req), req.params.id, req.params.sprintId, sprintEventInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/review/open", (req) =>
      sprint.openReview(db, authOf(req), req.params.id, req.params.sprintId),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/review", (req) =>
      sprint.registerReview(db, authOf(req), req.params.id, req.params.sprintId, reviewInputSchema.parse(req.body)),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/retro/open", (req) =>
      sprint.openRetro(db, authOf(req), req.params.id, req.params.sprintId),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/retro", (req) =>
      sprint.registerRetro(db, authOf(req), req.params.id, req.params.sprintId, retroInputSchema.parse(req.body)),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/close", (req) =>
      sprint.closeSprint(db, authOf(req), req.params.id, req.params.sprintId),
    );
    app.post<SprintP>("/:id/scrum/sprints/:sprintId/cancel", (req) =>
      sprint.cancelSprint(db, authOf(req), req.params.id, req.params.sprintId, sprintCancelSchema.parse(req.body ?? {}).reason),
    );
    app.get<SprintP>("/:id/scrum/sprints/:sprintId/burndown", (req) =>
      sprint.burndown(db, authOf(req), req.params.id, req.params.sprintId),
    );

    // Ações da Retro
    app.post<ActionP>("/:id/scrum/retro-actions/:actionId/link", (req) =>
      sprint.linkRetroAction(db, authOf(req), req.params.id, req.params.actionId, retroActionLinkSchema.parse(req.body).backlogItemId),
    );
    app.post<ActionP>("/:id/scrum/retro-actions/:actionId/status", (req) =>
      sprint.setRetroActionStatus(db, authOf(req), req.params.id, req.params.actionId, retroActionStatusSchema.parse(req.body).status),
    );

    // Impedimentos (SCR-18)
    app.get<Id>("/:id/scrum/impediments", (req) => scrum.listImpediments(db, authOf(req), req.params.id));
    app.post<Id>("/:id/scrum/impediments", async (req, reply) => {
      const r = await scrum.createImpediment(db, authOf(req), req.params.id, issueInputSchema.parse({ ...(req.body as object), kind: "impediment" }));
      return reply.status(201).send(r);
    });
    app.patch<ImpP>("/:id/scrum/impediments/:impId", (req) =>
      scrum.updateImpediment(db, authOf(req), req.params.id, req.params.impId, issueUpdateSchema.parse(req.body ?? {})),
    );
  };
