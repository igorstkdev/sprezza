import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdherenceItem, AdherenceWeights } from "@sprezza/shared";
import { api } from "./api";

export type HealthLevel = "green" | "amber" | "red" | "n_a";

export interface ProjectHealth {
  computed: {
    overall: HealthLevel;
    schedule: HealthLevel;
    cost: HealthLevel;
    sprint: HealthLevel;
    risks: HealthLevel;
    issues: HealthLevel;
    computedAt: string;
  };
  declared: { level: HealthLevel; reason: string; byName: string; at: string } | null;
}

export interface Adherence {
  score: number;
  scoreDate: string;
  breakdown: Record<AdherenceItem, { count: number; weight: number; points: number }>;
  computedAt: string;
}

export function useProjectHealth(projectId: string) {
  return useQuery({ queryKey: ["health", projectId], queryFn: () => api<ProjectHealth>("GET", `/api/projects/${projectId}/health`) });
}

export function useAdherence(projectId: string) {
  return useQuery({ queryKey: ["adherence", projectId], queryFn: () => api<Adherence | null>("GET", `/api/projects/${projectId}/adherence`) });
}

export function useDeclareHealth(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { level: string; reason: string }) => api<unknown>("POST", `/api/projects/${projectId}/health/declared`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["health", projectId] }),
  });
}

export function useWithdrawHealth(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) => api<unknown>("DELETE", `/api/projects/${projectId}/health/declared`, { reason }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["health", projectId] }),
  });
}

export function useAdherenceWeights() {
  return useQuery({ queryKey: ["policy", "adherence-weights"], queryFn: () => api<AdherenceWeights>("GET", "/api/policy/adherence-weights") });
}

export function useSaveAdherenceWeights() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<AdherenceWeights>) => api<AdherenceWeights>("POST", "/api/policy/adherence-weights", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["policy", "adherence-weights"] }),
  });
}
