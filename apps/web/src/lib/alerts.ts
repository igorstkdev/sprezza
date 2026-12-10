import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useSession } from "./session";

export interface AlertRow {
  id: string;
  ruleCode: string;
  severity: "warning" | "critical" | string;
  title: string;
  entityType: string;
  entityId: string;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  projectType: string | null;
  ownerPersonId: string | null;
  ownerName: string | null;
  openedAt: string;
  acknowledgedAt: string | null;
  acknowledgedByName: string | null;
  resolvedAt: string | null;
}

export function useAlerts() {
  return useQuery({ queryKey: ["alerts", "all"], queryFn: () => api<AlertRow[]>("GET", "/api/alerts") });
}

export function useAcknowledgeAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<unknown>("POST", `/api/alerts/${id}/acknowledge`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

/** Atalho "Resolver": leva à tela que resolve a causa (só navegação, sem regra). */
export function alertResolvePath(a: AlertRow): string | null {
  if (a.ruleCode === "NUC-06" && a.entityType === "person") return `/pessoas/${a.entityId}`;
  if (!a.projectId) return null;
  const base = `/projetos/${a.projectId}`;
  const code = a.ruleCode;
  let aba: string | null = null;
  if (code === "TRD-17") aba = "schedule";
  else if (code === "HIB-04") aba = "baseline";
  else if (code.startsWith("SCR-")) aba = "sprint";
  else if (code === "SIM-03") aba = "grid";
  else if (a.entityType === "risk" || a.entityType === "issue") aba = "governance";
  return aba ? `${base}?aba=${aba}` : base;
}

/** Alertas NUC-06 abertos por pessoa (personId -> título). Vazio sem viewAlerts. */
export function useOverloadAlerts(): Map<string, string> {
  const { can } = useSession();
  const enabled = can("viewAlerts");
  const q = useQuery({
    queryKey: ["alerts", "open"],
    queryFn: () => api<AlertRow[]>("GET", "/api/alerts?open=true"),
    enabled,
  });
  const map = new Map<string, string>();
  if (enabled)
    for (const a of q.data ?? []) {
      if (a.ruleCode === "NUC-06" && a.entityType === "person" && !a.resolvedAt) map.set(a.entityId, a.title);
    }
  return map;
}
