// Fatia 11: Quadro Operacional (§6.2). Só chamadas à API; as regras (WIP,
// permissão, métricas, conversão) ficam no servidor.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OpsBoardRole, OpsCardPriority } from "@sprezza/shared";
import { api } from "./api";

export interface OpsBoardSummary {
  id: string;
  name: string;
  department: string | null;
  wipEnforced: boolean;
  wipEffective: boolean;
  myRole: OpsBoardRole | null;
  cardCount: number;
  /** OPS-08: projeto vinculado, ou null para quadro independente. */
  project: LinkedProject | null;
}
export interface LinkedProject {
  id: string;
  code: string;
  name: string;
}
export interface OpsCard {
  id: string;
  title: string;
  columnId: string;
  requester: string | null;
  ownerPersonId: string | null;
  ownerName: string | null;
  priority: OpsCardPriority;
  dueDate: string | null;
  tags: string[];
  createdAt: string;
  gut: number | null;
  gutDetail: { gravity: number; urgency: number; trend: number } | null;
  convertedProject: { id: string; code: string } | null;
}
export interface OpsColumn {
  id: string;
  name: string;
  rank: number;
  wipLimit: number | null;
  isDone: boolean;
  count: number;
  overLimit: boolean;
  atLimit: boolean;
  cards: OpsCard[];
}
export interface OpsMember {
  id: string;
  personId: string;
  name: string;
  role: OpsBoardRole;
  roleLabel: string;
  active: boolean;
}
export interface OpsBoard {
  id: string;
  name: string;
  department: string | null;
  wipEnforced: boolean;
  project: LinkedProject | null;
  policyWip: boolean;
  wipEffective: boolean;
  myRole: OpsBoardRole | null;
  canConfigure: boolean;
  canWork: boolean;
  columns: OpsColumn[];
  members: OpsMember[];
}
export interface Stats {
  count: number;
  average: number | null;
  p50: number | null;
  p85: number | null;
}
export interface OpsMetrics {
  lead: Stats;
  cycle: Stats;
  throughput: { weekStart: string; count: number }[];
  aging: { cardId: string; title: string; columnId: string; columnName: string; ageDays: number }[];
}

/** Quadros visíveis; com `projectId`, só os vinculados àquele projeto (OPS-08). */
export const useOpsBoards = (projectId?: string) =>
  useQuery({
    queryKey: projectId ? ["ops-boards", { projectId }] : ["ops-boards"],
    queryFn: () => api<OpsBoardSummary[]>("GET", projectId ? `/api/ops-boards?projectId=${projectId}` : "/api/ops-boards"),
  });
export const useOpsBoard = (id: string) =>
  useQuery({ queryKey: ["ops-board", id], queryFn: () => api<OpsBoard>("GET", `/api/ops-boards/${id}`), retry: false });
export const useOpsMetrics = (id: string) =>
  useQuery({ queryKey: ["ops-metrics", id], queryFn: () => api<OpsMetrics>("GET", `/api/ops-boards/${id}/metrics`), retry: false });
export const useWipPolicy = () => useQuery({ queryKey: ["policy-wip"], queryFn: () => api<{ enforced: boolean }>("GET", "/api/policy/wip") });

/** Mutação genérica do quadro: depois de gravar, recarrega quadro, métricas e lista. */
export function useOpsMutation<V, R = unknown>(boardId: string | null, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["ops-boards"] });
      if (boardId) {
        void qc.invalidateQueries({ queryKey: ["ops-board", boardId] });
        void qc.invalidateQueries({ queryKey: ["ops-metrics", boardId] });
      }
    },
  });
}

export function useSetWipPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enforced: boolean) => api<{ enforced: boolean }>("POST", "/api/policy/wip", { enforced }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["policy-wip"] });
      void qc.invalidateQueries({ queryKey: ["ops-boards"] });
    },
  });
}
