import type { FastifyPluginAsync } from "fastify";
import { createUserSchema, resetPasswordSchema, updateRoleSchema } from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as users from "../services/user-service.js";
import { assertCan } from "../lib/auth-context.js";

type IdParams = { Params: { id: string } };

export const userRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // NUC-01: tudo aqui é do Administrador; checado antes de validar o corpo.
    app.addHook("preHandler", async (req) => assertCan(authOf(req), "manageUsers"));
    app.get("/", (req) => users.listUsers(db, authOf(req)));
    app.post("/", async (req, reply) => {
      const u = await users.createUser(db, authOf(req), createUserSchema.parse(req.body));
      return reply.status(201).send(u);
    });
    app.get<IdParams>("/:id", (req) => users.getUserById(db, authOf(req), req.params.id));
    app.get<IdParams>("/:id/history", (req) => users.userHistory(db, authOf(req), req.params.id));
    app.patch<IdParams>("/:id/role", (req) => {
      const b = updateRoleSchema.parse(req.body);
      return users.changeRole(db, authOf(req), req.params.id, b.globalRole, b.companyScopeId ?? null);
    });
    app.post<IdParams>("/:id/deactivate", (req) => users.deactivate(db, authOf(req), req.params.id));
    app.post<IdParams>("/:id/reactivate", (req) => users.reactivate(db, authOf(req), req.params.id));
    app.post<IdParams>("/:id/reset-password", (req) =>
      users.resetPassword(db, authOf(req), req.params.id, resetPasswordSchema.parse(req.body).temporaryPassword),
    );
    app.post<IdParams>("/:id/revoke-sessions", async (req) => {
      await users.revokeSessions(db, authOf(req), req.params.id);
      return { revoked: true };
    });
  };
