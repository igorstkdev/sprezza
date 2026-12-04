// Tipos e consultas do projeto Tradicional. Nenhuma regra aqui: o servidor decide; a tela exibe e coleta.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ProjectPhase, WbsKind } from "@sprezza/shared";
import { api } from "./api";
import { useSession } from "./session";

export interface TradProject {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  phase: ProjectPhase | null;
  startDate: string | null;
  sponsorPersonId: string | null;
  sponsorName: string | null;
  managerPersonId: string | null;
  managerName: string | null;
  promotedFromSimpleAt: string | null;
}

export interface Milestone {
  name: string;
  date: string;
}

export interface Charter {
  objective: string | null;
  justification: string | null;
  macroScope: string | null;
  outOfScope: string | null;
  assumptions: string | null;
  constraints: string | null;
  keyMilestones: Milestone[] | null;
  estimatedBudget: string | null;
  keyStakeholders: string | null;
  successCriteria: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  sponsorName: string | null;
  managerName: string | null;
  phase: ProjectPhase;
  missing: string[];
  canApprove: boolean;
  canEdit: boolean;
}

export interface WbsNode {
  id: string;
  parentId: string | null;
  kind: WbsKind;
  code: string;
  name: string;
  rank: string;
  responsiblePersonId: string | null;
  responsibleName: string | null;
  acceptanceCriteria: string | null;
  dictionary: string | null;
  plannedHours: string;
  plannedCost: string;
  taskCount: number;
}

export interface SchedTask {
  id: string;
  code: string;
  name: string;
  wbsNodeId: string;
  kind: "task" | "milestone";
  status: string;
  durationDays: number;
  responsiblePersonId: string | null;
  responsibleName: string | null;
  plannedHours: string | null;
  plannedCost: string | null;
  notes: string | null;
  rank: string;
  plannedStart: string | null;
  plannedFinish: string | null;
  earlyStart: string | null;
  earlyFinish: string | null;
  lateStart: string | null;
  lateFinish: string | null;
  totalFloat: number | null;
  isCritical: boolean;
}

export type DepType = "fs" | "ss" | "ff" | "sf";

export interface SchedDep {
  id: string;
  predecessorId: string;
  successorId: string;
  type: DepType;
  lagDays: number;
}

export interface Schedule {
  projectStart: string | null;
  projectFinish: string | null;
  projectDuration: number;
  criticalPath: string[];
  tasks: SchedTask[];
  dependencies: SchedDep[];
}

export function useTradProject(id: string) {
  return useQuery({ queryKey: ["projects", id], queryFn: () => api<TradProject>("GET", `/api/projects/${id}`) });
}
export function useCharter(id: string) {
  return useQuery({ queryKey: ["charter", id], queryFn: () => api<Charter>("GET", `/api/projects/${id}/charter`) });
}
export function useWbs(id: string) {
  return useQuery({ queryKey: ["wbs", id], queryFn: () => api<WbsNode[]>("GET", `/api/projects/${id}/wbs`), retry: false });
}
export function useSchedule(id: string) {
  return useQuery({ queryKey: ["schedule", id], queryFn: () => api<Schedule>("GET", `/api/projects/${id}/schedule`), retry: false });
}

/**
 * Só decide se os botões de edição da EAP e do cronograma aparecem (PMO ou Gerente do projeto).
 * Quem recusa uma escrita indevida é o servidor; aqui é apenas conforto de leitura.
 */
export function useCanEditPlan(projectId: string): boolean {
  const { session } = useSession();
  const project = useTradProject(projectId);
  const u = session?.user;
  if (!u || !project.data) return false;
  return u.globalRole === "pmo" || project.data.managerPersonId === u.personId;
}

/** Invalida tudo o que depende do estado do projeto Tradicional. */
export function useRefreshTrad(id: string) {
  const qc = useQueryClient();
  return () => {
    for (const k of ["projects", "charter", "wbs", "schedule"]) void qc.invalidateQueries({ queryKey: k === "projects" ? ["projects"] : [k, id] });
    void qc.invalidateQueries({ queryKey: ["alerts"] });
  };
}

/** "3 TI", "4 II+2", "5 TT-1" */
export function depLabel(code: string, type: DepType, lag: number, typeLabel: string): string {
  const l = lag === 0 ? "" : lag > 0 ? `+${lag}` : `${lag}`;
  return `${code} ${typeLabel}${l}`;
}
