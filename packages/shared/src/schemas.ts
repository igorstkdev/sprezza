import { z } from "zod";
import {
  ABSENCE_REASONS,
  OPS_BOARD_ROLES,
  OPS_CARD_PRIORITIES,
  BACKLOG_ITEM_KINDS,
  DENSITIES,
  ESTIMATION_MODES,
  SPRINT_LENGTH_MAX_DAYS,
  SPRINT_LENGTH_MIN_DAYS,
  EXPENSE_CATEGORIES,
  ISSUE_KINDS,
  ISSUE_PRIORITIES,
  ISHIKAWA_CATEGORIES,
  ISSUE_STATUSES,
  RACI_LETTERS,
  RISK_STATUSES,
  RISK_STRATEGIES,
  DEPENDENCY_TYPES,
  GLOBAL_ROLES,
  PROJECT_ROLES,
  PROJECT_TYPES,
  TASK_KINDS,
  TASK_STATUSES,
  THEMES,
  WBS_KINDS,
  CANVAS_TEXT_BLOCKS,
  DOCUMENT_LINK_TYPES,
  GATE_CODES,
} from "./enums.js";
import { PASSWORD_MIN_LENGTH, CORRECTION_REASON_MIN } from "./rules.js";

export const loginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH);

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string(),
});

export const personInputSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  jobTitle: z.string().trim().nullish(),
  department: z.string().trim().nullish(),
  hoursPerWeek: z.number().positive().max(168).optional(),
  active: z.boolean().optional(),
});
export type PersonInput = z.infer<typeof personInputSchema>;

const isoDate = z.iso.date();

/** Rate card (§2.1): exatamente um entre pessoa e cargo; vigência de/até. */
export const rateCardInputSchema = z
  .object({
    personId: z.string().uuid().nullish(),
    jobTitle: z.string().trim().min(1).nullish(),
    hourlyRate: z.number().positive(),
    validFrom: isoDate,
    validTo: isoDate.nullish(),
  })
  .refine((v) => Boolean(v.personId) !== Boolean(v.jobTitle), {
    message: "Informe a pessoa ou o cargo, não os dois",
    path: ["personId"],
  })
  .refine((v) => !v.validTo || v.validTo >= v.validFrom, {
    message: "A vigência termina antes de começar",
    path: ["validTo"],
  });
export type RateCardInput = z.infer<typeof rateCardInputSchema>;
/** Edição: pessoa e cargo não mudam; muda valor e vigência. */
export const rateCardUpdateSchema = z.object({
  hourlyRate: z.number().positive().optional(),
  validFrom: isoDate.optional(),
  validTo: isoDate.nullish(),
});
export type RateCardUpdate = z.infer<typeof rateCardUpdateSchema>;

export const absenceInputSchema = z
  .object({
    personId: z.string().uuid(),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.enum(ABSENCE_REASONS),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "O fim é anterior ao início", path: ["endDate"] });
export type AbsenceInput = z.infer<typeof absenceInputSchema>;

/** Membro do projeto: papel + % de alocação + período (§2.1). */
export const memberInputSchema = z.object({
  personId: z.string().uuid(),
  role: z.enum(PROJECT_ROLES),
  allocationPct: z.number().min(0).nullish(),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
});
export type MemberInput = z.infer<typeof memberInputSchema>;
export const memberUpdateSchema = memberInputSchema.omit({ personId: true, role: true }).partial();
export type MemberUpdate = z.infer<typeof memberUpdateSchema>;

/** Apontamento de horas. personId é opcional e, se vier, tem de ser o próprio. */
export const timeEntryInputSchema = z.object({
  projectId: z.string().uuid(),
  /** Exatamente um alvo: tarefa (fatia 3) ou item de backlog (fatia 6); cartão na fatia 11. */
  taskId: z.string().uuid().optional(),
  backlogItemId: z.string().uuid().optional(),
  personId: z.string().uuid().optional(),
  workDate: isoDate,
  hours: z.number().positive(),
  description: z.string().trim().nullish(),
});
export type TimeEntryInput = z.infer<typeof timeEntryInputSchema>;
export const timeEntryUpdateSchema = z.object({
  taskId: z.string().uuid().optional(),
  backlogItemId: z.string().uuid().optional(),
  workDate: isoDate.optional(),
  hours: z.number().positive().optional(),
  description: z.string().trim().nullish(),
});
export type TimeEntryUpdate = z.infer<typeof timeEntryUpdateSchema>;

/** Aviso que não bloqueia (regras de nível Alerta, ex.: NUC-06). */
export interface RuleWarning {
  code: string;
  message: string;
}

export const createUserSchema = z.object({
  personId: z.string().uuid(),
  username: z.string().trim().min(1),
  globalRole: z.enum(GLOBAL_ROLES),
  temporaryPassword: z.string(),
});

export const updateRoleSchema = z.object({
  globalRole: z.enum(GLOBAL_ROLES),
  /** GRP-01: abrangência do PMO (null = o grupo inteiro). */
  companyScopeId: z.string().uuid().nullish(),
});
export const resetPasswordSchema = z.object({ temporaryPassword: z.string() });

export const preferencesSchema = z.object({
  theme: z.enum(THEMES).optional(),
  density: z.enum(DENSITIES).optional(),
});

export const correctionSchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().uuid(),
  changes: z.record(z.string(), z.unknown()),
  reason: z.string(),
});
export type CorrectionInput = z.infer<typeof correctionSchema>;
export { CORRECTION_REASON_MIN };

/** Usuário como a API devolve: nunca contém password_hash (NUC-02). */
export interface PublicUser {
  id: string;
  personId: string;
  personName: string;
  username: string;
  globalRole: (typeof GLOBAL_ROLES)[number];
  mustChangePassword: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  active: boolean;
  theme: (typeof THEMES)[number];
  density: (typeof DENSITIES)[number];
  /** GRP-01: empresa do PMO de empresa (null = grupo). */
  companyScopeId: string | null;
  homePage: string | null;
  hasAvatar: boolean;
  avatarVersion: string;
}

// ---------- fatia 3: projeto Simples ----------

/** Criação de projeto: Simples (fatia 3) e Tradicional (fatia 4). */
export const projectInputSchema = z.object({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1),
  type: z.enum(PROJECT_TYPES),
  responsiblePersonId: z.string().uuid().nullish(),
  /** Tradicional: patrocinador e gerente obrigatórios. */
  sponsorPersonId: z.string().uuid().nullish(),
  managerPersonId: z.string().uuid().nullish(),
  department: z.string().trim().nullish(),
  description: z.string().trim().nullish(),
  /** Fatia 8: etiquetas, usadas na sugestão de lições (FER-07). */
  tags: z.array(z.string().trim().min(1)).max(30).default([]),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
  /** Scrum (fatia 6): PO e SM obrigatórios, uma pessoa em cada (SCR-01). */
  productOwnerPersonId: z.string().uuid().nullish(),
  scrumMasterPersonId: z.string().uuid().nullish(),
  developerPersonIds: z.array(z.string().uuid()).max(100).default([]),
  /** GRP-03: empresa líder do projeto (PMO de empresa: sempre a dele). */
  companyId: z.string().uuid().nullish(),
  sprintLengthDays: z.number().int().min(SPRINT_LENGTH_MIN_DAYS).max(SPRINT_LENGTH_MAX_DAYS).default(14),
  estimation: z.enum(ESTIMATION_MODES).default("points"),
  pointsSequence: z.array(z.number().positive()).min(2).max(20).optional(),
});
export type ProjectInput = z.infer<typeof projectInputSchema>;

/** Tarefa do Simples (§6.1). SIM-01 é checado no serviço para recusar com o código. */
export const taskInputSchema = z.object({
  name: z.string().trim().min(1),
  groupName: z.string().trim().nullish(),
  responsiblePersonId: z.string().uuid().nullish(),
  plannedStart: isoDate.nullish(),
  plannedFinish: isoDate.nullish(),
  simpleStatusId: z.string().uuid().optional(),
  percentComplete: z.number().min(0).max(100).nullish(),
  notes: z.string().nullish(),
  /** "Depois de": antecessoras, só fim-início sem defasagem. */
  predecessorIds: z.array(z.string().uuid()).optional(),
  /** Posição na grade: logo depois desta tarefa (null = no topo). Omitido = no fim. */
  afterTaskId: z.string().uuid().nullish(),
});
export type TaskInput = z.infer<typeof taskInputSchema>;
export const taskUpdateSchema = taskInputSchema.omit({ afterTaskId: true }).partial();
export type TaskUpdate = z.infer<typeof taskUpdateSchema>;
export const taskMoveSchema = z.object({ afterTaskId: z.string().uuid().nullable() });

export const simpleStatusInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  category: z.enum(TASK_STATUSES),
});
export const simpleStatusUpdateSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  /** Imutável depois de criado: só para recusar com explicação. */
  category: z.enum(TASK_STATUSES).optional(),
  isDefault: z.literal(true).optional(),
  position: z.number().int().min(0).optional(),
});

/** Campos da tarefa que uma coluna da planilha pode alimentar. */
export const IMPORT_FIELDS = [
  "code",
  "name",
  "responsible",
  "start",
  "finish",
  "status",
  "percent",
  "after",
  "group",
  "notes",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  code: "Código",
  name: "Tarefa",
  responsible: "Responsável",
  start: "Início",
  finish: "Término",
  status: "Status",
  percent: "%",
  after: "Depois de",
  group: "Grupo/fase",
  notes: "Observação",
};

export const importPreviewSchema = z
  .object({
    text: z.string().optional(),
    fileName: z.string().optional(),
    fileBase64: z.string().optional(),
  })
  .refine((v) => Boolean(v.text) !== Boolean(v.fileBase64), { message: "Envie o texto colado ou um arquivo" });

export const importSchema = z.object({
  rows: z.array(z.array(z.string())).min(1).max(5000),
  mapping: z.partialRecord(z.enum(IMPORT_FIELDS), z.number().int().min(0)).refine((m) => m.name !== undefined, {
    message: "Mapeie a coluna do nome da tarefa",
  }),
});
export type ImportInput = z.infer<typeof importSchema>;

// ---------- fatia 4: Tradicional (TAP, EAP, cronograma) ----------

const text = z.string().trim().nullish();

/** Marco principal do TAP (§4.2). */
export const charterMilestoneSchema = z.object({
  name: z.string().trim().min(1),
  date: isoDate,
});

/**
 * Rascunho do TAP (§4.2). Tudo opcional: a completude é checada só ao
 * aprovar e no gate G1 (TRD-01), que listam o que falta.
 */
export const charterInputSchema = z.object({
  objective: text,
  justification: text,
  macroScope: text,
  outOfScope: text,
  assumptions: text,
  constraints: text,
  keyMilestones: z.array(charterMilestoneSchema).optional(),
  estimatedBudget: z.number().nonnegative().nullish(),
  keyStakeholders: text,
  successCriteria: text,
});
export type CharterInput = z.infer<typeof charterInputSchema>;

/** Nó da EAP: Fase (raiz) → Entrega → Pacote de trabalho. */
export const wbsNodeInputSchema = z.object({
  kind: z.enum(WBS_KINDS),
  parentId: z.string().uuid().nullish(),
  name: z.string().trim().min(1),
  responsiblePersonId: z.string().uuid().nullish(),
  acceptanceCriteria: text,
  dictionary: text,
  /** Posição entre os irmãos: logo depois deste nó (null = primeiro). Omitido = no fim. */
  afterNodeId: z.string().uuid().nullish(),
});
export type WbsNodeInput = z.infer<typeof wbsNodeInputSchema>;
export const wbsNodeUpdateSchema = wbsNodeInputSchema.pick({
  name: true,
  responsiblePersonId: true,
  acceptanceCriteria: true,
  dictionary: true,
}).partial();
export type WbsNodeUpdate = z.infer<typeof wbsNodeUpdateSchema>;
export const wbsMoveSchema = z.object({ afterNodeId: z.string().uuid().nullable() });

/**
 * Tarefa do Tradicional. Datas não são digitadas: vêm do CPM (decisão do
 * Igor, 04/12/2026). Duração em dias úteis inteiros; marco = 0.
 */
export const traditionalTaskInputSchema = z.object({
  wbsNodeId: z.string().uuid(),
  name: z.string().trim().min(1),
  kind: z.enum(TASK_KINDS).default("task"),
  durationDays: z.number().int().min(0).max(3650),
  responsiblePersonId: z.string().uuid().nullish(),
  plannedHours: z.number().nonnegative().nullish(),
  plannedCost: z.number().nonnegative().nullish(),
  notes: z.string().nullish(),
  afterTaskId: z.string().uuid().nullish(),
});
export type TraditionalTaskInput = z.infer<typeof traditionalTaskInputSchema>;
export const traditionalTaskUpdateSchema = traditionalTaskInputSchema
  .omit({ afterTaskId: true, kind: true })
  .partial();
export type TraditionalTaskUpdate = z.infer<typeof traditionalTaskUpdateSchema>;

/** Dependência TI/II/TT/IT com defasagem em dias úteis (§4.3). */
export const dependencyInputSchema = z.object({
  predecessorId: z.string().uuid(),
  successorId: z.string().uuid(),
  type: z.enum(DEPENDENCY_TYPES),
  lagDays: z.number().int().min(-3650).max(3650).default(0),
});
export type DependencyInput = z.infer<typeof dependencyInputSchema>;
export const dependencyUpdateSchema = dependencyInputSchema.pick({ type: true, lagDays: true }).partial();

/** Promoção Simples → Tradicional (SIM-05). */
export const promoteSchema = z.object({
  sponsorPersonId: z.string().uuid(),
  managerPersonId: z.string().uuid(),
  /** Obrigatória se o projeto ainda não tem data de início. */
  startDate: isoDate.nullish(),
});
export type PromoteInput = z.infer<typeof promoteSchema>;

/**
 * Troca de patrocinador ou gerente do Tradicional (decisão do Igor, 04/12/2026):
 * só o PMO, como ação própria auditada, com motivo.
 */
export const requiredRolesSchema = z.object({
  sponsorPersonId: z.string().uuid().optional(),
  managerPersonId: z.string().uuid().optional(),
  reason: z.string().default(""),
});
export type RequiredRolesInput = z.infer<typeof requiredRolesSchema>;

// ---------- Tradicional II (fatia 5a) ----------

/**
 * Avanço físico (TRD-09/11). Decisão do Igor (05/12/2026): status derivado —
 * início real → em andamento; término real com 100% → concluída.
 */
export const progressSchema = z.object({
  percent: z.number().min(0).max(100).optional(),
  actualStart: isoDate.nullish(),
  actualFinish: isoDate.nullish(),
});
export type ProgressInput = z.infer<typeof progressSchema>;

/** Referência a um item criado por uma operação anterior da mesma CR: "new:<índice>". */
const ref = z.string().regex(/^(new:\d{1,3}|[0-9a-f-]{36})$/i, "Id ou new:<índice da operação>");

/**
 * Operações de uma change request (decisão do Igor, 05/12/2026). Aplicadas na
 * ordem, só quando a CR é aprovada.
 */
export const crOperationSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("update_task"),
    taskId: z.string().uuid(),
    name: z.string().trim().min(1).optional(),
    durationDays: z.number().int().min(0).max(3650).optional(),
    plannedHours: z.number().nonnegative().nullish(),
    plannedCost: z.number().nonnegative().nullish(),
    responsiblePersonId: z.string().uuid().nullish(),
  }),
  z.object({
    op: z.literal("create_task"),
    wbsNodeId: ref,
    name: z.string().trim().min(1),
    kind: z.enum(TASK_KINDS).default("task"),
    durationDays: z.number().int().min(0).max(3650),
    plannedHours: z.number().nonnegative().nullish(),
    plannedCost: z.number().nonnegative().nullish(),
    responsiblePersonId: z.string().uuid().nullish(),
    /** TRD-11: retrabalho de uma tarefa concluída. */
    reworkOfTaskId: z.string().uuid().nullish(),
  }),
  z.object({ op: z.literal("cancel_task"), taskId: z.string().uuid() }),
  /** TRD-14 (fatia 5b): cancela as tarefas abertas da entrega e marca a entrega como cancelada por esta CR. */
  z.object({ op: z.literal("cancel_deliverable"), wbsNodeId: z.string().uuid() }),
  z.object({
    op: z.literal("add_dependency"),
    predecessorId: ref,
    successorId: ref,
    type: z.enum(DEPENDENCY_TYPES),
    lagDays: z.number().int().min(-3650).max(3650).default(0),
  }),
  z.object({ op: z.literal("remove_dependency"), dependencyId: z.string().uuid() }),
  z.object({
    op: z.literal("create_wbs_node"),
    kind: z.enum(WBS_KINDS),
    parentId: ref.nullish(),
    name: z.string().trim().min(1),
    responsiblePersonId: z.string().uuid().nullish(),
    acceptanceCriteria: text,
    dictionary: text,
  }),
  /** HIB-01 (fatia 7): muda o modo de execução de um pacote depois do G2. Para ágil, os dados da tarefa-bloco. */
  z.object({
    op: z.literal("set_execution_mode"),
    wbsNodeId: z.string().uuid(),
    mode: z.enum(["predictive", "agile"]),
    durationDays: z.number().int().min(1).max(3650).optional(),
    plannedHours: z.number().nonnegative().nullish(),
    plannedCost: z.number().nonnegative().nullish(),
    responsiblePersonId: z.string().uuid().nullish(),
  }),
  z.object({
    op: z.literal("update_wbs_node"),
    wbsNodeId: z.string().uuid(),
    name: z.string().trim().min(1).optional(),
    responsiblePersonId: z.string().uuid().nullish(),
    acceptanceCriteria: text,
    dictionary: text,
  }),
]);
export type CrOperation = z.infer<typeof crOperationSchema>;

export const changeRequestInputSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  justification: z.string().trim().min(1),
  alternatives: text,
  operations: z.array(crOperationSchema).max(200),
});
export type ChangeRequestInput = z.infer<typeof changeRequestInputSchema>;
export const changeRequestUpdateSchema = changeRequestInputSchema.partial();
export type ChangeRequestUpdate = z.infer<typeof changeRequestUpdateSchema>;
export const crDecisionSchema = z.object({ note: z.string().trim().default("") });

/** FER-01 (decisão do Igor, 08/12/2026): dados da issue pedidos ao marcar o risco como ocorrido. */
export const occurrenceIssueSchema = z.object({
  title: z.string().trim().min(1),
  description: text,
  priority: z.enum(ISSUE_PRIORITIES),
  ownerPersonId: z.string().uuid().nullish(),
  dueDate: isoDate.nullish(),
});
export type OccurrenceIssueInput = z.infer<typeof occurrenceIssueSchema>;

const score = z.number().int().min(1).max(5);
export const riskInputSchema = z.object({
  title: z.string().trim().min(1),
  description: text,
  category: text,
  probability: score,
  impact: score,
  strategy: z.enum(RISK_STRATEGIES).nullish(),
  responsePlan: text,
  trigger: text,
  ownerPersonId: z.string().uuid().nullish(),
  dueDate: isoDate.nullish(),
  costImpact: z.number().nullish(),
  scheduleImpactDays: z.number().int().nullish(),
  residualProbability: score.nullish(),
  residualImpact: score.nullish(),
  status: z.enum(RISK_STATUSES).optional(),
  /** Obrigatório quando status = transferred (decisão do Igor, 07/12/2026). */
  transferredTo: text,
  /** FER-01: obrigatório quando o risco passa a ocorrido. */
  occurrenceIssue: occurrenceIssueSchema.optional(),
});
export type RiskInput = z.infer<typeof riskInputSchema>;
export const riskUpdateSchema = riskInputSchema.partial();
export type RiskUpdate = z.infer<typeof riskUpdateSchema>;

/** Uma célula do RACI; letter null limpa a célula. FER-06: só pessoa cadastrada. */
export const raciCellSchema = z.object({
  wbsNodeId: z.string().uuid(),
  personId: z.string().uuid(),
  letter: z.enum(RACI_LETTERS).nullable(),
});
export type RaciCellInput = z.infer<typeof raciCellSchema>;

export const expenseInputSchema = z.object({
  spentOn: isoDate,
  amount: z.number().positive(),
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().trim().min(1),
  wbsNodeId: z.string().uuid().nullish(),
  /** Fatia 8b: documento do projeto como comprovante. */
  documentId: z.string().uuid().nullish(),
});
export type ExpenseInput = z.infer<typeof expenseInputSchema>;
// ---------- Tradicional II (fatia 5b) ----------

export const issueInputSchema = z.object({
  title: z.string().trim().min(1),
  kind: z.enum(ISSUE_KINDS).default("issue"),
  description: text,
  priority: z.enum(ISSUE_PRIORITIES).default("medium"),
  status: z.enum(ISSUE_STATUSES).optional(),
  ownerPersonId: z.string().uuid().nullish(),
  dueDate: isoDate.nullish(),
  impact: text,
  resolution: text,
  category: text,
  riskId: z.string().uuid().nullish(),
  taskId: z.string().uuid().nullish(),
  /** Scrum (fatia 6): impedimento da sprint e item afetado. */
  sprintId: z.string().uuid().nullish(),
  backlogItemId: z.string().uuid().nullish(),
  /** Obrigatório quando status = transferred. */
  transferredTo: text,
});
export type IssueInput = z.infer<typeof issueInputSchema>;
export const issueUpdateSchema = issueInputSchema
  .omit({ kind: true, priority: true })
  .extend({ priority: z.enum(ISSUE_PRIORITIES) })
  .partial();
export type IssueUpdate = z.infer<typeof issueUpdateSchema>;

export const lessonInputSchema = z.object({
  situation: z.string().trim().min(1),
  impact: z.string().trim().min(1),
  recommendation: z.string().trim().min(1),
  category: text,
  phase: text,
  tags: z.array(z.string().trim().min(1)).max(30).default([]),
});
export type LessonInput = z.infer<typeof lessonInputSchema>;
export const lessonUpdateSchema = lessonInputSchema.omit({ tags: true }).extend({ tags: z.array(z.string().trim().min(1)).max(30) }).partial();
export type LessonUpdate = z.infer<typeof lessonUpdateSchema>;

export const closureTermInputSchema = z.object({
  summary: text,
  resultsVsObjectives: text,
});
export type ClosureTermInput = z.infer<typeof closureTermInputSchema>;

// ---------- Scrum (fatia 6) ----------

/** Troca de PO ou SM (decisão do Igor, 07/12/2026): só o PMO, com motivo. */
export const scrumRolesSchema = z.object({
  productOwnerPersonId: z.string().uuid().optional(),
  scrumMasterPersonId: z.string().uuid().optional(),
  reason: z.string().default(""),
});
export type ScrumRolesInput = z.infer<typeof scrumRolesSchema>;

/** Práticas opcionais do projeto (§3.6), editadas pelo PO, SM ou PMO. */
export const scrumPracticesSchema = z.object({
  sprintLengthDays: z.number().int().min(SPRINT_LENGTH_MIN_DAYS).max(SPRINT_LENGTH_MAX_DAYS).optional(),
  estimation: z.enum(ESTIMATION_MODES).optional(),
  pointsSequence: z.array(z.number().positive()).min(2).max(20).optional(),
});
export type ScrumPracticesInput = z.infer<typeof scrumPracticesSchema>;

export const productGoalInputSchema = z.object({ text: z.string().trim().min(1) });
export const productGoalCloseSchema = z.object({ outcome: z.enum(["achieved", "abandoned"]) });

/** Nova versão da DoD: lista de critérios (o servidor dá os ids). */
export const dodInputSchema = z.object({
  criteria: z.array(z.string().trim().min(1)).min(1).max(50),
});
export type DodInput = z.infer<typeof dodInputSchema>;

export const backlogItemInputSchema = z.object({
  title: z.string().trim().min(1),
  kind: z.enum(BACKLOG_ITEM_KINDS).default("story"),
  description: text,
  acceptanceCriteria: text,
  estimate: z.number().positive().nullish(),
  parentId: z.string().uuid().nullish(),
  /** SCR-19: defeito de item Feito vira item novo vinculado. */
  defectOfItemId: z.string().uuid().nullish(),
});
export type BacklogItemInput = z.infer<typeof backlogItemInputSchema>;
export const backlogItemUpdateSchema = backlogItemInputSchema.omit({ defectOfItemId: true }).partial();
export type BacklogItemUpdate = z.infer<typeof backlogItemUpdateSchema>;
export const backlogMoveSchema = z.object({ afterItemId: z.string().uuid().nullable() });
/** Critérios da DoD marcados no item (ids da versão vigente). */
export const dodChecksSchema = z.object({ checked: z.array(z.string()).max(50) });
/** Movimento dentro da sprint (§3.4): A fazer ↔ Em andamento; Feito tem rota própria. */
export const itemWorkStatusSchema = z.object({ status: z.enum(["todo", "in_progress"]) });

export const sprintPlanningSchema = z.object({
  goal: text,
  plan: text,
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
});
export type SprintPlanningInput = z.infer<typeof sprintPlanningSchema>;
export const sprintAddItemSchema = z.object({
  backlogItemId: z.string().uuid(),
  /** SCR-08: obrigatório durante a execução; só o PO registra. */
  renegotiationNote: text,
});
export const sprintEventInputSchema = z.object({
  heldOn: isoDate,
  durationMinutes: z.number().int().positive().max(24 * 60),
  notes: text,
});
export type SprintEventInput = z.infer<typeof sprintEventInputSchema>;
export const reviewInputSchema = sprintEventInputSchema.extend({
  presentedItemIds: z.array(z.string().uuid()).max(200).default([]),
  feedback: text,
  backlogAdjustments: text,
});
export type ReviewInput = z.infer<typeof reviewInputSchema>;
export const retroInputSchema = sprintEventInputSchema.extend({
  wentWell: text,
  toImprove: text,
  actions: z
    .array(z.object({ description: z.string().trim().min(1), ownerPersonId: z.string().uuid().nullish() }))
    .max(30)
    .default([]),
});
export type RetroInput = z.infer<typeof retroInputSchema>;
export const sprintCancelSchema = z.object({ reason: z.string().default("") });
/** SCR-17: liga a ação da Retro a um item do backlog. */
export const retroActionLinkSchema = z.object({ backlogItemId: z.string().uuid().nullable() });
export const retroActionStatusSchema = z.object({ status: z.enum(["open", "done"]) });

/** HIB-01 / HIB-06 (fatia 7): pacote de trabalho do Híbrido em execução ágil ou preditiva. */
export const executionModeInputSchema = z.object({
  mode: z.enum(["predictive", "agile"]),
  /** Tarefa-bloco do pacote ágil (decisão do Igor, 08/12/2026). */
  durationDays: z.number().int().min(1).max(3650).optional(),
  plannedHours: z.number().nonnegative().nullish(),
  plannedCost: z.number().nonnegative().nullish(),
  responsiblePersonId: z.string().uuid().nullish(),
});
export type ExecutionModeInput = z.infer<typeof executionModeInputSchema>;

/** Time do pacote ágil: PO, SM e Developers (pessoas membros do projeto). Troca de PO/SM depois da 1ª sprint: só o PMO, com motivo. */
export const packageTeamInputSchema = z.object({
  productOwnerPersonId: z.string().uuid().nullish(),
  scrumMasterPersonId: z.string().uuid().nullish(),
  developerPersonIds: z.array(z.string().uuid()).max(100).optional(),
  sprintLengthDays: z.number().int().min(SPRINT_LENGTH_MIN_DAYS).max(SPRINT_LENGTH_MAX_DAYS).optional(),
  estimation: z.enum(ESTIMATION_MODES).optional(),
  reason: z.string().trim().optional(),
});
export type PackageTeamInput = z.infer<typeof packageTeamInputSchema>;

// ---------- Ferramentas de gestão (fatia 8) ----------


export const decisionInputSchema = z.object({
  title: z.string().trim().min(1),
  context: text,
  options: z.array(z.string().trim().min(1)).max(20).default([]),
  decision: z.string().trim().min(1),
  rationale: text,
  decidedByPersonId: z.string().uuid().nullish(),
  decidedOn: isoDate,
  impact: text,
  /** Fatia 8b: decisão tomada num gate do projeto. */
  gateId: z.string().uuid().nullish(),
});
export type DecisionInput = z.infer<typeof decisionInputSchema>;
export const decisionUpdateSchema = decisionInputSchema.omit({ options: true }).extend({ options: z.array(z.string().trim().min(1)).max(20) }).partial();
export type DecisionUpdate = z.infer<typeof decisionUpdateSchema>;

const level = z.number().int().min(1).max(5);
/** Parte interessada: pessoa cadastrada ou externa, nunca as duas (FER-06 vale para a pessoa interna). */
export const stakeholderInputSchema = z.object({
  personId: z.string().uuid().nullish(),
  externalName: text,
  organization: text,
  interest: level,
  influence: level,
  engagementStrategy: text,
});
export type StakeholderInput = z.infer<typeof stakeholderInputSchema>;
export const stakeholderUpdateSchema = stakeholderInputSchema.partial();
export type StakeholderUpdate = z.infer<typeof stakeholderUpdateSchema>;

export const ishikawaCauseSchema = z.object({
  category: z.enum(ISHIKAWA_CATEGORIES),
  text: z.string().trim().min(1),
  whys: z.array(z.string().trim().min(1)).max(5).default([]),
});
export type IshikawaCause = z.infer<typeof ishikawaCauseSchema>;
export const ishikawaCreateSchema = z.object({ issueId: z.string().uuid(), problem: text });
export type IshikawaCreateInput = z.infer<typeof ishikawaCreateSchema>;
export const ishikawaUpdateSchema = z
  .object({
    problem: z.string().trim().min(1),
    causes: z.array(ishikawaCauseSchema).max(60),
    confirmedCause: text,
    actionDescription: text,
    actionOwnerPersonId: z.string().uuid().nullish(),
    actionDueDate: isoDate.nullish(),
    actionTaskId: z.string().uuid().nullish(),
  })
  .partial();
export type IshikawaUpdate = z.infer<typeof ishikawaUpdateSchema>;

export const gutInputSchema = z.object({ gravity: level, urgency: level, trend: level });
export type GutInput = z.infer<typeof gutInputSchema>;

// ---------- Ferramentas de gestão II (fatia 8b) ----------

/** Campos de texto do upload de documento (multipart). */
export const documentCreateSchema = z.object({
  title: z.string().trim().min(1),
  folder: z.string().trim().max(200).default(""),
  linkedType: z.enum(DOCUMENT_LINK_TYPES).nullish(),
  linkedId: z.string().uuid().nullish(),
});
export type DocumentCreate = z.infer<typeof documentCreateSchema>;
export const documentUpdateSchema = z.object({
  title: z.string().trim().min(1).optional(),
  folder: z.string().trim().max(200).optional(),
  linkedType: z.enum(DOCUMENT_LINK_TYPES).nullable().optional(),
  linkedId: z.string().uuid().nullable().optional(),
});
export type DocumentUpdate = z.infer<typeof documentUpdateSchema>;

export const gateCodeSchema = z.enum(GATE_CODES);
export const gateEvidenceSchema = z.object({ documentIds: z.array(z.string().uuid()).min(1).max(50) });

/** Project Model Canvas: 12 blocos de texto, Linha do tempo (marcos) e valor estimado dos Custos. */
const canvasText = z.string().trim().max(4000).nullish();
export const canvasBlocksSchema = z
  .object(Object.fromEntries(CANVAS_TEXT_BLOCKS.map((k) => [k, canvasText])) as Record<(typeof CANVAS_TEXT_BLOCKS)[number], typeof canvasText>)
  .extend({
    timeline: z.array(charterMilestoneSchema).max(50).nullish(),
    costEstimate: z.number().nonnegative().nullable().optional(),
  })
  .strict();
export type CanvasBlocks = z.infer<typeof canvasBlocksSchema>;

// ---------- Fatia 9a: saúde declarada e pesos do Índice de Aderência ----------

export const declareHealthSchema = z.object({
  level: z.enum(["green", "amber", "red"]),
  reason: z.string().trim(),
});
export type DeclareHealthInput = z.infer<typeof declareHealthSchema>;
/** Retirar a declaração também pede justificativa (decisão do Igor, 09/12/2026). */
export const withdrawHealthSchema = z.object({ reason: z.string().trim().default("") }).default({ reason: "" });
export type WithdrawHealthInput = z.infer<typeof withdrawHealthSchema>;

/** Pesos parciais: o que não vier mantém o valor atual. Inteiros de 0 a 100. */
export const adherenceWeightsSchema = z
  .object({
    correction: z.number().int().min(0).max(100),
    ignoredAlert: z.number().int().min(0).max(100),
    staleTask: z.number().int().min(0).max(100),
    timeboxOverrun: z.number().int().min(0).max(100),
    repeatedBlock: z.number().int().min(0).max(100),
  })
  .partial()
  .strict();
export type AdherenceWeightsInput = z.infer<typeof adherenceWeightsSchema>;

// ---------- Fatia 9b: portfólio, programa, painel do PMO e encerramento do Scrum ----------

export const portfolioInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().nullish(),
});
export type PortfolioInput = z.infer<typeof portfolioInputSchema>;
export const portfolioUpdateSchema = portfolioInputSchema.partial().strict();
export type PortfolioUpdate = z.infer<typeof portfolioUpdateSchema>;

/** Programa ligado a um portfólio (decisão do Igor, 09/12/2026). */
export const programInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  portfolioId: z.string().uuid(),
});
export type ProgramInput = z.infer<typeof programInputSchema>;
export const programUpdateSchema = programInputSchema.partial().strict();
export type ProgramUpdate = z.infer<typeof programUpdateSchema>;

export const projectProgramSchema = z.object({ programId: z.string().uuid().nullable() });

export const dashboardFilterSchema = z.object({
  portfolioId: z.string().uuid().optional(),
  programId: z.string().uuid().optional(),
  department: z.string().trim().min(1).optional(),
  type: z.enum(PROJECT_TYPES).optional(),
  managerId: z.string().uuid().optional(),
  health: z.enum(["green", "amber", "red", "n_a"]).optional(),
  projectId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
});
export type DashboardFilter = z.infer<typeof dashboardFilterSchema>;

/** Encerrar projeto Scrum: com Product Goal ativo, o PO diz o resultado. */
export const scrumCloseSchema = z.object({ goalOutcome: z.enum(["achieved", "abandoned"]).optional() }).default({});
export const projectCancelSchema = z.object({ reason: z.string().trim().default("") });

// ---------- Fatia 11: Quadro Operacional (§6.2) ----------

const opsTags = z.array(z.string().trim().min(1).max(40)).max(20);
/** Quadro novo. O PMO indica o Responsável; o Gestor que cria vira o Responsável. */
export const opsBoardInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  department: z.string().trim().max(120).nullish(),
  wipEnforced: z.boolean().default(false),
  ownerPersonId: z.string().uuid().nullish(),
  projectId: z.string().uuid().nullish(),
  /** GRP-03: empresa do quadro (PMO de empresa: sempre a dele). */
  companyId: z.string().uuid().nullish(),
});
export type OpsBoardInput = z.infer<typeof opsBoardInputSchema>;
export const opsBoardUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    department: z.string().trim().max(120).nullable(),
    wipEnforced: z.boolean(),
    projectId: z.string().uuid().nullable(),
  })
  .partial()
  .strict();
export type OpsBoardUpdate = z.infer<typeof opsBoardUpdateSchema>;
export const opsMemberInputSchema = z.object({ personId: z.string().uuid(), role: z.enum(OPS_BOARD_ROLES) });
export type OpsMemberInput = z.infer<typeof opsMemberInputSchema>;
export const opsColumnInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  wipLimit: z.number().int().min(1).max(999).nullish(),
  isDone: z.boolean().default(false),
});
export type OpsColumnInput = z.infer<typeof opsColumnInputSchema>;
export const opsColumnUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    wipLimit: z.number().int().min(1).max(999).nullable(),
    isDone: z.boolean(),
  })
  .partial()
  .strict();
export type OpsColumnUpdate = z.infer<typeof opsColumnUpdateSchema>;
export const opsColumnOrderSchema = z.object({ columnIds: z.array(z.string().uuid()).min(1).max(50) });
export const opsCardInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  requester: z.string().trim().max(120).nullish(),
  ownerPersonId: z.string().uuid().nullish(),
  priority: z.enum(OPS_CARD_PRIORITIES).default("medium"),
  dueDate: isoDate.nullish(),
  tags: opsTags.default([]),
});
export type OpsCardInput = z.infer<typeof opsCardInputSchema>;
export const opsCardUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    requester: z.string().trim().max(120).nullable(),
    ownerPersonId: z.string().uuid().nullable(),
    priority: z.enum(OPS_CARD_PRIORITIES),
    dueDate: isoDate.nullable(),
    tags: opsTags,
  })
  .partial()
  .strict();
export type OpsCardUpdate = z.infer<typeof opsCardUpdateSchema>;
export const opsCardMoveSchema = z.object({ columnId: z.string().uuid() });
/** Converter cartão em projeto: Simples ou Tradicional (§6.2). */
export const opsCardConvertSchema = projectInputSchema.extend({ type: z.enum(["simple", "traditional"]) });
export type OpsCardConvertInput = z.infer<typeof opsCardConvertSchema>;

// ---------- Pedido do Igor (14/12/2026): empresas do grupo, configurações e perfil ----------

/** CFG-02 / USR-09: imagem em data URL. O tamanho e o tipo são checados no servidor. */
const dataUrl = z.string().trim().max(800_000).regex(/^data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+$/, "Imagem inválida");

export const companyInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  shortName: z.string().trim().min(1).max(24),
  logo: dataUrl.nullish(),
});
export type CompanyInput = z.infer<typeof companyInputSchema>;
export const companyUpdateSchema = companyInputSchema.extend({ logo: dataUrl.nullable() }).partial().strict();
export type CompanyUpdate = z.infer<typeof companyUpdateSchema>;

/** GRP-02: empresa líder e participantes do projeto. */
export const projectCompaniesSchema = z.object({
  companyId: z.string().uuid().nullable(),
  participantIds: z.array(z.string().uuid()).max(50).default([]),
});
export type ProjectCompaniesInput = z.infer<typeof projectCompaniesSchema>;

export const APP_MODES = ["personal", "colab"] as const;
export type AppMode = (typeof APP_MODES)[number];
export const APP_MODE_LABELS: Record<AppMode, string> = { personal: "Pessoal", colab: "Colab" };

/** CFG-01: configuração do ambiente. */
export const orgSettingsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    mode: z.enum(APP_MODES),
    logo: dataUrl.nullable(),
  })
  .partial()
  .strict();
export type OrgSettingsInput = z.infer<typeof orgSettingsSchema>;

export const HOME_PAGES = ["/", "/projetos", "/quadros", "/painel", "/horas"] as const;

/** USR-09: o próprio perfil. */
export const profileUpdateSchema = z
  .object({
    email: z.string().trim().email().max(200),
    phone: z.string().trim().max(30).nullable(),
    bio: z.string().trim().max(500).nullable(),
    avatar: dataUrl.nullable(),
    homePage: z.enum(HOME_PAGES).nullable(),
  })
  .partial()
  .strict();
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;
