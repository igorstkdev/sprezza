// Enums do núcleo (docs/spec/13-modelo-de-dados.md, seção Núcleo).
// Os mesmos valores viram enums do PostgreSQL no schema Drizzle.

/** "owner" (Proprietário): pedido do Igor (14/12/2026), soma Administrador, PMO e Gestor. */
export const GLOBAL_ROLES = ["owner", "admin", "pmo", "manager", "contributor", "viewer"] as const;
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
  owner: "Proprietário",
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

// ---------- Scrum (fatia 6) ----------
export const PRODUCT_GOAL_STATUSES = ["active", "achieved", "abandoned"] as const;
export type ProductGoalStatus = (typeof PRODUCT_GOAL_STATUSES)[number];
export const PRODUCT_GOAL_STATUS_LABELS: Record<ProductGoalStatus, string> = {
  active: "Ativo",
  achieved: "Alcançado",
  abandoned: "Abandonado",
};
export const BACKLOG_ITEM_KINDS = ["epic", "feature", "story", "bug", "spike", "tech_debt"] as const;
export type BacklogItemKind = (typeof BACKLOG_ITEM_KINDS)[number];
export const BACKLOG_ITEM_KIND_LABELS: Record<BacklogItemKind, string> = {
  epic: "Épico",
  feature: "Feature",
  story: "História",
  bug: "Bug",
  spike: "Spike",
  tech_debt: "Débito técnico",
};
export const BACKLOG_ITEM_STATUSES = ["new", "refined", "todo", "in_progress", "done", "discarded"] as const;
export type BacklogItemStatus = (typeof BACKLOG_ITEM_STATUSES)[number];
export const BACKLOG_ITEM_STATUS_LABELS: Record<BacklogItemStatus, string> = {
  new: "Novo",
  refined: "Refinado",
  todo: "A fazer",
  in_progress: "Em andamento",
  done: "Feito",
  discarded: "Descartado",
};
export const SPRINT_STATES = ["planning", "active", "review", "retro", "closed", "cancelled"] as const;
export type SprintState = (typeof SPRINT_STATES)[number];
export const SPRINT_STATE_LABELS: Record<SprintState, string> = {
  planning: "Em planejamento",
  active: "Em andamento",
  review: "Em Review",
  retro: "Em Retro",
  closed: "Encerrada",
  cancelled: "Cancelada",
};
/** Sprints que ainda não terminaram: no máximo uma por escopo (SCR-04, SCR-16). */
export const SPRINT_OPEN_STATES: readonly SprintState[] = ["planning", "active", "review", "retro"];
export const SPRINT_EVENT_KINDS = ["planning", "daily", "review", "retro"] as const;
export type SprintEventKind = (typeof SPRINT_EVENT_KINDS)[number];
export const SPRINT_EVENT_KIND_LABELS: Record<SprintEventKind, string> = {
  planning: "Planning",
  daily: "Daily",
  review: "Review",
  retro: "Retro",
};
/**
 * SCR-20 (§3.3): timeboxes de uma sprint de 1 mês, em minutos. Decisão do Igor
 * (07/12/2026): para sprint mais curta, limite = teto × dias corridos / 30;
 * a Daily é sempre 15 min.
 */
export const SPRINT_EVENT_TIMEBOX_MONTH_MINUTES: Record<SprintEventKind, number> = {
  planning: 480,
  daily: 15,
  review: 240,
  retro: 180,
};
export const SPRINT_ITEM_OUTCOMES = ["done", "returned"] as const;
export type SprintItemOutcome = (typeof SPRINT_ITEM_OUTCOMES)[number];
export const RETRO_ACTION_STATUSES = ["open", "done"] as const;
export type RetroActionStatus = (typeof RETRO_ACTION_STATUSES)[number];
/** Prática opcional (§3.6): estimativa por projeto. */
export const ESTIMATION_MODES = ["none", "points", "hours"] as const;
export type EstimationMode = (typeof ESTIMATION_MODES)[number];
export const DEFAULT_POINTS_SEQUENCE = [1, 2, 3, 5, 8, 13, 21] as const;
/** §3.1: o Scrum Team costuma ter até 10 pessoas; acima disso, alerta. */
export const SCRUM_TEAM_SOFT_LIMIT = 10;
/**
 * Duração padrão da sprint no projeto, em dias corridos (decisão do Igor,
 * 07/12/2026). SCR-05 é checada pelo calendário: término antes de início + 1 mês.
 */
export const SPRINT_LENGTH_MIN_DAYS = 1;
export const SPRINT_LENGTH_MAX_DAYS = 30;

// ---------- Ferramentas de gestão (fatia 8) ----------
/** Ishikawa (§7.3): 6M. */
export const ISHIKAWA_CATEGORIES = ["method", "machine", "manpower", "material", "measurement", "environment"] as const;
export type IshikawaCategory = (typeof ISHIKAWA_CATEGORIES)[number];
export const ISHIKAWA_CATEGORY_LABELS: Record<IshikawaCategory, string> = {
  method: "Método",
  machine: "Máquina",
  manpower: "Mão de obra",
  material: "Material",
  measurement: "Medida",
  environment: "Meio ambiente",
};
export const ISHIKAWA_STATUSES = ["open", "closed"] as const;
export type IshikawaStatus = (typeof ISHIKAWA_STATUSES)[number];
/** Entidades com matriz GUT nesta fatia (cartão do Quadro Operacional na fatia 11). */
export const GUT_ENTITIES = ["risk", "issue"] as const;
export type GutEntity = (typeof GUT_ENTITIES)[number];

// ---------- Ferramentas de gestão II (fatia 8b) ----------

/** Vínculo de documento (§7.1): entrega, gate, decisão, risco; despesa (anexo, pendência da 5a). */
export const DOCUMENT_LINK_TYPES = ["deliverable", "gate", "decision", "risk", "expense"] as const;
export type DocumentLinkType = (typeof DOCUMENT_LINK_TYPES)[number];
/** Anexos: até 50 MB por arquivo (§13). */
export const DOCUMENT_MAX_BYTES = 50 * 1024 * 1024;
export const GATE_CODES = ["g1", "g2", "g3", "g4"] as const;
export type GateCode = (typeof GATE_CODES)[number];
export const GATE_STATUSES = ["pending", "approved"] as const;
export type GateStatus = (typeof GATE_STATUSES)[number];
/** Project Model Canvas (§7.3): 13 blocos clássicos (decisão do Igor, 08/12/2026). */
export const CANVAS_TEXT_BLOCKS = [
  "justifications", "smartObjective", "benefits", "product", "requirements", "stakeholders",
  "team", "assumptions", "deliverableGroups", "constraints", "risks", "costs",
] as const;
export type CanvasTextBlock = (typeof CANVAS_TEXT_BLOCKS)[number];

// ---------- Fatia 11: Quadro Operacional (§6.2) ----------

/** Papel no quadro (decisão do Igor, 10/12/2026): Responsável configura; Membro trabalha nos cartões. */
export const OPS_BOARD_ROLES = ["owner", "member"] as const;
export type OpsBoardRole = (typeof OPS_BOARD_ROLES)[number];
export const OPS_BOARD_ROLE_LABELS: Record<OpsBoardRole, string> = { owner: "Responsável", member: "Membro" };
/** Prioridade do cartão: as mesmas quatro da issue. */
export const OPS_CARD_PRIORITIES = ISSUE_PRIORITIES;
export type OpsCardPriority = IssuePriority;
/** Valores do enum gut_entity no banco: a GUT do cartão mora fora de projeto. */
export const GUT_DB_ENTITIES = ["risk", "issue", "ops_card"] as const;
/** Colunas do quadro novo (decisão do Igor, 10/12/2026). */
export const OPS_DEFAULT_COLUMNS = [
  { name: "A fazer", isDone: false },
  { name: "Em andamento", isDone: false },
  { name: "Concluído", isDone: true },
] as const;
/** Vazão: semanas mostradas. */
export const OPS_THROUGHPUT_WEEKS = 12;
