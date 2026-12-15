// Fatia 11: Quadro Operacional (§6.2). Prefixo /api.
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  gutInputSchema,
  opsBoardInputSchema,
  opsBoardUpdateSchema,
  opsCardConvertSchema,
  opsCardInputSchema,
  opsCardMoveSchema,
  opsCardUpdateSchema,
  opsColumnInputSchema,
  opsColumnOrderSchema,
  opsColumnUpdateSchema,
  opsMemberInputSchema,
  OPS_BOARD_ROLES,
} from "@sprezza/shared";
import { authOf, type AppDeps } from "../app.js";
import * as boards from "../services/ops-board-service.js";
import * as cards from "../services/ops-card-service.js";

type Id = { Params: { id: string } };
type Member = { Params: { id: string; memberId: string } };

export const opsRoutes =
  ({ db }: AppDeps): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Querystring: { projectId?: string } }>("/ops-boards", (req) =>
      boards.listBoards(db, authOf(req), { projectId: z.string().uuid().optional().parse(req.query.projectId) }),
    );
    app.post("/ops-boards", async (req, reply) =>
      reply.status(201).send(await boards.createBoard(db, authOf(req), opsBoardInputSchema.parse(req.body))),
    );
    app.get<Id>("/ops-boards/:id", (req) => boards.getBoard(db, authOf(req), req.params.id));
    app.patch<Id>("/ops-boards/:id", (req) =>
      boards.updateBoard(db, authOf(req), req.params.id, opsBoardUpdateSchema.parse(req.body ?? {})),
    );
    app.delete<Id>("/ops-boards/:id", (req) => boards.archiveBoard(db, authOf(req), req.params.id));

    app.post<Id>("/ops-boards/:id/members", async (req, reply) =>
      reply.status(201).send(await boards.addMember(db, authOf(req), req.params.id, opsMemberInputSchema.parse(req.body))),
    );
    app.patch<Member>("/ops-boards/:id/members/:memberId", (req) =>
      boards.updateMember(
        db,
        authOf(req),
        req.params.id,
        req.params.memberId,
        z.object({ role: z.enum(OPS_BOARD_ROLES) }).parse(req.body).role,
      ),
    );
    app.delete<Member>("/ops-boards/:id/members/:memberId", (req) =>
      boards.removeMember(db, authOf(req), req.params.id, req.params.memberId),
    );

    app.post<Id>("/ops-boards/:id/columns", async (req, reply) =>
      reply.status(201).send(await boards.addColumn(db, authOf(req), req.params.id, opsColumnInputSchema.parse(req.body))),
    );
    app.post<Id>("/ops-boards/:id/columns/order", (req) =>
      boards.reorderColumns(db, authOf(req), req.params.id, opsColumnOrderSchema.parse(req.body).columnIds),
    );
    app.patch<Id>("/ops-columns/:id", (req) =>
      boards.updateColumn(db, authOf(req), req.params.id, opsColumnUpdateSchema.parse(req.body ?? {})),
    );
    app.delete<Id>("/ops-columns/:id", (req) => boards.archiveColumn(db, authOf(req), req.params.id));

    app.post<Id>("/ops-boards/:id/cards", async (req, reply) =>
      reply.status(201).send(await cards.createCard(db, authOf(req), req.params.id, opsCardInputSchema.parse(req.body))),
    );
    app.get<Id>("/ops-boards/:id/metrics", (req) => cards.getMetrics(db, authOf(req), req.params.id));
    app.patch<Id>("/ops-cards/:id", (req) =>
      cards.updateCard(db, authOf(req), req.params.id, opsCardUpdateSchema.parse(req.body ?? {})),
    );
    app.post<Id>("/ops-cards/:id/move", (req) =>
      cards.moveCard(db, authOf(req), req.params.id, opsCardMoveSchema.parse(req.body).columnId),
    );
    app.post<Id>("/ops-cards/:id/gut", (req) => cards.setCardGut(db, authOf(req), req.params.id, gutInputSchema.parse(req.body)));
    app.post<Id>("/ops-cards/:id/convert", async (req, reply) =>
      reply.status(201).send(await cards.convertCard(db, authOf(req), req.params.id, opsCardConvertSchema.parse(req.body))),
    );
    app.delete<Id>("/ops-cards/:id", (req) => cards.archiveCard(db, authOf(req), req.params.id));
  };
