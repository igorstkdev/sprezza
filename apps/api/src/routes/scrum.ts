// Rotas do Scrum (fatia 6). Prefixo /api/projects; tudo em /:id/scrum.
// Fatia 7: as mesmas rotas valem para o pacote ágil do Híbrido em
// /:id/packages/:nodeId/scrum (regras SCR por escopo ágil).
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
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
  projectCancelSchema,
  productGoalInputSchema,
  retroActionLinkSchema,
  retroActionStatusSchema,
  retroInputSchema,
  reviewInputSchema,
  scrumCloseSchema,
  scrumPracticesSchema,
  scrumRolesSchema,
  sprintAddItemSchema,
  sprintCancelSchema,
  sprintEventInputSchema,
  sprintPlanningSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as backlog from "../services/backlog-service.js";
import * as forecast from "../services/forecast-service.js";
import * as closing from "../services/scrum-closing-service.js";
import * as scrum from "../services/scrum-service.js";
import type { ScopeRef } from "../services/scrum-service.js";
import * as sprint from "../services/sprint-service.js";

type Id = { Params: { id: string; nodeId?: string } };
type GoalP = { Params: { id: string; nodeId?: string; goalId: string } };
type ItemP = { Params: { id: string; nodeId?: string; itemId: string } };
type SprintP = { Params: { id: string; nodeId?: string; sprintId: string } };
type SprintItemP = { Params: { id: string; nodeId?: string; sprintId: string; itemId: string } };
type ActionP = { Params: { id: string; nodeId?: string; actionId: string } };
type ImpP = { Params: { id: string; nodeId?: string; impId: string } };

function ref(req: { params: { id: string; nodeId?: string } }): ScopeRef {
  return req.params.nodeId ? { projectId: req.params.id, packageId: req.params.nodeId } : req.params.id;
}

function mount(app: FastifyInstance, db: AppDeps["db"], P: string) {
    // Visão geral, papéis e práticas
    app.get<Id>(P, (req) => scrum.getOverview(db, authOf(req), ref(req)));
    app.post<Id>(P + "/roles", (req) =>
      scrum.changeScrumRoles(db, authOf(req), ref(req), scrumRolesSchema.parse(req.body ?? {})),
    );
    app.patch<Id>(P + "/practices", (req) =>
      scrum.updatePractices(db, authOf(req), ref(req), scrumPracticesSchema.parse(req.body ?? {})),
    );

    // Product Goal
    app.get<Id>(P + "/product-goals", (req) => scrum.listProductGoals(db, authOf(req), ref(req)));
    app.post<Id>(P + "/product-goals", async (req, reply) => {
      const r = await scrum.createProductGoal(db, authOf(req), ref(req), productGoalInputSchema.parse(req.body).text);
      return reply.status(201).send(r);
    });
    app.post<GoalP>(P + "/product-goals/:goalId/close", (req) =>
      scrum.closeProductGoal(db, authOf(req), ref(req), req.params.goalId, productGoalCloseSchema.parse(req.body).outcome),
    );

    // Definition of Done
    app.get<Id>(P + "/dod", (req) => scrum.getDod(db, authOf(req), ref(req)));
    app.post<Id>(P + "/dod", async (req, reply) => {
      const r = await scrum.publishDod(db, authOf(req), ref(req), dodInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });

    // Product Backlog
    app.get<Id>(P + "/backlog", (req) => backlog.listBacklog(db, authOf(req), ref(req)));
    app.post<Id>(P + "/backlog", async (req, reply) => {
      const r = await backlog.createItem(db, authOf(req), ref(req), backlogItemInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.get<ItemP>(P + "/backlog/:itemId", (req) => backlog.getItem(db, authOf(req), ref(req), req.params.itemId));
    app.patch<ItemP>(P + "/backlog/:itemId", (req) =>
      backlog.updateItem(db, authOf(req), ref(req), req.params.itemId, backlogItemUpdateSchema.parse(req.body ?? {})),
    );
    app.post<ItemP>(P + "/backlog/:itemId/refine", (req) => backlog.refineItem(db, authOf(req), ref(req), req.params.itemId));
    app.post<ItemP>(P + "/backlog/:itemId/discard", (req) => backlog.discardItem(db, authOf(req), ref(req), req.params.itemId));
    app.post<ItemP>(P + "/backlog/:itemId/move", (req) =>
      backlog.moveItem(db, authOf(req), ref(req), req.params.itemId, backlogMoveSchema.parse(req.body).afterItemId),
    );
    app.post<ItemP>(P + "/backlog/:itemId/dod-checks", (req) =>
      backlog.setDodChecks(db, authOf(req), ref(req), req.params.itemId, dodChecksSchema.parse(req.body).checked),
    );
    app.post<ItemP>(P + "/backlog/:itemId/status", (req) =>
      backlog.setWorkStatus(db, authOf(req), ref(req), req.params.itemId, itemWorkStatusSchema.parse(req.body).status),
    );
    app.post<ItemP>(P + "/backlog/:itemId/done", (req) => backlog.markDone(db, authOf(req), ref(req), req.params.itemId));

    // Sprints
    app.get<Id>(P + "/sprints", (req) => sprint.listSprints(db, authOf(req), ref(req)));
    app.post<Id>(P + "/sprints", async (req, reply) => {
      const r = await sprint.openPlanning(db, authOf(req), ref(req));
      return reply.status(201).send(r);
    });
    app.get<SprintP>(P + "/sprints/:sprintId", (req) => sprint.getSprint(db, authOf(req), ref(req), req.params.sprintId));
    app.patch<SprintP>(P + "/sprints/:sprintId", (req) =>
      sprint.updatePlanning(db, authOf(req), ref(req), req.params.sprintId, sprintPlanningSchema.parse(req.body ?? {})),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/items", async (req, reply) => {
      const b = sprintAddItemSchema.parse(req.body);
      const r = await sprint.addItem(db, authOf(req), ref(req), req.params.sprintId, b.backlogItemId, b.renegotiationNote);
      return reply.status(201).send(r);
    });
    app.delete<SprintItemP>(P + "/sprints/:sprintId/items/:itemId", (req) =>
      sprint.removeItem(db, authOf(req), ref(req), req.params.sprintId, req.params.itemId),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/start", (req) =>
      sprint.startSprint(db, authOf(req), ref(req), req.params.sprintId, sprintEventInputSchema.parse(req.body)),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/dailies", async (req, reply) => {
      const r = await sprint.registerDaily(db, authOf(req), ref(req), req.params.sprintId, sprintEventInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.post<SprintP>(P + "/sprints/:sprintId/review/open", (req) =>
      sprint.openReview(db, authOf(req), ref(req), req.params.sprintId),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/review", (req) =>
      sprint.registerReview(db, authOf(req), ref(req), req.params.sprintId, reviewInputSchema.parse(req.body)),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/retro/open", (req) =>
      sprint.openRetro(db, authOf(req), ref(req), req.params.sprintId),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/retro", (req) =>
      sprint.registerRetro(db, authOf(req), ref(req), req.params.sprintId, retroInputSchema.parse(req.body)),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/close", (req) =>
      sprint.closeSprint(db, authOf(req), ref(req), req.params.sprintId),
    );
    app.post<SprintP>(P + "/sprints/:sprintId/cancel", (req) =>
      sprint.cancelSprint(db, authOf(req), ref(req), req.params.sprintId, sprintCancelSchema.parse(req.body ?? {}).reason),
    );
    app.get<SprintP>(P + "/sprints/:sprintId/burndown", (req) =>
      sprint.burndown(db, authOf(req), ref(req), req.params.sprintId),
    );
    app.get<SprintP>(P + "/sprints/:sprintId/report", (req) =>
      sprint.sprintReport(db, authOf(req), ref(req), req.params.sprintId),
    );

    // Ações da Retro
    app.post<ActionP>(P + "/retro-actions/:actionId/link", (req) =>
      sprint.linkRetroAction(db, authOf(req), ref(req), req.params.actionId, retroActionLinkSchema.parse(req.body).backlogItemId),
    );
    app.post<ActionP>(P + "/retro-actions/:actionId/status", (req) =>
      sprint.setRetroActionStatus(db, authOf(req), ref(req), req.params.actionId, retroActionStatusSchema.parse(req.body).status),
    );

    // Impedimentos (SCR-18)
    app.get<Id>(P + "/impediments", (req) => scrum.listImpediments(db, authOf(req), ref(req)));
    app.post<Id>(P + "/impediments", async (req, reply) => {
      const r = await scrum.createImpediment(db, authOf(req), ref(req), issueInputSchema.parse({ ...(req.body as object), kind: "impediment" }));
      return reply.status(201).send(r);
    });
    app.patch<ImpP>(P + "/impediments/:impId", (req) =>
      scrum.updateImpediment(db, authOf(req), ref(req), req.params.impId, issueUpdateSchema.parse(req.body ?? {})),
    );

    // Fatia 9b: previsão por velocity (§8.5)
    app.get<Id>(P + "/forecast", (req) => forecast.getScrumForecast(db, authOf(req), ref(req)));
}

export const scrumRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    mount(app, db, "/:id/scrum");
    mount(app, db, "/:id/packages/:nodeId/scrum");
    // Fatia 9b: encerrar e cancelar o projeto Scrum (o pacote ágil segue o Híbrido).
    app.post<Id>("/:id/scrum/close", (req) =>
      closing.closeScrumProject(db, authOf(req), req.params.id, scrumCloseSchema.parse(req.body ?? undefined)),
    );
    app.post<Id>("/:id/scrum/cancel", (req) =>
      closing.cancelScrumProject(db, authOf(req), req.params.id, projectCancelSchema.parse(req.body ?? {})),
    );
  };
