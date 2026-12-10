// Rotas da fatia 2: rate card, ausência, membros/alocação, horas e alertas.
// Permissão antes da validação: quem não pode recebe 403 (NUC-01), não 422.
import type { FastifyPluginAsync } from "fastify";
import {
  absenceInputSchema,
  memberInputSchema,
  memberUpdateSchema,
  rateCardInputSchema,
  rateCardUpdateSchema,
  timeEntryUpdateSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import { assertCan } from "../lib/auth-context.js";
import * as rates from "../services/rate-card-service.js";
import * as absences from "../services/absence-service.js";
import * as members from "../services/allocation-service.js";
import * as hours from "../services/time-entry-service.js";
import * as alerts from "../services/alert-service.js";

type Id = { Params: { id: string } };
type Member = { Params: { id: string; memberId: string } };
type ByPerson = { Querystring: { personId?: string } };

export const rateCardRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<ByPerson>("/", (req) => rates.listRateCards(db, authOf(req), { personId: req.query.personId }));
    app.post("/", async (req, reply) => {
      const auth = authOf(req);
      assertCan(auth, "manageRateCards");
      return reply.status(201).send(await rates.createRateCard(db, auth, rateCardInputSchema.parse(req.body)));
    });
    app.patch<Id>("/:id", (req) => {
      const auth = authOf(req);
      assertCan(auth, "manageRateCards");
      return rates.updateRateCard(db, auth, req.params.id, rateCardUpdateSchema.parse(req.body));
    });
    app.delete<Id>("/:id", (req) => rates.archiveRateCard(db, authOf(req), req.params.id));
  };

export const absenceRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<ByPerson>("/", (req) => absences.listAbsences(db, authOf(req), { personId: req.query.personId }));
    app.post("/", async (req, reply) => {
      const auth = authOf(req);
      assertCan(auth, "manageAbsences");
      return reply.status(201).send(await absences.createAbsence(db, auth, absenceInputSchema.parse(req.body)));
    });
    app.delete<Id>("/:id", (req) => absences.archiveAbsence(db, authOf(req), req.params.id));
  };

/** Registrado com prefixo /api/projects. */
export const memberRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<Id>("/:id/members", (req) => members.listMembers(db, authOf(req), req.params.id));
    app.post<Id>("/:id/members", async (req, reply) => {
      const auth = authOf(req);
      assertCan(auth, "manageAllocations");
      const r = await members.addMember(db, auth, req.params.id, memberInputSchema.parse(req.body));
      return reply.status(201).send(r);
    });
    app.patch<Member>("/:id/members/:memberId", (req) => {
      const auth = authOf(req);
      assertCan(auth, "manageAllocations");
      return members.updateMember(db, auth, req.params.id, req.params.memberId, memberUpdateSchema.parse(req.body));
    });
    app.delete<Member>("/:id/members/:memberId", (req) =>
      members.archiveMember(db, authOf(req), req.params.id, req.params.memberId),
    );
  };

export const timeEntryRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Querystring: { projectId?: string } }>("/", (req) =>
      hours.listTimeEntries(db, authOf(req), { projectId: req.query.projectId }),
    );
    app.get<Id>("/:id", (req) => hours.getTimeEntry(db, authOf(req), req.params.id));
    app.post("/", async (req, reply) => {
      const r = await hours.createTimeEntry(db, authOf(req), req.body);
      return reply.status(201).send(r);
    });
    app.patch<Id>("/:id", (req) => hours.updateTimeEntry(db, authOf(req), req.params.id, timeEntryUpdateSchema.parse(req.body)));
    app.delete<Id>("/:id", (req) => hours.archiveTimeEntry(db, authOf(req), req.params.id));
  };

export const alertRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Querystring: { open?: string } }>("/", (req) =>
      alerts.listAlerts(db, authOf(req), { openOnly: req.query.open === "true" }),
    );
    // Fatia 9a (§8.2): reconhecer não fecha o alerta.
    app.post<{ Params: { id: string } }>("/:id/acknowledge", (req) => alerts.acknowledgeAlert(db, authOf(req), req.params.id));
  };
