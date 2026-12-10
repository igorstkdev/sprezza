// Fatia 10: notificações do usuário, preferências (AUT-05), automações e
// lembretes do projeto (AUT-01 a 04) e o SMTP da organização (só Admin).
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  automationInputSchema,
  automationUpdateSchema,
  notificationPrefSchema,
  remindersSchema,
  smtpInputSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as automations from "../services/automation-service.js";
import * as mail from "../services/mail-service.js";
import * as notifications from "../services/notification-service.js";

type Id = { Params: { id: string } };
type AutomationP = { Params: { id: string; automationId: string } };

const listQuery = z.object({ unread: z.enum(["0", "1"]).optional() });

export const notificationRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/notifications", (req) =>
      notifications.listMine(db, authOf(req), { unreadOnly: listQuery.parse(req.query).unread === "1" }),
    );
    app.get("/notifications/unread-count", (req) => notifications.unreadCount(db, authOf(req)));
    app.post<Id>("/notifications/:id/read", (req) => notifications.markRead(db, authOf(req), z.string().uuid().parse(req.params.id)));
    app.post("/notifications/read-all", (req) => notifications.markAllRead(db, authOf(req)));
    app.get("/me/notification-prefs", (req) => notifications.getPrefs(db, authOf(req)));
    app.put("/me/notification-prefs", (req) => notifications.setPref(db, authOf(req), notificationPrefSchema.parse(req.body)));
  };

export const automationRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<Id>("/:id/automations", (req) => automations.listAutomations(db, authOf(req), req.params.id));
    app.post<Id>("/:id/automations", async (req, reply) => {
      const out = await automations.createAutomation(db, authOf(req), req.params.id, automationInputSchema.parse(req.body));
      return reply.status(201).send(out);
    });
    app.patch<AutomationP>("/:id/automations/:automationId", (req) =>
      automations.updateAutomation(db, authOf(req), req.params.id, req.params.automationId, automationUpdateSchema.parse(req.body)),
    );
    app.delete<AutomationP>("/:id/automations/:automationId", (req) =>
      automations.archiveAutomation(db, authOf(req), req.params.id, req.params.automationId),
    );
    app.get<Id>("/:id/reminders", (req) => automations.getReminders(db, authOf(req), req.params.id));
    app.put<Id>("/:id/reminders", (req) => automations.setReminders(db, authOf(req), req.params.id, remindersSchema.parse(req.body)));
  };

export const smtpRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/", (req) => mail.getSmtp(db, authOf(req)));
    app.put("/", (req) => mail.saveSmtp(db, authOf(req), smtpInputSchema.parse(req.body)));
    app.post("/test", (req) => mail.sendTestMail(db, authOf(req)));
  };
