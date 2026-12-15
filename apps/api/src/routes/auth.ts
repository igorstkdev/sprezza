import type { FastifyPluginAsync } from "fastify";
import { CAPABILITIES, can, changePasswordSchema, loginSchema, preferencesSchema, SESSION_HOURS, type Capability } from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import { SESSION_COOKIE } from "../lib/session.js";
import { changePassword, login, logout } from "../services/auth-service.js";
import { me, updatePreferences } from "../services/user-service.js";

export const authRoutes =
  ({ db, cookieSecure, accessLog }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    const pending = { config: { allowPendingPassword: true } };
    // INS-02: sair e trocar a senha continuam sem licença válida.
    const pendingExempt = { config: { allowPendingPassword: true, licenseExempt: true } };

    app.post("/auth/login", { config: { public: true } }, async (req, reply) => {
      const input = loginSchema.parse(req.body);
      try {
        const r = await login(db, input, {
          ip: req.ip,
          userAgent: req.headers["user-agent"] ?? null,
          onLocked: (until) =>
            accessLog.info({ event: "login_locked", username: input.username, ip: req.ip, until: until.toISOString() }),
        });
        // Log de acesso, separado da auditoria funcional (§11.3).
        accessLog.info({ event: "login_ok", userId: r.userId, ip: req.ip });
        reply.setCookie(SESSION_COOKIE, r.token, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: cookieSecure,
          maxAge: SESSION_HOURS * 3600,
        });
        const user = await me(db, {
          sessionId: "",
          userId: r.userId,
          orgId: r.orgId,
          personId: "",
          role: "viewer",
          mustChangePassword: false,
          ip: req.ip,
        });
        return { user };
      } catch (e) {
        accessLog.info({ event: "login_fail", username: input.username, ip: req.ip });
        throw e;
      }
    });

    app.post("/auth/logout", pendingExempt, async (req, reply) => {
      const auth = authOf(req);
      await logout(db, auth);
      accessLog.info({ event: "logout", userId: auth.userId, ip: req.ip });
      reply.clearCookie(SESSION_COOKIE, { path: "/" });
      return reply.status(204).send();
    });

    app.get("/auth/me", pending, async (req) => {
      const auth = authOf(req);
      // GRP-04: o PMO de empresa não tem as capacidades que valem para o grupo inteiro.
      const groupWide: Capability[] = ["managePolicy", "manageRateCards", "manageSimpleStatuses", "managePortfolio", "manageCompanies"];
      const capabilities = (Object.keys(CAPABILITIES) as Capability[]).filter(
        (c) => can(auth.role, c) && !(auth.companyScope && groupWide.includes(c)),
      );
      return { user: await me(db, auth), capabilities };
    });

    app.post("/auth/change-password", pendingExempt, async (req, reply) => {
      const input = changePasswordSchema.parse(req.body);
      const auth = authOf(req);
      await changePassword(db, auth, input, {
        onLocked: (until) =>
          accessLog.info({ event: "change_password_locked", userId: auth.userId, ip: req.ip, until: until.toISOString() }),
      });
      return reply.status(204).send();
    });

    app.patch("/me/preferences", pending, async (req) => {
      return updatePreferences(db, authOf(req), preferencesSchema.parse(req.body));
    });
  };
