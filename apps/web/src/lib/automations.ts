import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AutomationAction, AutomationTriggerDef } from "@sprezza/shared";
import { api } from "./api";

export interface AutomationDto {
  id: string;
  name: string;
  layer: string;
  trigger: AutomationTriggerDef;
  actions: AutomationAction[];
  active: boolean;
  createdByName: string | null;
  createdAt: string;
}
export interface AutomationRunDto {
  id: string;
  automationId: string;
  automationName: string;
  depth: number;
  status: "ok" | "refused" | "loop_stopped" | "error";
  startedAt: string;
  detail: { code?: string; message?: string; missing?: string[]; reason?: string };
}
export interface AutomationsResponse {
  items: AutomationDto[];
  runs: AutomationRunDto[];
  canManage: boolean;
}
export interface AutomationInput {
  name: string;
  trigger: AutomationTriggerDef;
  actions: AutomationAction[];
}

export function useAutomations(projectId: string) {
  return useQuery({
    queryKey: ["automations", projectId],
    queryFn: () => api<AutomationsResponse>("GET", `/api/projects/${projectId}/automations`),
    retry: false,
  });
}

export function useCreateAutomation(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: AutomationInput) => api<AutomationDto>("POST", `/api/projects/${projectId}/automations`, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations", projectId] }),
  });
}

export function useUpdateAutomation(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string; active?: boolean; name?: string; trigger?: AutomationTriggerDef; actions?: AutomationAction[] }) =>
      api<AutomationDto>("PATCH", `/api/projects/${projectId}/automations/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations", projectId] }),
  });
}

export function useArchiveAutomation(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<unknown>("DELETE", `/api/projects/${projectId}/automations/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations", projectId] }),
  });
}

export function useReminders(projectId: string) {
  return useQuery({
    queryKey: ["reminders", projectId],
    queryFn: () => api<{ dueSoonDays: number; canManage: boolean }>("GET", `/api/projects/${projectId}/reminders`),
    retry: false,
  });
}

export function useSetReminders(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dueSoonDays: number) => api<unknown>("PUT", `/api/projects/${projectId}/reminders`, { dueSoonDays }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reminders", projectId] }),
  });
}
