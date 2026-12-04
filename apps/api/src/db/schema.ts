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
} from "drizzle-orm/pg-core";
import {
  ABSENCE_REASONS,
  ALERT_SEVERITIES,
  AUDIT_ACTIONS,
  CUSTOM_FIELD_ENTITIES,
  CUSTOM_FIELD_TYPES,
  DENSITIES,
  GLOBAL_ROLES,
  HOLIDAY_SOURCES,
  PROJECT_PHASES,
  PROJECT_ROLES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  THEMES,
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
 * Decisão do Igor (03/12/2026): nesta fatia o alvo é opcional (no máximo um);
 * "exatamente um alvo" entra na fatia 3, junto das FKs para task, backlog_item
 * e ops_card.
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
    taskId: uuid("task_id"),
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
    check("time_entry_at_most_one_target", sql`num_nonnulls(${t.taskId}, ${t.backlogItemId}, ${t.opsCardId}) <= 1`),
    index("time_entry_person_date_idx").on(t.personId, t.workDate),
    index("time_entry_project_date_idx").on(t.projectId, t.workDate),
  ],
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
