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

export const person = pgTable(
  "person",
  {
    ...standard(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    jobTitle: text("job_title"),
    department: text("department"),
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
    backlogItemId: uuid("backlog_item_id"),
    opsCardId: uuid("ops_card_id"),
    workDate: date("work_date").notNull(),
    hours: numeric("hours", { precision: 5, scale: 2 }).notNull(),
    description: text("description"),
    hourlyRateApplied: numeric("hourly_rate_applied", { precision: 10, scale: 2 }).notNull(),
    cost: numeric("cost", { precision: 14, scale: 2 }).notNull(),
  },
  (t) => [
    check("time_entry_hours_positive", sql`${t.hours} > 0`),
    // Fatia 3: exatamente um alvo (§13). FKs de backlog_item e ops_card vêm nas fatias 6 e 11.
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
    notes: text("notes"),
    rank: text("rank").notNull(),
    customFields: jsonb("custom_fields").notNull().default({}),
  },
  (t) => [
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
  computedAt: tstz("computed_at").notNull().defaultNow(),
});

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
    documentId: uuid("document_id"),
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
    /** backlog_item_id e sprint_id: FKs na fatia 6. */
    backlogItemId: uuid("backlog_item_id"),
    sprintId: uuid("sprint_id"),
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
