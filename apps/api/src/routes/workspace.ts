// Pedido do Igor (14/12/2026): empresas do grupo (GRP), configuração do ambiente (CFG),
// perfil do usuário (USR-09) e as imagens (logo e foto). Prefixo /api.
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import {
  companyInputSchema,
  companyUpdateSchema,
  orgSettingsSchema,
  profileUpdateSchema,
  projectCompaniesSchema,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import { imageHeaders, type DecodedImage } from "../lib/image.js";
import * as companies from "../services/company-service.js";
import * as settings from "../services/settings-service.js";
import { getProfile, updateProfile, userAvatar } from "../services/user-service.js";
import { search } from "../services/search-service.js";

type Id = { Params: { id: string } };

function sendImage(reply: FastifyReply, img: DecodedImage | null) {
  if (!img) return reply.status(404).send({ code: "NOT_FOUND", message: "Imagem não encontrada.", missing: [] });
  return reply.headers(imageHeaders(img.mime)).send(img.bytes);
}

export const workspaceRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    // Empresas do grupo
    app.get("/companies", (req) => companies.listCompanies(db, authOf(req)));
    app.post("/companies", async (req, reply) => {
      const c = await companies.createCompany(db, authOf(req), companyInputSchema.parse(req.body));
      return reply.status(201).send(c);
    });
    app.patch<Id>("/companies/:id", (req) => companies.updateCompany(db, authOf(req), req.params.id, companyUpdateSchema.parse(req.body ?? {})));
    app.delete<Id>("/companies/:id", async (req, reply) => {
      await companies.archiveCompany(db, authOf(req), req.params.id);
      return reply.status(204).send();
    });
    app.get<Id>("/companies/:id/logo", async (req, reply) => sendImage(reply, await companies.companyLogo(db, authOf(req), req.params.id)));
    app.put<Id>("/projects/:id/companies", async (req, reply) => {
      await companies.setProjectCompanies(db, authOf(req), req.params.id, projectCompaniesSchema.parse(req.body));
      return reply.status(204).send();
    });

    // Configuração do ambiente e marca
    app.get("/settings", (req) => settings.getSettings(db, authOf(req)));
    app.patch("/settings", (req) => settings.updateSettings(db, authOf(req), orgSettingsSchema.parse(req.body ?? {})));
    app.get("/branding", { config: { allowPendingPassword: true } }, (req) => settings.getBranding(db, authOf(req)));
    app.get("/branding/logo", { config: { allowPendingPassword: true } }, async (req, reply) =>
      sendImage(reply, await settings.orgLogo(db, authOf(req))),
    );

    // Busca global: só o que a pessoa já vê.
    app.get<{ Querystring: { q?: string } }>("/search", (req) => search(db, authOf(req), String(req.query.q ?? "").slice(0, 80)));

    // Perfil do próprio usuário e fotos
    app.get("/me/profile", (req) => getProfile(db, authOf(req)));
    app.patch("/me/profile", (req) => updateProfile(db, authOf(req), profileUpdateSchema.parse(req.body ?? {})));
    app.get<Id>("/avatars/:id", async (req, reply) => sendImage(reply, await userAvatar(db, authOf(req), req.params.id)));
  };
