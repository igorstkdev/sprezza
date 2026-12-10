import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { NotificationChannel, NotificationKind } from "@sprezza/shared";
import { api } from "./api";

export interface NotificationDto {
  id: string;
  kind: NotificationKind;
  title: string;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  projectType: string | null;
  entityType: string | null;
  entityId: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

export type ReportLevel = "green" | "amber" | "red" | "n_a";
export interface StatusReportPayload {
  week: string;
  health: Record<"overall" | "schedule" | "cost" | "sprint" | "risks" | "issues", ReportLevel>;
  declared: { level: ReportLevel } | null;
  progress: {
    weekStart: string | null;
    spi: number | null;
    cpi: number | null;
    percentEarned: number | null;
    forecastFinish: string | null;
    plannedFinish: string | null;
  };
  milestones: { code: string; name: string; plannedFinish: string | null; forecastFinish: string | null; status: string }[];
  risks: { open: number; critical: number };
  issues: { open: number; critical: number; criticalOverdue: number };
}

export interface NotificationPref {
  kind: NotificationKind;
  channel: NotificationChannel;
  enabled: boolean;
  locked: boolean;
}

export interface SmtpConfig {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  fromAddress: string;
}
export interface SmtpInput {
  host: string;
  port: number;
  secure: boolean;
  username?: string;
  password?: string;
  fromAddress: string;
}

export function useNotifications(unreadOnly: boolean) {
  return useQuery({
    queryKey: ["notifications", "list", unreadOnly ? "unread" : "all"],
    queryFn: () => api<{ items: NotificationDto[] }>("GET", `/api/notifications${unreadOnly ? "?unread=1" : ""}`).then((r) => r.items),
  });
}

export function useUnreadCount() {
  return useQuery({
    queryKey: ["notifications", "count"],
    queryFn: () => api<{ count: number }>("GET", "/api/notifications/unread-count").then((r) => r.count),
    refetchInterval: 60_000,
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<unknown>("POST", `/api/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<unknown>("POST", "/api/notifications/read-all"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useNotificationPrefs() {
  return useQuery({ queryKey: ["notification-prefs"], queryFn: () => api<NotificationPref[]>("GET", "/api/me/notification-prefs") });
}

export function useSetNotificationPref() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { kind: NotificationKind; channel: NotificationChannel; enabled: boolean }) =>
      api<NotificationPref[]>("PUT", "/api/me/notification-prefs", v),
    onSuccess: (list) => qc.setQueryData(["notification-prefs"], list),
  });
}

export function useSmtp() {
  return useQuery({ queryKey: ["smtp"], queryFn: () => api<SmtpConfig>("GET", "/api/admin/smtp"), retry: false });
}

export function useSaveSmtp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: SmtpInput) => api<unknown>("PUT", "/api/admin/smtp", v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["smtp"] }),
  });
}

export function useTestSmtp() {
  return useMutation({ mutationFn: (to: string) => api<unknown>("POST", "/api/admin/smtp/test", { to }) });
}

/** Atalho do sino: só navegação (sem regra). Mesma ideia de alertResolvePath. */
export function notificationPath(n: NotificationDto): string | null {
  if (!n.projectId) return null;
  const base = `/projetos/${n.projectId}`;
  const type = n.projectType;
  let aba: string | null;
  switch (n.entityType) {
    case "task":
      aba = type === "simple" ? "grid" : type === "scrum" ? "backlog" : "schedule";
      break;
    case "risk":
    case "issue":
      aba = "governance";
      break;
    case "sprint":
    case "retro_action":
      aba = "sprint";
      break;
    case "backlog_item":
      aba = "backlog";
      break;
    case "change_request":
      aba = "baseline";
      break;
    case "automation":
      aba = "automacoes";
      break;
    default:
      aba = null;
  }
  if (!aba && n.kind === "automation") aba = "automacoes";
  if (!aba && (n.kind === "cr_approval")) aba = "baseline";
  if (!aba && n.kind === "sprint_goal_risk") aba = "sprint";
  return aba ? `${base}?aba=${aba}` : base;
}
