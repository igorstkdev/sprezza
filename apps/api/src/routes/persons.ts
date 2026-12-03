import type { FastifyPluginAsync } from "fastify";
import { personInputSchema } from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as persons from "../services/person-service.js";
import { assertCan } from "../lib/auth-context.js";

type IdParams = { Params: { id: string } };

export const personRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get("/", (req) => persons.listPersons(db, authOf(req)));
    app.get<IdParams>("/:id", (req) => persons.getPerson(db, authOf(req), req.params.id));
    app.post("/", async (req, reply) => {
      // Permissão antes da validação: quem não pode, recebe 403 (NUC-01).
      const auth = authOf(req);
      assertCan(auth, "managePersons");
      const p = await persons.createPerson(db, auth, personInputSchema.parse(req.body));
      return reply.status(201).send(p);
    });
    app.patch<IdParams>("/:id", (req) => {
      const auth = authOf(req);
      assertCan(auth, "managePersons");
      return persons.updatePerson(db, auth, req.params.id, personInputSchema.partial().parse(req.body));
    });
    app.delete<IdParams>("/:id", (req) => persons.archivePerson(db, authOf(req), req.params.id));
  };
