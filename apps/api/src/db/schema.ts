// Schema Drizzle do núcleo (docs/spec/13-modelo-de-dados.md, seções Núcleo e
// Portfólio/Projetos). Tabelas em inglês, snake_case.
//
// Fora do Drizzle Kit (migrações SQL próprias em db/migrations):
//   - audit_log (particionado por mês) e seus triggers;
//   - RLS, triggers de colunas padrão, funções de autenticação, grants.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import {
  ABSENCE_REASONS,
  ALERT_SEVERITIES,
  AUDIT_ACTIONS,
  BACKLOG_ITEM_KINDS,
  BACKLOG_ITEM_STATUSES,
  GUT_DB_ENTITIES,
  OPS_BOARD_ROLES,
  OPS_CARD_PRIORITIES,
  DOCUMENT_LINK_TYPES,
  GATE_CODES,
  GATE_STATUSES,
  ISHIKAWA_STATUSES,
  PRODUCT_GOAL_STATUSES,
  RETRO_ACTION_STATUSES,
  SPRINT_EVENT_KINDS,
  SPRINT_ITEM_OUTCOMES,
  SPRINT_STATES,
  CR_STATUSES,
  CUSTOM_FIELD_ENTITIES,
  CUSTOM_FIELD_TYPES,
  DENSITIES,
  DEPENDENCY_TYPES,
  EXPENSE_CATEGORIES,
  GLOBAL_ROLES,
  ISSUE_KINDS,
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  RACI_LETTERS,
  RISK_STATUSES,
  RISK_STRATEGIES,
  HEALTH_LEVELS,
  HOLIDAY_SOURCES,
  PROJECT_PHASES,
  PROJECT_ROLES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  TASK_KINDS,
  TASK_STATUSES,
  THEMES,
  WBS_EXECUTION_MODES,
  WBS_KINDS,
  NOTIFICATION_CHANNELS,
  AUTOMATION_RUN_STATUSES,
} from "@sprezza/shared";

// ---------- enums ----------
export const globalRoleEnum = pgEnum("global_role", GLOBAL_ROLES);
export const themeEnum = pgEnum("theme", THEMES);
export const densityEnum = pgEnum("density", DENSITIES);
export const auditActionEnum = pgEnum("audit_action", AUDIT_ACTIONS);
export const holidaySourceEnum = pgEnum("holiday_source", HOLIDAY_SOURCES);
export const absenceReasonEnum = pgEnum("absence_reason", ABSENCE_REASONS);
export const customFieldEntityEnum = pgEnum("custom_field_entity", CUSTOM_FIELD_ENTITIES);
export const customFieldTypeEnum = pgEnum("custom_field_type", CUSTOM_FIELD_TYPES);
export const projectTypeEnum = pgEnum("project_type", PROJECT_TYPES);
export const projectStatusEnum = pgEnum("project_status", PROJECT_STATUSES);
export const projectPhaseEnum = pgEnum("project_phase", PROJECT_PHASES);
export const projectRoleEnum = pgEnum("project_role", PROJECT_ROLES);
export const alertSeverityEnum = pgEnum("alert_severity", ALERT_SEVERITIES);
export const taskStatusEnum = pgEnum("task_status", TASK_STATUSES);
export const taskKindEnum = pgEnum("task_kind", TASK_KINDS);
export const dependencyTypeEnum = pgEnum("dependency_type", DEPENDENCY_TYPES);
export const healthLevelEnum = pgEnum("health_level", HEALTH_LEVELS);
export const wbsKindEnum = pgEnum("wbs_kind", WBS_KINDS);
export const wbsExecutionModeEnum = pgEnum("wbs_execution_mode", WBS_EXECUTION_MODES);

// ---------- colunas padrão ----------
const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

/** org_id vem do contexto da transação (SET LOCAL app.org_id). */
const orgIdColumn = () =>
  uuid("org_id")
    .notNull()
    .default(sql`app_org_id()`)
    .references(() => organization.id);

const audited = () => ({
  createdAt: tstz("created_at").notNull().defaultNow(),
  createdBy: uuid("created_by"),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
  archivedAt: tstz("archived_at"),
});

const standard = () => ({
  id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
  orgId: orgIdColumn(),
  ...audited(),
});

// ---------- núcleo ----------
export const organization = pgTable("organization", {
  id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("America/Sao_Paulo"),
  settings: jsonb("settings").notNull().default({}),
  ...audited(),
});

export const orgPolicy = pgTable("org_policy", {
  orgId: uuid("org_id")
    .primaryKey()
    .default(sql`app_org_id()`)
    .references(() => organization.id),
  criticalRiskScore: integer("critical_risk_score").notNull().default(15),
  staleTaskDays: integer("stale_task_days").notNull().default(5),
  crSponsorThreshold: numeric("cr_sponsor_threshold", { precision: 14, scale: 2 }),
  hoursMandatory: boolean("hours_mandatory").notNull().default(false),
  wipEnforced: boolean("wip_enforced").notNull().default(false),
  adherenceWeights: jsonb("adherence_weights").notNull().default({}),
  ...audited(),
});

export const workCalendar = pgTable("work_calendar", {
  orgId: uuid("org_id")
    .primaryKey()
    .default(sql`app_org_id()`)
    .references(() => organization.id),
  workdays: smallint("workdays")
    .array()
    .notNull()
    .default(sql`'{1,2,3,4,5}'::smallint[]`),
  hoursPerDay: numeric("hours_per_day", { precision: 4, scale: 2 }).notNull().default("8"),
  ...audited(),
});

export const holiday = pgTable(
  "holiday",
  {
    ...standard(),
    date: date("date").notNull(),
    name: text("name").notNull(),
    source: holidaySourceEnum("source").notNull().default("manual"),
  },
  (t) => [unique("holiday_org_date_uq").on(t.orgId, t.date)],
);

/**
 * Empresa do grupo (pedido do Igor, 14/12/2026; GRP-01 a 05). Uma instalação é o
 * grupo; pessoas, projetos e quadros podem pertencer a uma empresa dele.
 */
export const company = pgTable(
  "company",
  {
    ...standard(),
    name: text("name").notNull(),
    shortName: text("short_name").notNull(),
    /** CFG-02: data URL (PNG, JPG, WEBP ou SVG até 512 KB). */
    logo: text("logo"),
  },
  (t) => [unique("company_org_short_uq").on(t.orgId, t.shortName)],
);

export const person = pgTable(
  "person",
  {
    ...standard(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    jobTitle: text("job_title"),
    department: text("department"),
    /** USR-09: telefone editado pelo próprio usuário (ou por quem mantém Pessoas). */
    phone: text("phone"),
    /** Empresa do grupo a que a pessoa pertence (null = do grupo). */
    companyId: uuid("company_id").references(() => company.id),
    hoursPerWeek: numeric("hours_per_week", { precision: 5, scale: 2 }).notNull().default("40"),
    active: boolean("active").notNull().default(true),
  },
  (t) => [unique("person_org_email_uq").on(t.orgId, t.email)],
);

export const appUser = pgTable("app_user", {
  ...standard(),
  personId: uuid("person_id")
    .notNull()
    .unique("app_user_person_uq")
    .references(() => person.id),
  username: text("username").notNull().unique("app_user_username_uq"),
  passwordHash: text("password_hash").notNull(),
  globalRole: globalRoleEnum("global_role").notNull(),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: tstz("locked_until"),
  lastLoginAt: tstz("last_login_at"),
  active: boolean("active").notNull().default(true),
  theme: themeEnum("theme").notNull().default("system"),
  density: densityEnum("density").notNull().default("compact"),
  /** GRP-01: abrangência do PMO (null = o grupo inteiro). */
  companyScopeId: uuid("company_scope_id").references(() => company.id),
  /** USR-09: foto (data URL, PNG/JPG/WEBP até 256 KB), apresentação e página inicial. */
  avatar: text("avatar"),
  bio: text("bio"),
  homePage: text("home_page"),
});

/** Sessão de login. Não é tabela de negócio: sem auditoria funcional. */
export const userSession = pgTable(
  "user_session",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id),
    tokenHash: text("token_hash").notNull().unique("user_session_token_uq"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    expiresAt: tstz("expires_at").notNull(),
    revokedAt: tstz("revoked_at"),
  },
  (t) => [index("user_session_user_idx").on(t.userId)],
);

export const portfolio = pgTable("portfolio", {
  ...standard(),
  name: text("name").notNull(),
  ownerPersonId: uuid("owner_person_id").references(() => person.id),
  description: text("description"),
});

export const program = pgTable("program", {
  ...standard(),
  portfolioId: uuid("portfolio_id").references(() => portfolio.id),
  name: text("name").notNull(),
  managerPersonId: uuid("manager_person_id").references(() => person.id),
});

export const viewerScope = pgTable(
  "viewer_scope",
  {
    ...standard(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id),
    portfolioId: uuid("portfolio_id").references(() => portfolio.id),
    programId: uuid("program_id").references(() => program.id),
    projectId: uuid("project_id").references(() => project.id),
  },
  (t) => [
    check(
      "viewer_scope_one_target",
      sql`num_nonnulls(${t.portfolioId}, ${t.programId}, ${t.projectId}) = 1`,
    ),
  ],
);

export const rateCard = pgTable(
  "rate_card",
  {
    ...standard(),
    personId: uuid("person_id").references(() => person.id),
    jobTitle: text("job_title"),
    hourlyRate: numeric("hourly_rate", { precision: 10, scale: 2 }).notNull(),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"),
  },
  (t) => [
    check("rate_card_one_target", sql`num_nonnulls(${t.personId}, ${t.jobTitle}) = 1`),
    check("rate_card_valid_range", sql`${t.validTo} IS NULL OR ${t.validTo} >= ${t.validFrom}`),
  ],
);

export const absence = pgTable(
  "absence",
  {
    ...standard(),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    reason: absenceReasonEnum("reason").notNull(),
  },
  (t) => [check("absence_range", sql`${t.endDate} >= ${t.startDate}`)],
);

export const customFieldDef = pgTable(
  "custom_field_def",
  {
    ...standard(),
    entityType: customFieldEntityEnum("entity_type").notNull(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    fieldType: customFieldTypeEnum("field_type").notNull(),
    options: jsonb("options"),
    required: boolean("required").notNull().default(false),
    requiredForProjectType: projectTypeEnum("required_for_project_type"),
    order: integer("order").notNull().default(0),
  },
  (t) => [unique("custom_field_def_key_uq").on(t.orgId, t.entityType, t.key)],
);

// ---------- projetos (mínimo para USR-05; detalhado nas fatias 3+) ----------
export const project = pgTable(
  "project",
  {
    ...standard(),
    programId: uuid("program_id").references(() => program.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    type: projectTypeEnum("type").notNull(),
    status: projectStatusEnum("status").notNull().default("active"),
    phase: projectPhaseEnum("phase"),
    sponsorPersonId: uuid("sponsor_person_id").references(() => person.id),
    managerPersonId: uuid("manager_person_id").references(() => person.id),
    department: text("department"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    budgetTotal: numeric("budget_total", { precision: 14, scale: 2 }),
    description: text("description"),
    objectives: text("objectives"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    customFields: jsonb("custom_fields").notNull().default({}),
    promotedFromSimpleAt: tstz("promoted_from_simple_at"),
    /** Fatia 5a: dia em que o Tradicional entrou na Execução (base das semanas do snapshot de EVM). */
    executionStartedOn: date("execution_started_on"),
    /** GRP-02: empresa líder do projeto (null = do grupo). */
    companyId: uuid("company_id").references(() => company.id),
  },
  (t) => [
    unique("project_org_code_uq").on(t.orgId, t.code),
    check(
      "project_phase_only_predictive",
      sql`${t.phase} IS NULL OR ${t.type} IN ('traditional', 'hybrid')`,
    ),
    index("project_custom_fields_gin").using("gin", t.customFields),
  ],
);

export const projectMember = pgTable(
  "project_member",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id),
    role: projectRoleEnum("role").notNull(),
    allocationPct: numeric("allocation_pct", { precision: 5, scale: 2 }),
    startDate: date("start_date"),
    endDate: date("end_date"),
  },
  (t) => [
    unique("project_member_uq").on(t.projectId, t.personId, t.role),
    index("project_member_person_idx").on(t.personId),
  ],
);

// ---------- horas (fatia 2) ----------
/**
 * Apontamento de horas. NUC-07: a taxa é resolvida e congelada na gravação.
 * Decisão do Igor (03/12/2026): "exatamente um alvo" a partir da fatia 3.
 */
export const timeEntry = pgTable(
  "time_entry",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id),
    taskId: uuid("task_id").references(() => task.id),
    backlogItemId: uuid("backlog_item_id").references((): AnyPgColumn => backlogItem.id),
    opsCardId: uuid("ops_card_id").references((): AnyPgColumn => opsCard.id),
    workDate: date("work_date").notNull(),
    hours: numeric("hours", { precision: 5, scale: 2 }).notNull(),
    description: text("description"),
    hourlyRateApplied: numeric("hourly_rate_applied", { precision: 10, scale: 2 }).notNull(),
    cost: numeric("cost", { precision: 14, scale: 2 }).notNull(),
  },
  (t) => [
    check("time_entry_hours_positive", sql`${t.hours} > 0`),
    // Fatia 3: exatamente um alvo (§13). FK de backlog_item na fatia 6; ops_card na 11.
    check("time_entry_exactly_one_target", sql`num_nonnulls(${t.taskId}, ${t.backlogItemId}, ${t.opsCardId}) = 1`),
    index("time_entry_person_date_idx").on(t.personId, t.workDate),
    index("time_entry_project_date_idx").on(t.projectId, t.workDate),
  ],
);

// ---------- tarefas do Simples (fatia 3; o Tradicional usa a mesma tabela na fatia 4) ----------
/**
 * Status configuráveis do Simples (§6.1). Decisão do Igor (04/12/2026): nome
 * livre, cada um numa das 4 categorias fixas; as regras usam a categoria.
 */
export const simpleTaskStatus = pgTable(
  "simple_task_status",
  {
    ...standard(),
    name: text("name").notNull(),
    category: taskStatusEnum("category").notNull(),
    position: integer("position").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
  },
  (t) => [
    uniqueIndex("simple_task_status_name_uq").on(t.orgId, sql`lower(${t.name})`).where(sql`${t.archivedAt} IS NULL`),
    uniqueIndex("simple_task_status_default_uq").on(t.orgId).where(sql`${t.isDefault} AND ${t.archivedAt} IS NULL`),
  ],
);

export const task = pgTable(
  "task",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    /** Tradicional: pacote de trabalho (obrigatório, checado por trigger). Simples: nulo. */
    wbsNodeId: uuid("wbs_node_id").references(() => wbsNode.id),
    groupName: text("group_name"),
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: taskKindEnum("kind").notNull().default("task"),
    /** Categoria; no Simples espelha a de simple_status_id (gravada pelo serviço). */
    status: taskStatusEnum("status").notNull().default("not_started"),
    simpleStatusId: uuid("simple_status_id").references(() => simpleTaskStatus.id),
    responsiblePersonId: uuid("responsible_person_id").references(() => person.id),
    durationDays: numeric("duration_days", { precision: 8, scale: 2 }),
    plannedStart: date("planned_start"),
    plannedFinish: date("planned_finish"),
    actualStart: date("actual_start"),
    actualFinish: date("actual_finish"),
    percentComplete: numeric("percent_complete", { precision: 5, scale: 2 }),
    plannedHours: numeric("planned_hours", { precision: 10, scale: 2 }),
    plannedCost: numeric("planned_cost", { precision: 14, scale: 2 }),
    reworkOfTaskId: uuid("rework_of_task_id"),
    /** TRD-17: último dia com avanço lançado ou horas apontadas na tarefa. */
    lastProgressOn: date("last_progress_on"),
    /** HIB-06 (fatia 7): tarefa-bloco do pacote ágil do Híbrido; o % vem da HIB-03. */
    isAgileBlock: boolean("is_agile_block").notNull().default(false),
    notes: text("notes"),
    rank: text("rank").notNull(),
    customFields: jsonb("custom_fields").notNull().default({}),
  },
  (t) => [
    uniqueIndex("task_agile_block_uq")
      .on(t.wbsNodeId)
      .where(sql`${t.isAgileBlock} AND ${t.archivedAt} IS NULL AND ${t.status} <> 'cancelled'`),
    // SIM-01 também no banco.
    check("task_planned_range", sql`${t.plannedFinish} IS NULL OR ${t.plannedStart} IS NULL OR ${t.plannedFinish} >= ${t.plannedStart}`),
    check("task_percent_range", sql`${t.percentComplete} IS NULL OR (${t.percentComplete} >= 0 AND ${t.percentComplete} <= 100)`),
    uniqueIndex("task_project_code_uq").on(t.projectId, t.code).where(sql`${t.archivedAt} IS NULL`),
    index("task_project_rank_idx").on(t.projectId, t.rank),
    index("task_responsible_idx").on(t.responsiblePersonId),
  ],
);

export const taskDependency = pgTable(
  "task_dependency",
  {
    ...standard(),
    predecessorId: uuid("predecessor_id")
      .notNull()
      .references(() => task.id),
    successorId: uuid("successor_id")
      .notNull()
      .references(() => task.id),
    type: dependencyTypeEnum("type").notNull().default("fs"),
    lagDays: integer("lag_days").notNull().default(0),
  },
  (t) => [
    check("task_dependency_not_self", sql`${t.predecessorId} <> ${t.successorId}`),
    uniqueIndex("task_dependency_uq").on(t.predecessorId, t.successorId).where(sql`${t.archivedAt} IS NULL`),
    index("task_dependency_successor_idx").on(t.successorId),
  ],
);

/**
 * Saúde calculada (§8.1). Resultado de cálculo: só o serviço grava, nunca a
 * partir de valor digitado. O declarado (com justificativa) vem na fatia 9.
 */
export const projectHealth = pgTable("project_health", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => project.id),
  orgId: orgIdColumn(),
  overall: healthLevelEnum("overall").notNull().default("n_a"),
  schedule: healthLevelEnum("schedule").notNull().default("n_a"),
  cost: healthLevelEnum("cost").notNull().default("n_a"),
  sprint: healthLevelEnum("sprint").notNull().default("n_a"),
  risks: healthLevelEnum("risks").notNull().default("n_a"),
  issues: healthLevelEnum("issues").notNull().default("n_a"),
  declared: healthLevelEnum("declared"),
  declaredReason: text("declared_reason"),
  declaredBy: uuid("declared_by").references(() => appUser.id),
  /** Fatia 9a: quando a saúde foi declarada (a tela mostra a data). */
  declaredAt: tstz("declared_at"),
  computedAt: tstz("computed_at").notNull().defaultNow(),
});

/**
 * Índice de Aderência (§8.4): um valor por projeto e dia, janela de 30 dias.
 * Resultado de cálculo; o dia passado é imutável (trigger na 0023).
 */
export const adherenceScore = pgTable(
  "adherence_score",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    scoreDate: date("score_date").notNull(),
    score: numeric("score", { precision: 5, scale: 2 }).notNull(),
    breakdown: jsonb("breakdown").notNull().default({}),
    computedAt: tstz("computed_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("adherence_score_uq").on(t.projectId, t.scoreDate),
    check("adherence_score_range", sql`${t.score} between 0 and 100`),
  ],
);

/** Recusa de regra num projeto (§8.4: tentativas bloqueadas repetidas). Só INSERT. */
export const blockedAttempt = pgTable(
  "blocked_attempt",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id),
    ruleCode: text("rule_code").notNull(),
    occurredAt: tstz("occurred_at").notNull().defaultNow(),
  },
  (t) => [index("blocked_attempt_project_idx").on(t.projectId, t.occurredAt)],
);

// ---------- alertas (tabela do modelo; painel na fatia 9) ----------
export const alert = pgTable(
  "alert",
  {
    ...standard(),
    projectId: uuid("project_id").references(() => project.id),
    ruleCode: text("rule_code").notNull(),
    severity: alertSeverityEnum("severity").notNull(),
    title: text("title").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    ownerPersonId: uuid("owner_person_id").references(() => person.id),
    openedAt: tstz("opened_at").notNull().defaultNow(),
    acknowledgedBy: uuid("acknowledged_by").references(() => appUser.id),
    acknowledgedAt: tstz("acknowledged_at"),
    resolvedAt: tstz("resolved_at"),
  },
  (t) => [
    // §13: único aberto por (rule_code, entity_id).
    uniqueIndex("alert_open_uq")
      .on(t.orgId, t.ruleCode, t.entityId)
      .where(sql`${t.resolvedAt} IS NULL AND ${t.archivedAt} IS NULL`),
  ],
);

// ---------- auditoria (criada por SQL próprio, aqui só para consulta) ----------
export type AuditRow = Record<string, unknown> & {
  id: string;
  org_id: string;
  entity_type: string;
  entity_id: string | null;
  action: (typeof AUDIT_ACTIONS)[number];
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  actor_user_id: string | null;
  actor_automation_id: string | null;
  ip: string | null;
  occurred_at: string;
};

// ---------- Tradicional (fatia 4) ----------

/**
 * TAP (§4.2). O modelo usa project_id como chave; aqui há `id` próprio (o
 * trigger de auditoria usa `id` como entidade) e project_id único.
 * `key_stakeholders` não está no modelo §13, mas é campo obrigatório do TAP.
 */
export const charter = pgTable(
  "charter",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    objective: text("objective"),
    justification: text("justification"),
    macroScope: text("macro_scope"),
    outOfScope: text("out_of_scope"),
    assumptions: text("assumptions"),
    constraints: text("constraints"),
    keyMilestones: jsonb("key_milestones").notNull().default([]),
    estimatedBudget: numeric("estimated_budget", { precision: 14, scale: 2 }),
    keyStakeholders: text("key_stakeholders"),
    successCriteria: text("success_criteria"),
    approvedBy: uuid("approved_by").references(() => appUser.id),
    approvedAt: tstz("approved_at"),
  },
  (t) => [uniqueIndex("charter_project_uq").on(t.projectId)],
);

/** EAP (§4.3): Fase → Entrega → Pacote de trabalho. Código gerado pela posição. */
export const wbsNode = pgTable(
  "wbs_node",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    parentId: uuid("parent_id"),
    kind: wbsKindEnum("kind").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    rank: text("rank").notNull(),
    responsiblePersonId: uuid("responsible_person_id").references(() => person.id),
    acceptanceCriteria: text("acceptance_criteria"),
    dictionary: text("dictionary"),
    /** Horas e custo do pacote: decisão do Igor (04/12/2026) = soma das tarefas, calculada; colunas ficam nulas. */
    plannedHours: numeric("planned_hours", { precision: 10, scale: 2 }),
    plannedCost: numeric("planned_cost", { precision: 14, scale: 2 }),
    executionMode: wbsExecutionModeEnum("execution_mode").notNull().default("predictive"),
    acceptedBy: uuid("accepted_by").references(() => appUser.id),
    acceptedAt: tstz("accepted_at"),
    /** Fatia 5b (TRD-14): entrega cancelada pela operação cancel_deliverable de uma CR aprovada. */
    cancelledAt: tstz("cancelled_at"),
    cancelledByCrId: uuid("cancelled_by_cr_id").references((): AnyPgColumn => changeRequest.id),
  },
  (t) => [
    index("wbs_node_project_idx").on(t.projectId, t.parentId, t.rank),
    check(
      "wbs_node_parent_by_kind",
      sql`(${t.kind} = 'phase' AND ${t.parentId} IS NULL) OR (${t.kind} <> 'phase' AND ${t.parentId} IS NOT NULL)`,
    ),
    check("wbs_node_agile_only_package", sql`${t.executionMode} = 'predictive' OR ${t.kind} = 'work_package'`),
    check(
      "wbs_node_accept_cancel_deliverable",
      sql`(${t.acceptedAt} IS NULL AND ${t.cancelledAt} IS NULL) OR (${t.kind} = 'deliverable' AND num_nonnulls(${t.acceptedAt}, ${t.cancelledAt}) = 1)`,
    ),
    check("wbs_node_cancel_pair", sql`(${t.cancelledAt} IS NULL) = (${t.cancelledByCrId} IS NULL)`),
  ],
);

/** Resultado do CPM (TRD-07). Só o serviço de CPM escreve. Índices de dia útil; término exclusivo. */
export const cpmResult = pgTable("cpm_result", {
  taskId: uuid("task_id")
    .primaryKey()
    .references(() => task.id),
  orgId: orgIdColumn(),
  earlyStart: integer("early_start").notNull(),
  earlyFinish: integer("early_finish").notNull(),
  lateStart: integer("late_start").notNull(),
  lateFinish: integer("late_finish").notNull(),
  totalFloat: integer("total_float").notNull(),
  isCritical: boolean("is_critical").notNull(),
  /** Fatia 5a: CPM de previsão (datas reais + avanço), base do término previsto. */
  forecastStart: date("forecast_start"),
  forecastFinish: date("forecast_finish"),
  computedAt: tstz("computed_at").notNull().defaultNow(),
});

// ---------- Tradicional II (fatia 5a) ----------

export const crStatusEnum = pgEnum("cr_status", CR_STATUSES);
export const riskStrategyEnum = pgEnum("risk_strategy", RISK_STRATEGIES);
export const riskStatusEnum = pgEnum("risk_status", RISK_STATUSES);
export const raciLetterEnum = pgEnum("raci_letter", RACI_LETTERS);
export const expenseCategoryEnum = pgEnum("expense_category", EXPENSE_CATEGORIES);

/** Change request (§4.4). Aprovada, gera nova versão de baseline (TRD-05/06). */
export const changeRequest = pgTable(
  "change_request",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    code: text("code").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    justification: text("justification").notNull(),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => appUser.id),
    impactDays: integer("impact_days").notNull().default(0),
    impactCost: numeric("impact_cost", { precision: 14, scale: 2 }).notNull().default("0"),
    alternatives: text("alternatives"),
    status: crStatusEnum("status").notNull().default("draft"),
    submittedAt: tstz("submitted_at"),
    decidedBy: uuid("decided_by").references(() => appUser.id),
    decidedAt: tstz("decided_at"),
    decisionNote: text("decision_note"),
    proposedChanges: jsonb("proposed_changes").notNull().default([]),
  },
  (t) => [uniqueIndex("change_request_code_uq").on(t.projectId, t.code)],
);

/** Baseline versionada (§4.4). v1 no G2; imutável (só INSERT). */
export const baseline = pgTable(
  "baseline",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    version: integer("version").notNull(),
    approvedBy: uuid("approved_by")
      .notNull()
      .references(() => appUser.id),
    approvedAt: tstz("approved_at").notNull().defaultNow(),
    changeRequestId: uuid("change_request_id").references(() => changeRequest.id),
  },
  (t) => [uniqueIndex("baseline_project_version_uq").on(t.projectId, t.version)],
);

export const baselineItem = pgTable(
  "baseline_item",
  {
    ...standard(),
    baselineId: uuid("baseline_id")
      .notNull()
      .references(() => baseline.id),
    taskId: uuid("task_id").references(() => task.id),
    wbsNodeId: uuid("wbs_node_id").references(() => wbsNode.id),
    plannedStart: date("planned_start"),
    plannedFinish: date("planned_finish"),
    plannedHours: numeric("planned_hours", { precision: 10, scale: 2 }),
    plannedCost: numeric("planned_cost", { precision: 14, scale: 2 }),
    snapshot: jsonb("snapshot").notNull().default({}),
  },
  (t) => [
    check("baseline_item_one_target", sql`num_nonnulls(${t.taskId}, ${t.wbsNodeId}) = 1`),
    index("baseline_item_baseline_idx").on(t.baselineId),
  ],
);

/** Curva S planejada (PV acumulado por semana). */
export const baselinePv = pgTable(
  "baseline_pv",
  {
    ...standard(),
    baselineId: uuid("baseline_id")
      .notNull()
      .references(() => baseline.id),
    periodStart: date("period_start").notNull(),
    pvCumulative: numeric("pv_cumulative", { precision: 14, scale: 2 }).notNull(),
  },
  (t) => [uniqueIndex("baseline_pv_uq").on(t.baselineId, t.periodStart)],
);

/** Snapshot semanal de EVM (TRD-16). Imutável. Resultado de cálculo. */
export const evmSnapshot = pgTable(
  "evm_snapshot",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    weekStart: date("week_start").notNull(),
    baselineVersion: integer("baseline_version").notNull(),
    bac: numeric("bac", { precision: 14, scale: 2 }).notNull(),
    pv: numeric("pv", { precision: 14, scale: 2 }).notNull(),
    ev: numeric("ev", { precision: 14, scale: 2 }).notNull(),
    ac: numeric("ac", { precision: 14, scale: 2 }).notNull(),
    sv: numeric("sv", { precision: 14, scale: 2 }).notNull(),
    cv: numeric("cv", { precision: 14, scale: 2 }).notNull(),
    spi: numeric("spi", { precision: 12, scale: 6 }),
    cpi: numeric("cpi", { precision: 12, scale: 6 }),
    eacCpi: numeric("eac_cpi", { precision: 14, scale: 2 }),
    eacAdditive: numeric("eac_additive", { precision: 14, scale: 2 }).notNull(),
    eacComposite: numeric("eac_composite", { precision: 14, scale: 2 }),
    etc: numeric("etc", { precision: 14, scale: 2 }),
    vac: numeric("vac", { precision: 14, scale: 2 }),
    tcpi: numeric("tcpi", { precision: 12, scale: 6 }),
    forecastFinish: date("forecast_finish"),
    /** Gravado depois da segunda-feira seguinte (servidor parado). */
    late: boolean("late").notNull().default(false),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("evm_snapshot_week_uq").on(t.projectId, t.weekStart)],
);

/** Despesa do projeto: entra no AC do EVM. */
export const expense = pgTable(
  "expense",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    wbsNodeId: uuid("wbs_node_id").references(() => wbsNode.id),
    spentOn: date("spent_on").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    category: expenseCategoryEnum("category").notNull(),
    description: text("description").notNull(),
    documentId: uuid("document_id").references((): AnyPgColumn => document.id),
  },
  (t) => [check("expense_amount_positive", sql`${t.amount} > 0`), index("expense_project_idx").on(t.projectId, t.spentOn)],
);

/** Risco (§7.1), versão mínima da fatia 5a. TRD-12 no serviço. */
export const risk = pgTable(
  "risk",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    code: text("code").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    category: text("category"),
    probability: smallint("probability").notNull(),
    impact: smallint("impact").notNull(),
    score: smallint("score").generatedAlwaysAs(sql`probability * impact`),
    strategy: riskStrategyEnum("strategy"),
    responsePlan: text("response_plan"),
    trigger: text("trigger"),
    ownerPersonId: uuid("owner_person_id").references(() => person.id),
    dueDate: date("due_date"),
    costImpact: numeric("cost_impact", { precision: 14, scale: 2 }),
    scheduleImpactDays: integer("schedule_impact_days"),
    residualProbability: smallint("residual_probability"),
    residualImpact: smallint("residual_impact"),
    status: riskStatusEnum("status").notNull().default("identified"),
    /** Fatia 5b: destino do risco transferido (obrigatório com status transferred). */
    transferredTo: text("transferred_to"),
    customFields: jsonb("custom_fields").notNull().default({}),
  },
  (t) => [
    check("risk_probability_range", sql`${t.probability} between 1 and 5`),
    check("risk_impact_range", sql`${t.impact} between 1 and 5`),
    check("risk_transferred_to", sql`${t.status}::text <> 'transferred' OR coalesce(btrim(${t.transferredTo}), '') <> ''`),
    uniqueIndex("risk_project_code_uq").on(t.projectId, t.code),
  ],
);

/** Revisão de riscos do Gerente (decisão do Igor, 05/12/2026; TRD-03). */
export const riskReview = pgTable("risk_review", {
  ...standard(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => project.id),
  reviewedBy: uuid("reviewed_by")
    .notNull()
    .references(() => appUser.id),
  reviewedAt: tstz("reviewed_at").notNull().defaultNow(),
});

/** RACI: linhas = entregas, colunas = pessoas cadastradas (FER-06); um "A" por entrega (TRD-03). */
export const raciAssignment = pgTable(
  "raci_assignment",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    wbsNodeId: uuid("wbs_node_id")
      .notNull()
      .references(() => wbsNode.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id),
    letter: raciLetterEnum("letter").notNull(),
  },
  (t) => [
    uniqueIndex("raci_cell_uq").on(t.wbsNodeId, t.personId).where(sql`${t.archivedAt} IS NULL`),
    uniqueIndex("raci_one_a_uq").on(t.wbsNodeId).where(sql`${t.letter} = 'a' AND ${t.archivedAt} IS NULL`),
  ],
);

// ---------- Tradicional II (fatia 5b) ----------

export const issueKindEnum = pgEnum("issue_kind", ISSUE_KINDS);
export const issuePriorityEnum = pgEnum("issue_priority", ISSUE_PRIORITIES);
export const issueStatusEnum = pgEnum("issue_status", ISSUE_STATUSES);

/** Issue (§7.1), versão mínima da fatia 5b. TRD-13 no serviço; FER-01/02 na fatia 8. */
export const issue = pgTable(
  "issue",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    code: text("code").notNull(),
    kind: issueKindEnum("kind").notNull().default("issue"),
    title: text("title").notNull(),
    description: text("description"),
    priority: issuePriorityEnum("priority").notNull().default("medium"),
    status: issueStatusEnum("status").notNull().default("open"),
    ownerPersonId: uuid("owner_person_id").references(() => person.id),
    dueDate: date("due_date"),
    impact: text("impact"),
    resolution: text("resolution"),
    riskId: uuid("risk_id").references(() => risk.id),
    taskId: uuid("task_id").references(() => task.id),
    /** Fatia 6: impedimento (kind = impediment) da sprint e item afetado. */
    backlogItemId: uuid("backlog_item_id").references((): AnyPgColumn => backlogItem.id),
    sprintId: uuid("sprint_id").references((): AnyPgColumn => sprint.id),
    /** Fatia 7: escopo ágil do impedimento (o Híbrido tem um por pacote ágil). */
    agileScopeId: uuid("agile_scope_id").references((): AnyPgColumn => agileScope.id),
    category: text("category"),
    transferredTo: text("transferred_to"),
    customFields: jsonb("custom_fields").notNull().default({}),
  },
  (t) => [
    uniqueIndex("issue_project_code_uq").on(t.projectId, t.code),
    check("issue_transferred_to", sql`${t.status}::text <> 'transferred' OR coalesce(btrim(${t.transferredTo}), '') <> ''`),
  ],
);

/** Lição aprendida (§7.1). FER-07 (sugestão em projeto novo) na fatia 8. */
export const lessonLearned = pgTable(
  "lesson_learned",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    code: text("code").notNull(),
    situation: text("situation").notNull(),
    impact: text("impact").notNull(),
    recommendation: text("recommendation").notNull(),
    category: text("category"),
    phase: text("phase"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    sourceType: text("source_type"),
    sourceId: uuid("source_id"),
  },
  (t) => [uniqueIndex("lesson_learned_project_code_uq").on(t.projectId, t.code)],
);

/** Termo de encerramento (§13): parte do gate G4 (TRD-15). Só o patrocinador aprova. */
export const closureTerm = pgTable(
  "closure_term",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    summary: text("summary"),
    resultsVsObjectives: text("results_vs_objectives"),
    approvedBy: uuid("approved_by").references(() => appUser.id),
    approvedAt: tstz("approved_at"),
  },
  (t) => [uniqueIndex("closure_term_project_uq").on(t.projectId)],
);

// ---------- Scrum (fatia 6) ----------

export const productGoalStatusEnum = pgEnum("product_goal_status", PRODUCT_GOAL_STATUSES);
export const backlogItemKindEnum = pgEnum("backlog_item_kind", BACKLOG_ITEM_KINDS);
export const backlogItemStatusEnum = pgEnum("backlog_item_status", BACKLOG_ITEM_STATUSES);
export const sprintStateEnum = pgEnum("sprint_state", SPRINT_STATES);
export const sprintEventKindEnum = pgEnum("sprint_event_kind", SPRINT_EVENT_KINDS);
export const sprintItemOutcomeEnum = pgEnum("sprint_item_outcome", SPRINT_ITEM_OUTCOMES);
export const retroActionStatusEnum = pgEnum("retro_action_status", RETRO_ACTION_STATUSES);

/**
 * Escopo ágil (§13): Scrum tem um por projeto (wbs_node_id nulo); o Híbrido,
 * um por pacote ágil (fatia 7). Todas as regras SCR valem por escopo.
 */
export const agileScope = pgTable(
  "agile_scope",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    wbsNodeId: uuid("wbs_node_id").references(() => wbsNode.id),
    /** Nulo só em pacote ágil ainda sem time (HIB-02 exige antes da primeira sprint). */
    productOwnerId: uuid("product_owner_id").references(() => person.id),
    scrumMasterId: uuid("scrum_master_id").references(() => person.id),
    sprintLengthDays: integer("sprint_length_days").notNull().default(14),
    /** Práticas opcionais (§3.6): { estimation, pointsSequence }. */
    practices: jsonb("practices").notNull().default({}),
  },
  (t) => [
    // SCR-01: uma pessoa em cada papel; decisão do Igor (07/12/2026): PO ≠ SM.
    check("agile_scope_po_sm_distinct", sql`${t.productOwnerId} <> ${t.scrumMasterId}`),
    check(
      "agile_scope_scrum_roles",
      sql`${t.wbsNodeId} IS NOT NULL OR (${t.productOwnerId} IS NOT NULL AND ${t.scrumMasterId} IS NOT NULL)`,
    ),
    check("agile_scope_sprint_length", sql`${t.sprintLengthDays} between 1 and 30`),
    uniqueIndex("agile_scope_project_uq").on(t.projectId).where(sql`${t.wbsNodeId} IS NULL AND ${t.archivedAt} IS NULL`),
    uniqueIndex("agile_scope_wbs_uq").on(t.wbsNodeId).where(sql`${t.wbsNodeId} IS NOT NULL AND ${t.archivedAt} IS NULL`),
  ],
);

/**
 * Developers de um pacote ágil do Híbrido (decisão do Igor, 08/12/2026): cada
 * pacote tem o seu time; no Scrum os Developers continuam em project_member.
 */
export const agileScopeMember = pgTable(
  "agile_scope_member",
  {
    ...standard(),
    agileScopeId: uuid("agile_scope_id")
      .notNull()
      .references(() => agileScope.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id),
  },
  (t) => [uniqueIndex("agile_scope_member_uq").on(t.agileScopeId, t.personId).where(sql`${t.archivedAt} IS NULL`)],
);

/** Definition of Done versionada; a de maior versão é a vigente (SCR-02, SCR-10). */
export const definitionOfDone = pgTable(
  "definition_of_done",
  {
    ...standard(),
    agileScopeId: uuid("agile_scope_id")
      .notNull()
      .references(() => agileScope.id),
    version: integer("version").notNull(),
    /** [{ id, text }] */
    criteria: jsonb("criteria").notNull(),
    activeFrom: tstz("active_from").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("definition_of_done_version_uq").on(t.agileScopeId, t.version)],
);

/** Product Goal: um ativo por escopo (SCR-21). */
export const productGoal = pgTable(
  "product_goal",
  {
    ...standard(),
    agileScopeId: uuid("agile_scope_id")
      .notNull()
      .references(() => agileScope.id),
    text: text("text").notNull(),
    status: productGoalStatusEnum("status").notNull().default("active"),
    closedAt: tstz("closed_at"),
  },
  (t) => [
    uniqueIndex("product_goal_one_active_uq").on(t.agileScopeId).where(sql`${t.status} = 'active' AND ${t.archivedAt} IS NULL`),
  ],
);

export const sprint = pgTable(
  "sprint",
  {
    ...standard(),
    agileScopeId: uuid("agile_scope_id")
      .notNull()
      .references(() => agileScope.id),
    number: integer("number").notNull(),
    goal: text("goal"),
    plan: text("plan"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    state: sprintStateEnum("state").notNull().default("planning"),
    startedAt: tstz("started_at"),
    closedAt: tstz("closed_at"),
    cancelledBy: uuid("cancelled_by").references(() => appUser.id),
    cancelReason: text("cancel_reason"),
  },
  (t) => [
    check("sprint_dates", sql`${t.endDate} >= ${t.startDate}`),
    // SCR-05: até 1 mês.
    check("sprint_max_month", sql`${t.endDate} < ${t.startDate} + interval '1 month'`),
    uniqueIndex("sprint_number_uq").on(t.agileScopeId, t.number),
    // SCR-04 e SCR-16: no máximo uma sprint aberta (planejamento a Retro) por escopo.
    uniqueIndex("sprint_one_open_uq")
      .on(t.agileScopeId)
      .where(sql`${t.state} IN ('planning', 'active', 'review', 'retro') AND ${t.archivedAt} IS NULL`),
  ],
);

export const backlogItem = pgTable(
  "backlog_item",
  {
    ...standard(),
    agileScopeId: uuid("agile_scope_id")
      .notNull()
      .references(() => agileScope.id),
    code: text("code").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => backlogItem.id),
    kind: backlogItemKindEnum("kind").notNull().default("story"),
    title: text("title").notNull(),
    description: text("description"),
    acceptanceCriteria: text("acceptance_criteria"),
    rank: text("rank").notNull(),
    estimate: numeric("estimate", { precision: 8, scale: 2 }),
    status: backlogItemStatusEnum("status").notNull().default("new"),
    sprintId: uuid("sprint_id").references(() => sprint.id),
    /** Ids dos critérios da DoD vigente marcados (SCR-10). */
    dodChecks: jsonb("dod_checks").notNull().default([]),
    dorChecks: jsonb("dor_checks").notNull().default([]),
    doneAt: tstz("done_at"),
    /** Versão da DoD cumprida quando virou Feito. */
    doneDodVersion: integer("done_dod_version"),
    defectOfItemId: uuid("defect_of_item_id").references((): AnyPgColumn => backlogItem.id),
    /** SCR-15: quantas vezes voltou de uma sprint (marca de retorno). */
    returnedCount: integer("returned_count").notNull().default(0),
    customFields: jsonb("custom_fields").notNull().default({}),
  },
  (t) => [
    uniqueIndex("backlog_item_code_uq").on(t.agileScopeId, t.code),
    index("backlog_item_rank_idx").on(t.agileScopeId, t.rank),
    index("backlog_item_sprint_idx").on(t.sprintId),
    check("backlog_item_sprint_status", sql`(${t.sprintId} IS NULL) = (${t.status}::text NOT IN ('todo', 'in_progress', 'done'))`),
    check("backlog_item_done_at", sql`(${t.status}::text = 'done') = (${t.doneAt} IS NOT NULL)`),
    check("backlog_item_estimate_positive", sql`${t.estimate} IS NULL OR ${t.estimate} > 0`),
  ],
);

/** Histórico de cada item em cada sprint (SCR-15); entrada no meio da sprint exige o PO (SCR-08). */
export const sprintItem = pgTable(
  "sprint_item",
  {
    ...standard(),
    sprintId: uuid("sprint_id")
      .notNull()
      .references(() => sprint.id),
    backlogItemId: uuid("backlog_item_id")
      .notNull()
      .references(() => backlogItem.id),
    addedAt: tstz("added_at").notNull().defaultNow(),
    addedMidSprint: boolean("added_mid_sprint").notNull().default(false),
    renegotiatedByPoId: uuid("renegotiated_by_po_id").references(() => person.id),
    renegotiationNote: text("renegotiation_note"),
    outcome: sprintItemOutcomeEnum("outcome"),
  },
  (t) => [
    uniqueIndex("sprint_item_uq").on(t.sprintId, t.backlogItemId).where(sql`${t.archivedAt} IS NULL`),
    check("sprint_item_mid_sprint_po", sql`NOT ${t.addedMidSprint} OR ${t.renegotiatedByPoId} IS NOT NULL`),
  ],
);

/** Eventos da sprint (§3.3). Review e Retro guardam os dados em `data`. */
export const sprintEvent = pgTable(
  "sprint_event",
  {
    ...standard(),
    sprintId: uuid("sprint_id")
      .notNull()
      .references(() => sprint.id),
    kind: sprintEventKindEnum("kind").notNull(),
    heldOn: date("held_on").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    notes: text("notes"),
    data: jsonb("data").notNull().default({}),
  },
  (t) => [
    check("sprint_event_duration", sql`${t.durationMinutes} > 0`),
    uniqueIndex("sprint_event_once_uq")
      .on(t.sprintId, t.kind)
      .where(sql`${t.kind} <> 'daily' AND ${t.archivedAt} IS NULL`),
  ],
);

/** Ação de melhoria da Retro (SCR-14, SCR-17). */
export const retroAction = pgTable("retro_action", {
  ...standard(),
  sprintId: uuid("sprint_id")
    .notNull()
    .references(() => sprint.id),
  description: text("description").notNull(),
  ownerPersonId: uuid("owner_person_id").references(() => person.id),
  backlogItemId: uuid("backlog_item_id").references(() => backlogItem.id),
  status: retroActionStatusEnum("status").notNull().default("open"),
});

// ---------- Ferramentas de gestão (fatia 8a) ----------

export const ishikawaStatusEnum = pgEnum("ishikawa_status", ISHIKAWA_STATUSES);
export const gutEntityEnum = pgEnum("gut_entity", GUT_DB_ENTITIES);

/** Decisão (§7.1). FER-04: gerada pela CR aprovada ou rejeitada (uma por CR). */
export const decision = pgTable(
  "decision",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    code: text("code").notNull(),
    title: text("title").notNull(),
    context: text("context"),
    options: jsonb("options").notNull().default([]),
    decision: text("decision").notNull(),
    rationale: text("rationale"),
    decidedBy: uuid("decided_by").references(() => person.id),
    decidedOn: date("decided_on").notNull(),
    impact: text("impact"),
    changeRequestId: uuid("change_request_id").references(() => changeRequest.id),
    gateId: uuid("gate_id").references((): AnyPgColumn => gate.id),
  },
  (t) => [
    uniqueIndex("decision_project_code_uq").on(t.projectId, t.code),
    uniqueIndex("decision_cr_uq").on(t.changeRequestId).where(sql`${t.changeRequestId} IS NOT NULL`),
  ],
);

/** Parte interessada (§7.1): pessoa cadastrada ou externa, nunca as duas nem nenhuma. */
export const stakeholder = pgTable(
  "stakeholder",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    personId: uuid("person_id").references(() => person.id),
    externalName: text("external_name"),
    organization: text("organization"),
    interest: smallint("interest").notNull(),
    influence: smallint("influence").notNull(),
    engagementStrategy: text("engagement_strategy"),
  },
  (t) => [
    check(
      "stakeholder_person_xor_external",
      sql`(${t.personId} IS NOT NULL) <> (coalesce(btrim(${t.externalName}), '') <> '')`,
    ),
    check("stakeholder_interest_range", sql`${t.interest} between 1 and 5`),
    check("stakeholder_influence_range", sql`${t.influence} between 1 and 5`),
  ],
);

/** Ishikawa + 5 Porquês (§7.3). FER-03: fecha só com causa confirmada, ação, responsável e prazo. */
export const ishikawa = pgTable(
  "ishikawa",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    issueId: uuid("issue_id")
      .notNull()
      .references(() => issue.id),
    problem: text("problem").notNull(),
    causes: jsonb("causes").notNull().default([]),
    confirmedCause: text("confirmed_cause"),
    /** Decisão do Igor (08/12/2026): a ação é texto, com tarefa opcional. */
    actionDescription: text("action_description"),
    actionTaskId: uuid("action_task_id").references(() => task.id),
    actionOwnerId: uuid("action_owner_id").references(() => person.id),
    actionDueDate: date("action_due_date"),
    status: ishikawaStatusEnum("status").notNull().default("open"),
    closedAt: tstz("closed_at"),
  },
  (t) => [
    uniqueIndex("ishikawa_issue_uq").on(t.issueId).where(sql`${t.archivedAt} IS NULL`),
    check(
      "ishikawa_closed_complete",
      sql`${t.status}::text <> 'closed' OR (coalesce(btrim(${t.confirmedCause}), '') <> ''
            AND coalesce(btrim(${t.actionDescription}), '') <> ''
            AND ${t.actionOwnerId} IS NOT NULL AND ${t.actionDueDate} IS NOT NULL)`,
    ),
  ],
);

/**
 * Matriz GUT (§7.3) de risco, issue ou cartão do Quadro Operacional; score = G × U × T.
 * Fatia 11: o cartão não é de projeto, então a GUT dele aponta para o quadro.
 */
export const gutScore = pgTable(
  "gut_score",
  {
    ...standard(),
    projectId: uuid("project_id").references(() => project.id),
    opsBoardId: uuid("ops_board_id").references((): AnyPgColumn => opsBoard.id),
    entityType: gutEntityEnum("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    gravity: smallint("gravity").notNull(),
    urgency: smallint("urgency").notNull(),
    trend: smallint("trend").notNull(),
    score: smallint("score").generatedAlwaysAs(sql`gravity * urgency * trend`),
  },
  (t) => [
    uniqueIndex("gut_entity_uq").on(t.entityType, t.entityId),
    check("gut_one_owner", sql`num_nonnulls(${t.projectId}, ${t.opsBoardId}) = 1`),
    check("gut_gravity_range", sql`${t.gravity} between 1 and 5`),
    check("gut_urgency_range", sql`${t.urgency} between 1 and 5`),
    check("gut_trend_range", sql`${t.trend} between 1 and 5`),
  ],
);

// ---------- Ferramentas de gestão II (fatia 8b) ----------

export const documentLinkTypeEnum = pgEnum("document_link_type", DOCUMENT_LINK_TYPES);
export const gateCodeEnum = pgEnum("gate_code", GATE_CODES);
export const gateStatusEnum = pgEnum("gate_status", GATE_STATUSES);

/** Documento (§7.1): um documento, várias versões. */
export const document = pgTable(
  "document",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    folder: text("folder").notNull().default(""),
    title: text("title").notNull(),
    currentVersion: integer("current_version").notNull().default(1),
    linkedType: documentLinkTypeEnum("linked_type"),
    linkedId: uuid("linked_id"),
  },
  (t) => [
    index("document_project_idx").on(t.projectId, t.folder),
    check("document_link_pair", sql`(${t.linkedType} IS NULL) = (${t.linkedId} IS NULL)`),
    check("document_version_positive", sql`${t.currentVersion} >= 1`),
  ],
);

/** Versão de documento: nunca sobrescreve (FER-05); arquivo em disco, metadados aqui. */
export const documentVersion = pgTable(
  "document_version",
  {
    ...standard(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => document.id),
    version: integer("version").notNull(),
    filePath: text("file_path").notNull(),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => appUser.id),
    uploadedAt: tstz("uploaded_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("document_version_uq").on(t.documentId, t.version),
    check("document_version_size", sql`${t.sizeBytes} between 0 and 52428800`),
  ],
);

/** Gate do Tradicional/Híbrido (§4.1): único por projeto, só avança. */
export const gate = pgTable(
  "gate",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    gate: gateCodeEnum("gate").notNull(),
    status: gateStatusEnum("status").notNull().default("pending"),
    approvedBy: uuid("approved_by").references(() => appUser.id),
    approvedAt: tstz("approved_at"),
    evidenceDocumentIds: uuid("evidence_document_ids").array().notNull().default(sql`'{}'::uuid[]`),
  },
  (t) => [
    uniqueIndex("gate_project_uq").on(t.projectId, t.gate),
    check("gate_approved_at", sql`(${t.status}::text = 'approved') = (${t.approvedAt} IS NOT NULL)`),
  ],
);

/** Project Model Canvas (§7.3): gera o rascunho do TAP. */
export const projectCanvas = pgTable(
  "project_canvas",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    blocks: jsonb("blocks").notNull().default({}),
  },
  (t) => [uniqueIndex("project_canvas_project_uq").on(t.projectId)],
);

// ---------- Fatia 10: notificações (§9.2) e automações (§9.1, AUT-01 a 05) ----------
export const notificationChannelEnum = pgEnum("notification_channel", NOTIFICATION_CHANNELS);
export const automationRunStatusEnum = pgEnum("automation_run_status", AUTOMATION_RUN_STATUSES);

/**
 * Aviso a um usuário, num canal. Único por (usuário, canal, dedupe_key): a
 * varredura e os eventos podem repetir sem duplicar o aviso.
 */
export const notification = pgTable(
  "notification",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id),
    kind: text("kind").notNull(),
    channel: notificationChannelEnum("channel").notNull(),
    projectId: uuid("project_id").references(() => project.id),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    dedupeKey: text("dedupe_key").notNull(),
    title: text("title").notNull(),
    payload: jsonb("payload").notNull().default({}),
    createdAt: tstz("created_at").notNull().defaultNow(),
    sentAt: tstz("sent_at"),
    readAt: tstz("read_at"),
    attempts: smallint("attempts").notNull().default(0),
    nextAttemptAt: tstz("next_attempt_at"),
    lastError: text("last_error"),
  },
  (t) => [
    uniqueIndex("notification_dedupe_uq").on(t.userId, t.channel, t.dedupeKey),
    index("notification_user_idx").on(t.userId, t.channel, t.createdAt),
    index("notification_mail_queue_idx").on(t.orgId, t.channel).where(sql`${t.sentAt} IS NULL`),
  ],
);

/** Preferência por tipo e canal. Aprovação pendente não desliga (AUT-05, também no banco). */
export const notificationPref = pgTable(
  "notification_pref",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id),
    kind: text("kind").notNull(),
    channel: notificationChannelEnum("channel").notNull(),
    enabled: boolean("enabled").notNull(),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("notification_pref_uq").on(t.userId, t.kind, t.channel)],
);

/**
 * Automação. Camada 2: lembretes do projeto (prazo em X dias). Camada 3: motor
 * "quando X, faça Y" com gatilho e ações do catálogo (AUT-02).
 */
export const automation = pgTable(
  "automation",
  {
    ...standard(),
    projectId: uuid("project_id").references(() => project.id),
    name: text("name").notNull(),
    layer: smallint("layer").notNull(),
    trigger: jsonb("trigger").notNull(),
    actions: jsonb("actions").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    check("automation_layer", sql`${t.layer} in (2, 3)`),
    index("automation_project_idx").on(t.projectId, t.layer),
  ],
);

/** Execução de automação (AUT-04: depth ≤ 3). Só INSERT. */
export const automationRun = pgTable(
  "automation_run",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automation.id),
    chainId: uuid("chain_id").notNull(),
    depth: smallint("depth").notNull(),
    status: automationRunStatusEnum("status").notNull(),
    startedAt: tstz("started_at").notNull().defaultNow(),
    finishedAt: tstz("finished_at").notNull().defaultNow(),
    detail: jsonb("detail").notNull().default({}),
  },
  (t) => [
    check("automation_run_depth", sql`${t.depth} between 1 and 4`),
    index("automation_run_automation_idx").on(t.automationId, t.startedAt),
  ],
);

/**
 * Fila de eventos para o motor (camada 3): gravada na mesma transação da
 * escrita que a disparou (só existe se ela confirmar) e consumida depois.
 */
export const automationEvent = pgTable(
  "automation_event",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    kind: text("kind").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    name: text("name"),
    chainId: uuid("chain_id"),
    chain: uuid("chain").array().notNull().default(sql`'{}'::uuid[]`),
    createdAt: tstz("created_at").notNull().defaultNow(),
    processedAt: tstz("processed_at"),
  },
  (t) => [index("automation_event_queue_idx").on(t.orgId, t.createdAt).where(sql`${t.processedAt} IS NULL`)],
);

/** Servidor de e-mail da organização (só Admin). Senha cifrada (AES-256-GCM). */
export const orgSmtp = pgTable("org_smtp", {
  orgId: uuid("org_id")
    .primaryKey()
    .default(sql`app_org_id()`)
    .references(() => organization.id),
  host: text("host").notNull(),
  port: integer("port").notNull(),
  secure: boolean("secure").notNull().default(false),
  username: text("username"),
  passwordEnc: text("password_enc"),
  fromAddress: text("from_address").notNull(),
  ...audited(),
});

// ---------- Fatia 11: Quadro Operacional (§6.2) ----------
export const opsBoardRoleEnum = pgEnum("ops_board_role", OPS_BOARD_ROLES);
export const opsCardPriorityEnum = pgEnum("ops_card_priority", OPS_CARD_PRIORITIES);

/** Quadro Kanban de um setor: sem datas, sem baseline, fora dos indicadores (OPS-06). */
export const opsBoard = pgTable("ops_board", {
  ...standard(),
  name: text("name").notNull(),
  department: text("department"),
  wipEnforced: boolean("wip_enforced").notNull().default(false),
  /** Pedido do Igor (14/12/2026): quadro vinculado a um projeto ou independente (OPS-08). */
  projectId: uuid("project_id").references(() => project.id),
  /** GRP-01/03: empresa do quadro (null = do grupo). */
  companyId: uuid("company_id").references(() => company.id),
}, (t) => [index("ops_board_project_idx").on(t.projectId)]);

/** Papel no quadro (OPS-07). Decisão do Igor (10/12/2026): tabela nova, fora da spec 13. */
export const opsBoardMember = pgTable(
  "ops_board_member",
  {
    ...standard(),
    boardId: uuid("board_id")
      .notNull()
      .references(() => opsBoard.id),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id),
    role: opsBoardRoleEnum("role").notNull(),
  },
  (t) => [
    uniqueIndex("ops_board_member_uq").on(t.boardId, t.personId).where(sql`${t.archivedAt} IS NULL`),
    index("ops_board_member_person_idx").on(t.personId),
  ],
);

export const opsColumn = pgTable(
  "ops_column",
  {
    ...standard(),
    boardId: uuid("board_id")
      .notNull()
      .references(() => opsBoard.id),
    name: text("name").notNull(),
    rank: integer("rank").notNull(),
    wipLimit: integer("wip_limit"),
    isDone: boolean("is_done").notNull().default(false),
  },
  (t) => [
    index("ops_column_board_idx").on(t.boardId, t.rank),
    check("ops_column_wip_positive", sql`${t.wipLimit} IS NULL OR ${t.wipLimit} > 0`),
  ],
);

export const opsCard = pgTable(
  "ops_card",
  {
    ...standard(),
    boardId: uuid("board_id")
      .notNull()
      .references(() => opsBoard.id),
    columnId: uuid("column_id")
      .notNull()
      .references(() => opsColumn.id),
    title: text("title").notNull(),
    requester: text("requester"),
    ownerPersonId: uuid("owner_person_id").references(() => person.id),
    priority: opsCardPriorityEnum("priority").notNull().default("medium"),
    dueDate: date("due_date"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    customFields: jsonb("custom_fields").notNull().default({}),
    convertedProjectId: uuid("converted_project_id").references(() => project.id),
  },
  (t) => [index("ops_card_board_idx").on(t.boardId, t.columnId)],
);

/** Movimento do cartão (base de lead e cycle time, OPS-03). Só inclusão; gravado por trigger. */
export const opsCardMove = pgTable(
  "ops_card_move",
  {
    id: uuid("id").primaryKey().default(sql`uuid_generate_v7()`),
    orgId: orgIdColumn(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => opsCard.id),
    fromColumnId: uuid("from_column_id").references(() => opsColumn.id),
    toColumnId: uuid("to_column_id")
      .notNull()
      .references(() => opsColumn.id),
    movedAt: tstz("moved_at").notNull().defaultNow(),
    movedBy: uuid("moved_by").references(() => appUser.id),
  },
  (t) => [index("ops_card_move_card_idx").on(t.cardId, t.movedAt)],
);

/**
 * Fatia 12: licença da organização (§11.2, INS-01 a 03). Uma por org; instalar
 * licença nova substitui a anterior (UPDATE, auditado). `payload` é o texto
 * assinado (Ed25519) e `signature` a assinatura em base64.
 */
export const license = pgTable("license", {
  orgId: uuid("org_id")
    .primaryKey()
    .default(sql`app_org_id()`)
    .references(() => organization.id),
  orgName: text("org_name").notNull(),
  maxActiveUsers: integer("max_active_users").notNull(),
  validUntil: date("valid_until").notNull(),
  issuedAt: date("issued_at").notNull(),
  payload: text("payload").notNull(),
  signature: text("signature").notNull(),
  ...audited(),
});

/** Empresas participantes de um projeto compartilhado (GRP-02). A líder fica em project.company_id. */
export const projectCompany = pgTable(
  "project_company",
  {
    ...standard(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id),
  },
  (t) => [uniqueIndex("project_company_uq").on(t.projectId, t.companyId).where(sql`archived_at is null`)],
);
