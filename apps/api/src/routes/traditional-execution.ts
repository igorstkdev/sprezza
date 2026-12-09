// Rotas da fatia 5a: baseline (G2), change request, avanço, EVM, despesas,
// riscos e RACI do Tradicional. Registrado com prefixo /api/projects.
import type { FastifyPluginAsync } from "fastify";
import {
  changeRequestInputSchema,
  changeRequestUpdateSchema,
  crDecisionSchema,
  expenseInputSchema,
  progressSchema,
  raciCellSchema,
  riskInputSchema,
  riskUpdateSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as baseline from "../services/baseline-service.js";
import * as cr from "../services/change-request-service.js";
import * as evm from "../services/evm-service.js";
import * as expense from "../services/expense-service.js";
import { recordProgress } from "../services/progress-service.js";
import * as raci from "../services/raci-service.js";
import * as risk from "../services/risk-service.js";

type Id = { Params: { id: string } };
type TaskP = { Params: { id: string; taskId: string } };
type CrP = { Params: { id: string; crId: string } };
type RiskP = { Params: { id: string; riskId: string } };
type ExpP = { Params: { id: string; expenseId: string } };

export const traditionalExecutionRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // Baseline e G2
    app.get<Id>("/:id/baseline", (req) => baseline.getBaseline(db, authOf(req), req.params.id));
    app.post<Id>("/:id/baseline/approve", (req) => baseline.approveBaseline(db, authOf(req), req.params.id));

    // Avanço físico
    app.post<TaskP>("/:id/schedule/tasks/:taskId/progress", (req) =>
      recordProgress(db, authOf(req), req.params.id, req.params.taskId, progressSchema.parse(req.body ?? {})),
    );

    // Change requests
    app.get<Id>("/:id/change-requests", (req) => cr.listChangeRequests(db, authOf(req), req.params.id));
    app.get<CrP>("/:id/change-requests/:crId", (req) => cr.getChangeRequest(db, authOf(req), req.params.id, req.params.crId));
    app.post<Id>("/:id/change-requests", async (req, reply) => {
      const r = await cr.createChangeRequest(db, authOf(req), req.params.id, changeRequestInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<CrP>("/:id/change-requests/:crId", (req) =>
      cr.updateChangeRequest(db, authOf(req), req.params.id, req.params.crId, changeRequestUpdateSchema.parse(req.body ?? {})),
    );
    app.post<CrP>("/:id/change-requests/:crId/submit", (req) =>
      cr.submitChangeRequest(db, authOf(req), req.params.id, req.params.crId),
    );
    app.post<CrP>("/:id/change-requests/:crId/approve", (req) =>
      cr.approveChangeRequest(db, authOf(req), req.params.id, req.params.crId, crDecisionSchema.parse(req.body ?? {}).note),
    );
    app.post<CrP>("/:id/change-requests/:crId/reject", (req) =>
      cr.rejectChangeRequest(db, authOf(req), req.params.id, req.params.crId, crDecisionSchema.parse(req.body ?? {}).note),
    );

    // EVM
    app.get<Id>("/:id/evm", (req) => evm.getEvm(db, authOf(req), req.params.id));
    app.get<Id>("/:id/evm/snapshots", (req) => evm.listSnapshots(db, authOf(req), req.params.id));

    // Despesas
    app.get<Id>("/:id/expenses", (req) => expense.listExpenses(db, authOf(req), req.params.id));
    app.post<Id>("/:id/expenses", async (req, reply) => {
      const r = await expense.createExpense(db, authOf(req), req.params.id, expenseInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.delete<ExpP>("/:id/expenses/:expenseId", (req) =>
      expense.archiveExpense(db, authOf(req), req.params.id, req.params.expenseId),
    );

    // Riscos
    // Fatia 8a: riscos em todos os tipos; ?order=gut ordena pela matriz GUT.
    app.get<Id & { Querystring: { order?: string } }>("/:id/risks", (req) =>
      risk.listRisks(db, authOf(req), req.params.id, req.query.order === "gut" ? "gut" : "default"),
    );
    app.post<Id>("/:id/risks", async (req, reply) => {
      const r = await risk.createRisk(db, authOf(req), req.params.id, riskInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<RiskP>("/:id/risks/:riskId", (req) =>
      risk.updateRisk(db, authOf(req), req.params.id, req.params.riskId, riskUpdateSchema.parse(req.body ?? {})),
    );
    app.post<Id>("/:id/risks/review", (req) => risk.reviewRisks(db, authOf(req), req.params.id));

    // RACI
    app.get<Id>("/:id/raci", (req) => raci.getRaci(db, authOf(req), req.params.id));
    app.post<Id>("/:id/raci", (req) => raci.setRaciCell(db, authOf(req), req.params.id, raciCellSchema.parse(req.body)));
  };
