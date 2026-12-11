// Fatia 12: licença e backup (§11.2). Só o Administrador (INS-04), salvo a
// faixa da licença, que todo usuário logado lê.
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { authOf, type AppDeps } from "../app.js";
import { RuleError } from "../lib/errors.js";
import { getLicense, installLicense, licenseBanner } from "../services/license-service.js";
import { backupSettingsSchema, createBackup, listBackups, restoreBackup, updateBackupSettings } from "../services/backup-service.js";
import { me } from "../services/user-service.js";

const licenseBody = z.object({ license: z.string().min(1).max(20_000) });
const restoreBody = z.object({ confirm: z.string().optional() });

export const adminRoutes =
  ({ db, backup }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/license", (req) => getLicense(db, authOf(req)));
    app.get("/license/banner", { config: { allowPendingPassword: true } }, (req) => licenseBanner(db, authOf(req)));

    // INS-02: instalar a licença é a saída do somente leitura. Aceita JSON
    // { license: "<conteúdo do .lic>" } ou o arquivo em multipart.
    app.post("/license", { config: { licenseExempt: true } }, async (req) => {
      let text: string;
      if (req.isMultipart()) {
        const file = await req.file();
        if (!file) throw new RuleError(422, "INS-03", "Envie o arquivo de licença.", ["Arquivo .lic"]);
        text = (await file.toBuffer()).toString("utf8");
      } else {
        text = licenseBody.parse(req.body).license;
      }
      return installLicense(db, authOf(req), text);
    });

    app.get("/backups", (req) => listBackups(backup, authOf(req)));
    app.post("/backups", async (req) => {
      const auth = authOf(req);
      return createBackup(backup, auth, (await me(db, auth)).username);
    });
    app.patch("/backups/settings", (req) => updateBackupSettings(backup, authOf(req), backupSettingsSchema.parse(req.body)));
    app.post<{ Params: { name: string } }>("/backups/:name/restore", async (req) => {
      const auth = authOf(req);
      const { confirm } = restoreBody.parse(req.body ?? {});
      return restoreBackup(backup, auth, (await me(db, auth)).username, req.params.name, confirm);
    });
  };
