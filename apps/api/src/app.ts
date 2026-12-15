import path from "node:path";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { ZodError } from "zod";
import { sql } from "drizzle-orm";
import { createDb, withTx, type Db } from "./db/client.js";
import { RuleError } from "./lib/errors.js";
import { SESSION_COOKIE } from "./lib/session.js";
import { dbCtx, type AuthCtx } from "./lib/auth-context.js";
import { createAccessLog, type AccessLog } from "./lib/access-log.js";
import { FileStore } from "./lib/file-store.js";
import { resolveSession } from "./services/auth-service.js";
import { authRoutes } from "./routes/auth.js";
import { workspaceRoutes } from "./routes/workspace.js";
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
import { opsRoutes } from "./routes/ops.js";
import { dashboardRoutes, portfolioRoutes, programRoutes, projectProgramRoutes } from "./routes/portfolio.js";
import { healthRoutes, policyRoutes } from "./routes/health.js";
import { recordBlockedAttempt } from "./services/adherence-service.js";
import { refreshHealth } from "./services/health-service.js";
import { scheduleDailySweep } from "./services/sweep-service.js";
import { processAutomationEvents } from "./services/automation-service.js";
import { evaluateApprovals } from "./services/approval-signals.js";
import { scheduleMailQueue } from "./services/mail-service.js";
import { orgToday } from "./services/simple-rules-service.js";
import { assertWritable, checkAllLicenses, configureLicenseKeys } from "./services/license-service.js";
import { serverLicenseKeys } from "./lib/license-keys.js";
import { adminRoutes } from "./routes/admin.js";
import { BackupService, scheduleBackups, type BackupConfig } from "./services/backup-service.js";
import { automationRoutes, notificationRoutes, smtpRoutes } from "./routes/notifications.js";

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthCtx | null;
  }
  interface FastifyContextConfig {
    /** Rota acessível sem login. */
    public?: boolean;
    /** Rota acessível com senha provisória ainda não trocada. */
    allowPendingPassword?: boolean;
    /** INS-02: escrita permitida mesmo sem licença válida (sair, trocar senha, instalar licença). */
    licenseExempt?: boolean;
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
  /** Chaves públicas que conferem a licença (INS-03). Padrão: as do servidor. */
  licensePublicKeys?: string[];
  /** Backup da instalação (§11.2); sem ele, as rotas de backup respondem 503. */
  backup?: BackupConfig;
  /** Liga o backup automático diário (INS-06). */
  autoBackup?: boolean;
  /** Pasta do web compilado: a API serve a interface na mesma porta. */
  webDist?: string;
  /** HTTPS com o certificado gerado na instalação (§11.3). */
  https?: { pfx: Buffer; passphrase: string };
}

export interface AppDeps {
  db: Db;
  cookieSecure: boolean;
  accessLog: AccessLog;
  files: FileStore;
  backup: BackupService;
}

/** Usuário autenticado da requisição (as rotas privadas já passaram pelo hook). */
export function authOf(req: FastifyRequest): AuthCtx {
  if (!req.auth) throw new RuleError(401, "AUTH", "Faça login para continuar.", ["Sessão ativa"]);
  return req.auth;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Códigos de recusa que não são regra de método (§8.4 conta só regra). */
const NOT_A_RULE = new Set(["AUTH", "NOT_FOUND", "VALIDATION", "NUC-01", "USR-05"]);

/** Projeto da rota /api/projects/:id/... ou do corpo de /api/time-entries, quando houver. */
function projectIdOf(req: FastifyRequest): string | null {
  let id: unknown = null;
  if (req.url.startsWith("/api/projects/")) id = (req.params as { id?: unknown } | undefined)?.id;
  else if (req.url.startsWith("/api/time-entries")) id = (req.body as { projectId?: unknown } | undefined)?.projectId;
  return typeof id === "string" && UUID.test(id) ? id : null;
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  // Sem proxy reverso na instalação local: o IP vem da conexão, não de X-Forwarded-For.
  // §11.3: HTTPS direto com o certificado da instalação, sem proxy reverso.
  const app = (opts.https
    ? Fastify({ logger: opts.logger ?? true, trustProxy: false, https: opts.https })
    : Fastify({ logger: opts.logger ?? true, trustProxy: false })) as unknown as FastifyInstance;
  configureLicenseKeys(opts.licensePublicKeys ?? serverLicenseKeys());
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

  const backup = new BackupService(opts.backup ?? null);
  // INS-05: durante a restauração o servidor não atende (o banco está sendo trocado).
  app.addHook("onRequest", async (req, reply) => {
    if (backup.maintenance && req.url !== "/api/health") {
      return reply.status(503).send({
        code: "INS-05",
        message: "O Sprezza está restaurando um backup. Tente de novo em alguns minutos.",
        missing: ["Fim da restauração"],
      });
    }
  });

  // Sessão → usuário → organização; bloqueia tudo que não for público.
  app.addHook("preHandler", async (req) => {
    // Arquivos da interface (instalação): públicos; os dados ficam todos em /api.
    if (opts.webDist && !req.url.startsWith("/api/")) return;
    const config = req.routeOptions.config;
    const token = req.cookies[SESSION_COOKIE];
    req.auth = token ? await resolveSession(db, token, req.ip) : null;
    if (config.public) return;
    if (!req.auth) throw new RuleError(401, "AUTH", "Faça login para continuar.", ["Sessão ativa"]);
    if (req.auth.mustChangePassword && !config.allowPendingPassword) {
      throw new RuleError(403, "AUTH", "Troque a senha provisória para continuar.", ["Trocar a senha provisória"]);
    }
    // INS-02: sem licença válida, nenhuma escrita (o sistema fica somente leitura).
    if (req.method !== "GET" && req.method !== "HEAD" && !config.licenseExempt) {
      const auth = req.auth;
      await withTx(db, dbCtx(auth), assertWritable);
    }
  });

  app.setErrorHandler(async (err, req, reply) => {
    if (err instanceof RuleError) {
      // §8.4: recusa de regra (422 com código de regra) num projeto entra no Índice de Aderência.
      const projectId = projectIdOf(req);
      if (req.auth && projectId && err.status === 422 && !NOT_A_RULE.has(err.code)) {
        await recordBlockedAttempt(db, req.auth, projectId, err.code).catch((e: unknown) =>
          req.log.warn({ err: e }, "Não foi possível registrar a tentativa bloqueada"),
        );
      }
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

  // §8.1: depois de toda escrita bem-sucedida num projeto, a saúde é recalculada
  // (risco, issue, impedimento, sprint, avanço, horas, despesa, CR...).
  app.addHook("onSend", async (req, reply, payload) => {
    if (req.method === "GET" || reply.statusCode >= 300 || !req.auth) return payload;
    let projectId = projectIdOf(req);
    if (!projectId && req.url.startsWith("/api/time-entries") && typeof payload === "string") {
      try {
        projectId = (JSON.parse(payload) as { projectId?: unknown }).projectId as string | undefined ?? null;
      } catch {
        projectId = null;
      }
    }
    const auth = req.auth;
    // Fatia 10: o motor de automações consome os eventos que a escrita gerou
    // (cada automação na sua transação, com as permissões de quem a configurou).
    await processAutomationEvents(db, auth.orgId).catch((e: unknown) =>
      req.log.warn({ err: e }, "Não foi possível processar as automações"),
    );
    if (projectId && UUID.test(projectId)) {
      await withTx(db, dbCtx(auth), async (tx) => {
        await refreshHealth(tx, projectId);
        // §9.2: CR e gate aguardando aprovação (AUT-05: não silenciáveis).
        await evaluateApprovals(tx, projectId, await orgToday(tx));
      }).catch((e: unknown) => req.log.warn({ err: e }, "Não foi possível recalcular a saúde do projeto"));
    }
    return payload;
  });

  const deps: AppDeps = { db, cookieSecure: opts.cookieSecure, accessLog: createAccessLog(opts.accessLogPath),
    files: new FileStore(opts.filesDir ?? "data/files"),
    backup,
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
  await app.register(healthRoutes(deps), { prefix: "/api/projects" });
  await app.register(policyRoutes(deps), { prefix: "/api/policy" });
  await app.register(portfolioRoutes(deps), { prefix: "/api/portfolios" });
  await app.register(programRoutes(deps), { prefix: "/api/programs" });
  await app.register(dashboardRoutes(deps), { prefix: "/api/portfolio" });
  await app.register(projectProgramRoutes(deps), { prefix: "/api/projects" });
  await app.register(notificationRoutes(deps), { prefix: "/api" });
  await app.register(automationRoutes(deps), { prefix: "/api/projects" });
  await app.register(smtpRoutes(deps), { prefix: "/api/admin/smtp" });
  await app.register(opsRoutes(deps), { prefix: "/api" });
  await app.register(adminRoutes(deps), { prefix: "/api" });
  await app.register(workspaceRoutes(deps), { prefix: "/api" });
  if (opts.webDist) {
    // Instalação: a interface compilada sai da mesma porta; rota desconhecida
    // fora de /api devolve o index.html (o roteamento é do navegador).
    await app.register(fastifyStatic, { root: path.resolve(opts.webDist), wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !req.url.startsWith("/api/")) return reply.sendFile("index.html");
      return reply.status(404).send({ code: "NOT_FOUND", message: "Rota não encontrada.", missing: [] });
    });
  }
  if (opts.autoBackup && opts.backup) {
    const stopBackups = scheduleBackups(backup, app.log);
    app.addHook("onClose", async () => stopBackups());
  }
  if (opts.dailySweep) {
    // §13: a licença é validada na inicialização (e a cada escrita, INS-02).
    await checkAllLicenses(db, app.log).catch((e: unknown) => app.log.warn({ err: e }, "Não foi possível conferir as licenças"));
    const stop = scheduleDailySweep(db, app.log);
    const stopMail = scheduleMailQueue(db, app.log);
    app.addHook("onClose", async () => {
      stop();
      stopMail();
    });
  }
  return app;
}
