import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useSession } from "./session";

export interface AlertRow {
  id: string;
  ruleCode: string;
  severity: string;
  title: string;
  entityType: string;
  entityId: string;
  projectId: string | null;
  openedAt: string;
  resolvedAt: string | null;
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
