import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { ZodError } from "zod";
import { sql } from "drizzle-orm";
import { createDb, type Db } from "./db/client.js";
import { RuleError } from "./lib/errors.js";
import { SESSION_COOKIE } from "./lib/session.js";
import type { AuthCtx } from "./lib/auth-context.js";
import { createAccessLog, type AccessLog } from "./lib/access-log.js";
import { FileStore } from "./lib/file-store.js";
import { resolveSession } from "./services/auth-service.js";
import { authRoutes } from "./routes/auth.js";
import { userRoutes } from "./routes/users.js";
import { personRoutes } from "./routes/persons.js";
import { projectRoutes } from "./routes/projects.js";
import { correctionRoutes } from "./routes/corrections.js";
import { auditRoutes } from "./routes/audit.js";
import { absenceRoutes, alertRoutes, memberRoutes, rateCardRoutes, timeEntryRoutes } from "./routes/slice2.js";
import { simpleProjectRoutes, simpleStatusRoutes } from "./routes/simple.js";
import { traditionalRoutes } from "./routes/traditional.js";
import { traditionalExecutionRoutes } from "./routes/traditional-execution.js";
import { traditionalClosingRoutes } from "./routes/traditional-closing.js";
import { governanceRoutes } from "./routes/governance.js";
import { documentRoutes } from "./routes/documents.js";
import { scrumRoutes } from "./routes/scrum.js";
import { scheduleDailySweep } from "./services/sweep-service.js";

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthCtx | null;
  }
  interface FastifyContextConfig {
    /** Rota acessível sem login. */
    public?: boolean;
    /** Rota acessível com senha provisória ainda não trocada. */
    allowPendingPassword?: boolean;
  }
}

export interface AppOptions {
  databaseUrl: string;
  cookieSecure: boolean;
  webOrigin?: string;
  logger?: boolean;
  /** Arquivo do log de acesso; sem ele, não grava (testes). */
  accessLogPath?: string;
  /** Agenda a varredura diária (SIM-03, SIM-04). Desligada nos testes. */
  dailySweep?: boolean;
  /** Pasta dos anexos (documentos, FER-05). Padrão: data/files. */
  filesDir?: string;
}

export interface AppDeps {
  db: Db;
  cookieSecure: boolean;
  accessLog: AccessLog;
  files: FileStore;
}

/** Usuário autenticado da requisição (as rotas privadas já passaram pelo hook). */
export function authOf(req: FastifyRequest): AuthCtx {
  if (!req.auth) throw new RuleError(401, "AUTH", "Faça login para continuar.", ["Sessão ativa"]);
  return req.auth;
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  // Sem proxy reverso na instalação local: o IP vem da conexão, não de X-Forwarded-For.
  const app = Fastify({ logger: opts.logger ?? true, trustProxy: false });
  const { pool, db } = createDb(opts.databaseUrl);
  app.addHook("onClose", async () => {
    await pool.end();
  });

  // Partições mensais da auditoria para os próximos meses.
  await db.execute(sql`select audit_ensure_partitions(3)`).catch((e: unknown) => {
    app.log.warn({ err: e }, "Não foi possível criar partições de auditoria");
  });

  await app.register(cookie);
  // Acima do limite o arquivo chega truncado e o FileStore recusa com a explicação (FER-05, 50 MB).
  await app.register(multipart, { throwFileSizeLimit: false });
  if (opts.webOrigin) await app.register(cors, { origin: opts.webOrigin, credentials: true });

  app.decorateRequest("auth", null);

  // Sessão → usuário → organização; bloqueia tudo que não for público.
  app.addHook("preHandler", async (req) => {
    const config = req.routeOptions.config;
    const token = req.cookies[SESSION_COOKIE];
    req.auth = token ? await resolveSession(db, token, req.ip) : null;
    if (config.public) return;
    if (!req.auth) throw new RuleError(401, "AUTH", "Faça login para continuar.", ["Sessão ativa"]);
    if (req.auth.mustChangePassword && !config.allowPendingPassword) {
      throw new RuleError(403, "AUTH", "Troque a senha provisória para continuar.", ["Trocar a senha provisória"]);
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof RuleError) {
      return reply.status(err.status).send(err.toBody());
    }
    if (err instanceof ZodError) {
      return reply.status(422).send({
        code: "VALIDATION",
        message: "Dados inválidos.",
        missing: err.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)),
      });
    }
    // O Drizzle pode embrulhar o erro do Postgres em `cause`.
    const pgErr = ((err as { cause?: { code?: string } }).cause?.code ? (err as { cause: object }).cause : err) as {
      code?: string;
      constraint?: string;
    };
    const pgCode = pgErr.code;
    if (pgCode === "23P01") {
      // Exclusion constraint: hoje só rate_card_no_overlap (vigências).
      return reply.status(409).send({
        code: "VALIDATION",
        message: "A vigência se sobrepõe a outra já cadastrada.",
        missing: ["Vigência sem sobreposição com outro valor/hora"],
      });
    }
    if (pgCode === "23505") {
      const UNIQUE: Record<string, string> = {
        project_org_code_uq: "Código do projeto ainda não usado na organização",
        simple_task_status_name_uq: "Nome de status ainda não usado",
        person_org_email_uq: "E-mail ainda não usado por outra pessoa",
        app_user_username_uq: "Nome de usuário ainda não usado",
      };
      const hint = (pgErr.constraint && UNIQUE[pgErr.constraint]) || "Valor ainda não usado em outro registro";
      return reply.status(409).send({ code: "VALIDATION", message: "Já existe um registro com estes dados.", missing: [hint] });
    }
    if (pgCode && ["22P02", "22007", "22008", "22003", "23502", "23503", "23514"].includes(pgCode)) {
      // Valor com tipo ou formato inválido (uuid, data, número, referência).
      return reply.status(422).send({ code: "VALIDATION", message: "Valor inválido.", missing: [(err as Error).message] });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.status(status).send({ code: "VALIDATION", message: (err as Error).message, missing: [] });
    }
    req.log.error({ err }, "Erro interno");
    return reply.status(500).send({ code: "VALIDATION", message: "Erro interno. Tente de novo.", missing: [] });
  });

  const deps: AppDeps = { db, cookieSecure: opts.cookieSecure, accessLog: createAccessLog(opts.accessLogPath),
    files: new FileStore(opts.filesDir ?? "data/files"),
  };
  app.get("/api/health", { config: { public: true } }, async () => ({ ok: true }));
  await app.register(authRoutes(deps), { prefix: "/api" });
  await app.register(userRoutes(deps), { prefix: "/api/users" });
  await app.register(personRoutes(deps), { prefix: "/api/persons" });
  await app.register(projectRoutes(deps), { prefix: "/api/projects" });
  await app.register(correctionRoutes(deps), { prefix: "/api/corrections" });
  await app.register(auditRoutes(deps), { prefix: "/api/audit" });
  await app.register(memberRoutes(deps), { prefix: "/api/projects" });
  await app.register(rateCardRoutes(deps), { prefix: "/api/rate-cards" });
  await app.register(absenceRoutes(deps), { prefix: "/api/absences" });
  await app.register(timeEntryRoutes(deps), { prefix: "/api/time-entries" });
  await app.register(alertRoutes(deps), { prefix: "/api/alerts" });
  await app.register(simpleProjectRoutes(deps), { prefix: "/api/projects" });
  await app.register(traditionalRoutes(deps), { prefix: "/api/projects" });
  await app.register(traditionalExecutionRoutes(deps), { prefix: "/api/projects" });
  await app.register(traditionalClosingRoutes(deps), { prefix: "/api/projects" });
  await app.register(scrumRoutes(deps), { prefix: "/api/projects" });
  await app.register(governanceRoutes(deps), { prefix: "/api/projects" });
  await app.register(documentRoutes(deps), { prefix: "/api/projects" });
  await app.register(simpleStatusRoutes(deps), { prefix: "/api/simple-statuses" });
  if (opts.dailySweep) {
    const stop = scheduleDailySweep(db, app.log);
    app.addHook("onClose", async () => stop());
  }
  return app;
}
