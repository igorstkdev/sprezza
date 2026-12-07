// Enums do núcleo (docs/spec/13-modelo-de-dados.md, seção Núcleo).
// Os mesmos valores viram enums do PostgreSQL no schema Drizzle.

export const GLOBAL_ROLES = ["admin", "pmo", "manager", "contributor", "viewer"] as const;
export type GlobalRole = (typeof GLOBAL_ROLES)[number];

export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export const DENSITIES = ["comfortable", "compact"] as const;
export type Density = (typeof DENSITIES)[number];

export const AUDIT_ACTIONS = [
  "insert",
  "update",
  "delete",
  "state_change",
  "method_action",
  "correction",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const HOLIDAY_SOURCES = ["national", "manual"] as const;
export const ABSENCE_REASONS = ["vacation", "leave", "other"] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];
export const ABSENCE_REASON_LABELS: Record<AbsenceReason, string> = {
  vacation: "Férias",
  leave: "Licença",
  other: "Outro",
};

export const ALERT_SEVERITIES = ["warning", "critical"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const CUSTOM_FIELD_ENTITIES = [
  "project",
  "task",
  "backlog_item",
  "ops_card",
  "risk",
  "issue",
] as const;
export const CUSTOM_FIELD_TYPES = [
  "text",
  "long_text",
  "number",
  "currency",
  "date",
  "select",
  "multi_select",
  "person",
  "boolean",
] as const;

export const PROJECT_TYPES = ["scrum", "traditional", "hybrid", "simple"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];
export const PROJECT_STATUSES = ["active", "closed", "cancelled"] as const;
export const PROJECT_PHASES = ["initiation", "planning", "execution", "closing", "closed"] as const;
export const PROJECT_ROLES = [
  "sponsor",
  "project_manager",
  "team_member",
  "product_owner",
  "scrum_master",
  "developer",
  "responsible",
  "member",
  "viewer",
] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

/** Nomes dos perfis globais como aparecem para o usuário. */
export const GLOBAL_ROLE_LABELS: Record<GlobalRole, string> = {
  admin: "Administrador",
  pmo: "PMO",
  manager: "Gestor",
  contributor: "Colaborador",
  viewer: "Leitor",
};

// ---------- tarefas e saúde (fatia 3) ----------
/** Categoria do status da tarefa. No Simples, o status com nome próprio pertence a uma delas. */
export const TASK_STATUSES = ["not_started", "in_progress", "completed", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  not_started: "Não iniciada",
  in_progress: "Em andamento",
  completed: "Concluída",
  cancelled: "Cancelada",
};
export const TASK_KINDS = ["task", "milestone"] as const;
export const DEPENDENCY_TYPES = ["fs", "ss", "ff", "sf"] as const;
export const DEPENDENCY_TYPE_LABELS: Record<(typeof DEPENDENCY_TYPES)[number], string> = {
  fs: "TI",
  ss: "II",
  ff: "TT",
  sf: "IT",
};

// ---------- Tradicional (fatia 4) ----------
export type ProjectPhase = (typeof PROJECT_PHASES)[number];
export const PROJECT_PHASE_LABELS: Record<ProjectPhase, string> = {
  initiation: "Iniciação",
  planning: "Planejamento",
  execution: "Execução e controle",
  closing: "Encerramento",
  closed: "Encerrado",
};
/** EAP estrita: Fase → Entrega → Pacote de trabalho (§4.3). */
export const WBS_KINDS = ["phase", "deliverable", "work_package"] as const;
export type WbsKind = (typeof WBS_KINDS)[number];
export const WBS_KIND_LABELS: Record<WbsKind, string> = {
  phase: "Fase",
  deliverable: "Entrega",
  work_package: "Pacote de trabalho",
};
export const WBS_EXECUTION_MODES = ["predictive", "agile"] as const;

export const HEALTH_LEVELS = ["green", "amber", "red", "n_a"] as const;
export type HealthLevel = (typeof HEALTH_LEVELS)[number];

// ---------- Tradicional II (fatia 5a) ----------
export const CR_STATUSES = ["draft", "submitted", "approved", "rejected"] as const;
export type CrStatus = (typeof CR_STATUSES)[number];
export const CR_STATUS_LABELS: Record<CrStatus, string> = {
  draft: "Rascunho",
  submitted: "Submetida",
  approved: "Aprovada",
  rejected: "Rejeitada",
};
export const RISK_STRATEGIES = ["avoid", "mitigate", "transfer", "accept", "exploit"] as const;
export type RiskStrategy = (typeof RISK_STRATEGIES)[number];
export const RISK_STRATEGY_LABELS: Record<RiskStrategy, string> = {
  avoid: "Evitar",
  mitigate: "Mitigar",
  transfer: "Transferir",
  accept: "Aceitar",
  exploit: "Explorar",
};
/** `transferred` (fatia 5b, decisão do Igor 07/12/2026): conta como encerrado no G4 (TRD-15). */
export const RISK_STATUSES = ["identified", "analyzing", "planned", "monitoring", "occurred", "closed", "transferred"] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];
export const RISK_STATUS_LABELS: Record<RiskStatus, string> = {
  identified: "Identificado",
  analyzing: "Em análise",
  planned: "Planejado",
  monitoring: "Monitorando",
  occurred: "Ocorrido",
  closed: "Fechado",
  transferred: "Transferido",
};

// ---------- Tradicional II (fatia 5b) ----------
export const ISSUE_KINDS = ["issue", "impediment"] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];
export const ISSUE_KIND_LABELS: Record<IssueKind, string> = { issue: "Issue", impediment: "Impedimento" };
export const ISSUE_PRIORITIES = ["low", "medium", "high", "critical"] as const;
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number];
export const ISSUE_PRIORITY_LABELS: Record<IssuePriority, string> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
  critical: "Crítica",
};
export const ISSUE_STATUSES = ["open", "in_progress", "resolved", "closed", "transferred"] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];
export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  open: "Aberta",
  in_progress: "Em andamento",
  resolved: "Resolvida",
  closed: "Fechada",
  transferred: "Transferida",
};
/** Situações que contam como "fechado ou transferido" no G4 (TRD-15). */
export const RISK_FINAL_STATUSES: readonly RiskStatus[] = ["closed", "transferred"];
export const ISSUE_FINAL_STATUSES: readonly IssueStatus[] = ["closed", "transferred"];
export const RACI_LETTERS = ["r", "a", "c", "i"] as const;
export type RaciLetter = (typeof RACI_LETTERS)[number];
export const EXPENSE_CATEGORIES = ["capex", "opex"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
