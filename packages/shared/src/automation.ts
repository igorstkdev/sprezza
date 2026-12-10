// Fatia 10: notificações (camada 2) e motor de automações sem editor (camada 3).
// Fonte: docs/spec/09-automacoes.md (§9.1, §9.2, AUT-01 a 05) e decisões do
// Igor de 10/12/2026 (docs/progresso.md).
import { z } from "zod";
import type { ProjectType } from "./enums.js";

// ---------- notificações (§9.2) ----------

export const NOTIFICATION_KINDS = [
  "assigned",
  "due_soon",
  "overdue",
  "sprint_goal_risk",
  "review_pending",
  "cr_approval",
  "gate_approval",
  "risk_critical",
  "issue_critical_overdue",
  "status_report",
  "alert_opened",
  "automation",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_CHANNELS = ["in_app", "email"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** AUT-05 (decisão do Igor, 10/12/2026): só as de aprovação pendente não podem ser silenciadas. */
export const APPROVAL_KINDS = ["cr_approval", "gate_approval"] as const satisfies readonly NotificationKind[];

export function isApprovalKind(kind: NotificationKind): boolean {
  return (APPROVAL_KINDS as readonly string[]).includes(kind);
}

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  assigned: "Tarefa ou item atribuído a mim",
  due_soon: "Prazo chegando",
  overdue: "Tarefa vencida",
  sprint_goal_risk: "Fim da sprint com o Sprint Goal em risco",
  review_pending: "Review aguardando registro",
  cr_approval: "Change request aguardando minha aprovação",
  gate_approval: "Gate aguardando aprovação do patrocinador",
  risk_critical: "Risco que virou crítico",
  issue_critical_overdue: "Issue crítica vencida",
  status_report: "Status report semanal",
  alert_opened: "Alerta aberto para mim",
  automation: "Aviso de automação",
};

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  in_app: "No sistema",
  email: "E-mail",
};

/** Prazo em X dias: padrão do projeto (escolha 5 aprovada em 10/12/2026). */
export const DUE_SOON_DEFAULT_DAYS = 2;
export const DUE_SOON_MAX_DAYS = 30;
/** Fim da sprint em 2 dias (§9.2). */
export const SPRINT_GOAL_RISK_DAYS = 2;
/** Status report: segunda-feira às 8h no fuso da organização (decisão do Igor, 10/12/2026). */
export const STATUS_REPORT_WEEKDAY = 1;
export const STATUS_REPORT_HOUR = 8;
/** Fila de e-mail: tentativas antes de desistir. */
export const MAIL_MAX_ATTEMPTS = 5;

// ---------- automações (camada 3, motor sem editor) ----------

/** AUT-04: cadeia de automações limitada a 3 níveis. */
export const AUTOMATION_MAX_DEPTH = 3;

export const AUTOMATION_TRIGGERS = ["task_created", "task_completed", "risk_became_critical", "issue_created"] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export const AUTOMATION_TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  task_created: "Quando uma tarefa ou item é criado",
  task_completed: "Quando uma tarefa é concluída",
  risk_became_critical: "Quando um risco vira crítico",
  issue_created: "Quando uma issue é registrada",
};

/**
 * Ações do catálogo. AUT-02: notificar, criar tarefa, atribuir e etiquetar não
 * mudam estado do método; "set_status" muda (só o Simples aceita).
 */
export const AUTOMATION_ACTIONS = ["notify", "create_task", "assign", "tag", "set_status"] as const;
export type AutomationActionKind = (typeof AUTOMATION_ACTIONS)[number];

export const AUTOMATION_ACTION_LABELS: Record<AutomationActionKind, string> = {
  notify: "Notificar",
  create_task: "Criar tarefa",
  assign: "Atribuir responsável",
  tag: "Etiquetar o projeto",
  set_status: "Mudar o status",
};

/** Ações que não mudam estado do método (AUT-02). */
export const STATELESS_ACTIONS = ["notify", "create_task", "assign", "tag"] as const satisfies readonly AutomationActionKind[];

/** Tipos com método: só ações sem mudança de estado (AUT-02). */
export const METHOD_PROJECT_TYPES = ["scrum", "traditional", "hybrid"] as const satisfies readonly ProjectType[];

export const AUTOMATION_RUN_STATUSES = ["ok", "refused", "loop_stopped", "error"] as const;
export type AutomationRunStatus = (typeof AUTOMATION_RUN_STATUSES)[number];

export const AUTOMATION_RUN_STATUS_LABELS: Record<AutomationRunStatus, string> = {
  ok: "Executada",
  refused: "Recusada",
  loop_stopped: "Cadeia interrompida",
  error: "Erro",
};

export interface AutomationTriggerDef {
  kind: AutomationTrigger;
  /** Filtro opcional: o nome da tarefa/item contém este texto. */
  nameContains?: string | undefined;
}

export type AutomationAction =
  | { kind: "notify"; role: "manager" | "sponsor" | "team" | "responsible"; message: string }
  | { kind: "create_task"; name: string; /** Tradicional e Híbrido: pacote de trabalho. */ wbsNodeId?: string | undefined }
  | { kind: "assign"; personId: string }
  | { kind: "tag"; tag: string }
  | { kind: "set_status"; statusId: string };

/**
 * AUT-02: devolve o que impede a configuração (vazio = aceita).
 * Ação desconhecida também é recusada.
 */
export function automationConfigProblems(projectType: ProjectType, actions: readonly { kind: string }[]): string[] {
  const out: string[] = [];
  const method = (METHOD_PROJECT_TYPES as readonly string[]).includes(projectType);
  for (const a of actions) {
    if (!(AUTOMATION_ACTIONS as readonly string[]).includes(a.kind)) {
      out.push(`Ação "${a.kind}" fora do catálogo (notificar, criar tarefa, atribuir, etiquetar)`);
      continue;
    }
    if (method && !(STATELESS_ACTIONS as readonly string[]).includes(a.kind)) {
      out.push(
        `"${AUTOMATION_ACTION_LABELS[a.kind as AutomationActionKind]}" muda estado do método: em Scrum, Tradicional e Híbrido a automação só notifica, cria tarefa, atribui ou etiqueta`,
      );
    }
  }
  return out;
}

/**
 * AUT-04: a próxima execução da cadeia acontece? Para quando a automação já
 * rodou nesta cadeia (ciclo) ou quando passaria de 3 níveis.
 */
export function chainVerdict(chain: readonly string[], automationId: string): "run" | "cycle" | "too_deep" {
  if (chain.includes(automationId)) return "cycle";
  if (chain.length + 1 > AUTOMATION_MAX_DEPTH) return "too_deep";
  return "run";
}

// ---------- schemas (fatia 10) ----------

const uuid = z.string().uuid();

export const automationTriggerSchema = z.object({
  kind: z.enum(AUTOMATION_TRIGGERS),
  nameContains: z.string().trim().min(1).max(80).optional(),
});

/** Ação do catálogo; "kind" desconhecido passa aqui e é recusado pela AUT-02 no serviço. */
export const automationActionSchema = z.union([
  z.object({ kind: z.literal("notify"), role: z.enum(["manager", "sponsor", "team", "responsible"]), message: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal("create_task"), name: z.string().trim().min(1).max(200), wbsNodeId: uuid.optional() }),
  z.object({ kind: z.literal("assign"), personId: uuid }),
  z.object({ kind: z.literal("tag"), tag: z.string().trim().min(1).max(40) }),
  z.object({ kind: z.literal("set_status"), statusId: uuid }),
]);

export const automationInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  trigger: automationTriggerSchema,
  actions: z.array(automationActionSchema).min(1).max(5),
});
export const automationUpdateSchema = automationInputSchema.partial().extend({ active: z.boolean().optional() });

export const remindersSchema = z.object({ dueSoonDays: z.number().int().min(1).max(DUE_SOON_MAX_DAYS) });

export const notificationPrefSchema = z.object({
  kind: z.enum(NOTIFICATION_KINDS),
  channel: z.enum(NOTIFICATION_CHANNELS),
  enabled: z.boolean(),
});

export const smtpInputSchema = z.object({
  host: z.string().trim().min(1).max(200),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean().default(false),
  username: z.string().trim().max(200).nullish(),
  password: z.string().max(500).nullish(),
  fromAddress: z.string().trim().email(),
});
