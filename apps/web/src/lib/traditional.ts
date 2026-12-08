// Tipos e consultas do projeto Tradicional. Nenhuma regra aqui: o servidor decide; a tela exibe e coleta.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CrStatus, IssueKind, IssuePriority, IssueStatus, ExpenseCategory, ProjectPhase, RaciLetter, RiskStatus, RiskStrategy, WbsKind } from "@sprezza/shared";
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
  deliverableStatus: "open" | "accepted" | "cancelled" | null;
  acceptedAt: string | null;
  acceptedByName: string | null;
  cancelledAt: string | null;
  cancelledByCrCode: string | null;
  accountablePersonId: string | null;
  accountableName: string | null;
  packageCompleted: boolean | null;
  executionMode?: "predictive" | "agile";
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
  actualStart: string | null;
  actualFinish: string | null;
  percentComplete: string | null;
  forecastStart: string | null;
  forecastFinish: string | null;
  reworkOfTaskId: string | null;
  baselined: boolean;
  corrected: boolean;
  correctionAuditId: string | null;
  isAgileBlock?: boolean;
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
  forecastFinish: string | null;
  baselined: boolean;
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

// ---------- Tradicional II (fatia 5a) ----------

export interface Risk {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string | null;
  probability: number;
  impact: number;
  score: number;
  strategy: RiskStrategy | null;
  responsePlan: string | null;
  trigger: string | null;
  ownerPersonId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  status: RiskStatus;
  transferredTo: string | null;
  critical: boolean;
}
export interface RisksData {
  risks: Risk[];
  lastReview: { reviewedAt: string; reviewedByName: string | null } | null;
  reviewNeeded: boolean;
}

export interface RaciData {
  deliverables: { id: string; code: string; name: string; cells: { personId: string; letter: RaciLetter }[] }[];
  people: { id: string; name: string }[];
}

export interface BaselineItem {
  taskId: string | null;
  wbsNodeId: string | null;
  code: string;
  name: string;
  plannedStart: string | null;
  plannedFinish: string | null;
  plannedHours: string | null;
  plannedCost: string | null;
}
export interface BaselineVersion {
  id: string;
  version: number;
  approvedAt: string;
  approvedByName: string | null;
  changeRequestId: string | null;
  changeRequestCode: string | null;
  bac: string;
  plannedFinish: string | null;
  items: BaselineItem[];
}
export interface BaselineData {
  versions: BaselineVersion[];
  missing: { code: "TRD-02" | "TRD-03"; items: string[] }[];
  canApprove: boolean;
}

export type CrOp =
  | { op: "update_task"; taskId: string; name?: string; durationDays?: number; plannedHours?: number | null; plannedCost?: number | null; responsiblePersonId?: string | null }
  | {
      op: "create_task";
      wbsNodeId: string;
      name: string;
      kind?: "task" | "milestone";
      durationDays: number;
      plannedHours?: number | null;
      plannedCost?: number | null;
      responsiblePersonId?: string | null;
      reworkOfTaskId?: string | null;
    }
  | { op: "cancel_task"; taskId: string }
  | { op: "cancel_deliverable"; wbsNodeId: string }
  | { op: "add_dependency"; predecessorId: string; successorId: string; type: DepType; lagDays: number }
  | { op: "remove_dependency"; dependencyId: string }
  | {
      op: "create_wbs_node";
      kind: WbsKind;
      parentId: string | null;
      name: string;
      responsiblePersonId?: string | null;
      acceptanceCriteria?: string | null;
      dictionary?: string | null;
    }
  | {
      op: "update_wbs_node";
      wbsNodeId: string;
      name?: string;
      responsiblePersonId?: string | null;
      acceptanceCriteria?: string | null;
      dictionary?: string | null;
    }
  | {
      op: "set_execution_mode";
      wbsNodeId: string;
      mode: "predictive" | "agile";
      durationDays?: number;
      plannedHours?: number | null;
      plannedCost?: number | null;
      responsiblePersonId?: string | null;
    };

export interface ChangeRequest {
  id: string;
  code: string;
  title: string;
  description: string;
  justification: string;
  alternatives: string | null;
  status: CrStatus;
  impactDays: number;
  impactCost: string;
  operations: CrOp[];
  requestedByName: string | null;
  submittedAt: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  baselineVersion: number | null;
  needsSponsor: boolean;
  canDecide: boolean;
}

export interface EvmData {
  statusDate: string;
  baselineVersion: number;
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  sv: number;
  cv: number;
  spi: number | null;
  cpi: number | null;
  eacCpi: number | null;
  eacAdditive: number;
  eacComposite: number | null;
  etc: number | null;
  vac: number | null;
  tcpi: number | null;
  baselineFinish: string | null;
  forecastFinish: string | null;
}
export type EvmResponse = EvmData | { baselineVersion: null };

export interface EvmSnapshot {
  weekStart: string;
  pv: number;
  ev: number;
  ac: number;
  spi: number | null;
  cpi: number | null;
  late: boolean;
}
export interface SnapshotsData {
  snapshots: EvmSnapshot[];
  pvCurve: { weekStart: string; pvCumulative: number }[];
  baselineVersion: number | null;
}

export interface Expense {
  id: string;
  spentOn: string;
  amount: string;
  category: ExpenseCategory;
  description: string;
  wbsNodeId: string | null;
  wbsCode: string | null;
}

// ---------- Híbrido (fatia 7) ----------

export interface PackagePerson {
  personId: string;
  name: string;
}
export interface AgilePackage {
  wbsNodeId: string;
  code: string;
  name: string;
  scopeId: string;
  blockTaskId: string;
  percentComplete: string | number | null;
  status: string;
  plannedFinish: string | null;
  baselineFinish: string | null;
  productOwner: PackagePerson | null;
  scrumMaster: PackagePerson | null;
  developers: PackagePerson[];
  sprintLengthDays: number;
  estimation: string;
  sprintStarted: boolean;
  openSprint: { id: string; number: number; state: string } | null;
  warnings: { code: string; message: string }[];
}
export function usePackages(id: string) {
  return useQuery({ queryKey: ["packages", id], queryFn: () => api<AgilePackage[]>("GET", `/api/projects/${id}/packages`), retry: false });
}

export function useRisks(id: string) {
  return useQuery({ queryKey: ["risks", id], queryFn: () => api<RisksData>("GET", `/api/projects/${id}/risks`), retry: false });
}
export function useRaci(id: string) {
  return useQuery({ queryKey: ["raci", id], queryFn: () => api<RaciData>("GET", `/api/projects/${id}/raci`), retry: false });
}
export function useBaseline(id: string) {
  return useQuery({ queryKey: ["baseline", id], queryFn: () => api<BaselineData>("GET", `/api/projects/${id}/baseline`), retry: false });
}
export function useChangeRequests(id: string) {
  return useQuery({ queryKey: ["crs", id], queryFn: () => api<ChangeRequest[]>("GET", `/api/projects/${id}/change-requests`), retry: false });
}
export function useEvm(id: string) {
  return useQuery({ queryKey: ["evm", id], queryFn: () => api<EvmResponse>("GET", `/api/projects/${id}/evm`), retry: false });
}
export function useEvmSnapshots(id: string) {
  return useQuery({ queryKey: ["evm-snapshots", id], queryFn: () => api<SnapshotsData>("GET", `/api/projects/${id}/evm/snapshots`), retry: false });
}
export function useExpenses(id: string) {
  return useQuery({ queryKey: ["expenses", id], queryFn: () => api<Expense[]>("GET", `/api/projects/${id}/expenses`), retry: false });
}

export interface Issue {
  id: string;
  code: string;
  kind: IssueKind;
  title: string;
  description: string | null;
  priority: IssuePriority;
  status: IssueStatus;
  ownerPersonId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  impact: string | null;
  resolution: string | null;
  category: string | null;
  riskId: string | null;
  riskCode: string | null;
  taskId: string | null;
  taskCode: string | null;
  transferredTo: string | null;
}
export interface Lesson {
  id: string;
  code: string;
  situation: string;
  impact: string;
  recommendation: string;
  category: string | null;
  phase: string | null;
  tags: string[];
  createdByName: string | null;
  createdAt: string;
}
export interface ClosureData {
  term: { summary: string | null; resultsVsObjectives: string | null; approvedAt: string | null; approvedByName: string | null };
  termMissing: string[];
  missing: string[];
  canEdit: boolean;
  canApprove: boolean;
}
export function useIssues(id: string) {
  return useQuery({ queryKey: ["issues", id], queryFn: () => api<Issue[]>("GET", `/api/projects/${id}/issues`), retry: false });
}
export function useLessons(id: string) {
  return useQuery({ queryKey: ["lessons", id], queryFn: () => api<Lesson[]>("GET", `/api/projects/${id}/lessons`), retry: false });
}
export function useClosure(id: string) {
  return useQuery({ queryKey: ["closure", id], queryFn: () => api<ClosureData>("GET", `/api/projects/${id}/closure-term`), retry: false });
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
    void qc.invalidateQueries({ queryKey: ["projects"] });
    for (const k of ["charter", "wbs", "schedule", "risks", "raci", "baseline", "crs", "evm", "evm-snapshots", "expenses", "issues", "lessons", "closure", "packages"]) {
      void qc.invalidateQueries({ queryKey: [k, id] });
    }
    void qc.invalidateQueries({ queryKey: ["alerts"] });
  };
}

/** "3 TI", "4 II+2", "5 TT-1" */
export function depLabel(code: string, type: DepType, lag: number, typeLabel: string): string {
  const l = lag === 0 ? "" : lag > 0 ? `+${lag}` : `${lag}`;
  return `${code} ${typeLabel}${l}`;
}
