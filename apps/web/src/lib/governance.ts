// Registros de governança (fatia 8a): riscos, issues, decisões, partes interessadas, Ishikawa, GUT e lições.
// Nenhuma regra aqui: só tipos da API e hooks de leitura.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { IshikawaCategory, IssueKind, IssuePriority, IssueStatus, ProjectType, RiskStatus, RiskStrategy } from "@sprezza/shared";
import { api } from "./api";
import type { Schedule } from "./traditional";
import type { TaskDto } from "./tasks";

export type GovOrder = "default" | "gut";

export interface Gut {
  gravity: number;
  urgency: number;
  trend: number;
  score: number;
}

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
  gut: Gut | null;
  linkedIssues: { id: string; code: string; status: IssueStatus }[];
}
export interface RisksData {
  risks: Risk[];
  lastReview: { reviewedAt: string; reviewedByName: string | null } | null;
  reviewNeeded: boolean;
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
  gut: Gut | null;
  ishikawaSuggestion: "critical" | "repeated" | null;
  ishikawaId: string | null;
  ishikawaStatus: "open" | "closed" | null;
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
export type LessonMatch = "type" | "department" | "tags";
export interface LessonSuggestion extends Lesson {
  projectId: string;
  projectCode: string;
  projectName: string;
  matches: LessonMatch[];
}

export interface Decision {
  id: string;
  code: string;
  title: string;
  context: string | null;
  options: string[];
  decision: string;
  rationale: string | null;
  decidedByPersonId: string | null;
  decidedByName: string | null;
  decidedOn: string;
  impact: string | null;
  changeRequestId: string | null;
  changeRequestCode: string | null;
  fromChangeRequest: boolean;
}

export interface Stakeholder {
  id: string;
  personId: string | null;
  personName: string | null;
  externalName: string | null;
  organization: string | null;
  interest: number;
  influence: number;
  engagementStrategy: string | null;
}

export interface IshikawaCause {
  category: IshikawaCategory;
  text: string;
  whys: string[];
}
export interface Ishikawa {
  id: string;
  issueId: string;
  issueCode: string;
  issueTitle: string;
  problem: string;
  causes: IshikawaCause[];
  confirmedCause: string | null;
  actionDescription: string | null;
  actionTaskId: string | null;
  actionTaskCode: string | null;
  actionOwnerPersonId: string | null;
  actionOwnerName: string | null;
  actionDueDate: string | null;
  status: "open" | "closed";
  closedAt: string | null;
}

const base = (id: string) => `/api/projects/${id}`;

export function useRisks(id: string, order: GovOrder = "default") {
  return useQuery({
    queryKey: ["risks", id, order],
    queryFn: () => api<RisksData>("GET", `${base(id)}/risks${order === "gut" ? "?order=gut" : ""}`),
    retry: false,
  });
}
export function useIssues(id: string, order: GovOrder = "default") {
  return useQuery({
    queryKey: ["issues", id, order],
    queryFn: () => api<Issue[]>("GET", `${base(id)}/issues${order === "gut" ? "?order=gut" : ""}`),
    retry: false,
  });
}
export function useLessons(id: string) {
  return useQuery({ queryKey: ["lessons", id], queryFn: () => api<Lesson[]>("GET", `${base(id)}/lessons`), retry: false });
}
export function useLessonSuggestions(id: string) {
  return useQuery({ queryKey: ["lesson-suggestions", id], queryFn: () => api<LessonSuggestion[]>("GET", `${base(id)}/lesson-suggestions`), retry: false });
}
export function useDecisions(id: string) {
  return useQuery({ queryKey: ["decisions", id], queryFn: () => api<Decision[]>("GET", `${base(id)}/decisions`), retry: false });
}
export function useStakeholders(id: string) {
  return useQuery({ queryKey: ["stakeholders", id], queryFn: () => api<Stakeholder[]>("GET", `${base(id)}/stakeholders`), retry: false });
}
export function useIshikawa(id: string, ishikawaId: string | null) {
  return useQuery({
    queryKey: ["ishikawa", id, ishikawaId],
    queryFn: () => api<Ishikawa>("GET", `${base(id)}/ishikawa/${ishikawaId}`),
    enabled: !!ishikawaId,
    retry: false,
  });
}

/** Tarefas que podem ser vinculadas (só Simples e Tradicional/Híbrido). Scrum não tem tarefas. */
export function useLinkableTasks(id: string, type: ProjectType): { id: string; code: string; name: string }[] {
  const simple = useQuery({
    queryKey: ["tasks", id],
    queryFn: () => api<TaskDto[]>("GET", `${base(id)}/tasks`),
    enabled: type === "simple",
  });
  const trad = useQuery({
    queryKey: ["schedule", id],
    queryFn: () => api<Schedule>("GET", `${base(id)}/schedule`),
    enabled: type === "traditional" || type === "hybrid",
    retry: false,
  });
  const list = type === "simple" ? (simple.data ?? []) : type === "scrum" ? [] : (trad.data?.tasks ?? []);
  return list.filter((x) => x.status !== "cancelled").map((x) => ({ id: x.id, code: x.code, name: x.name }));
}

/** Invalida tudo o que a governança lê. */
export function useRefreshGov(id: string) {
  const qc = useQueryClient();
  return () => {
    for (const k of ["risks", "issues", "lessons", "lesson-suggestions", "decisions", "stakeholders", "ishikawa", "crs", "tasks", "schedule"]) {
      void qc.invalidateQueries({ queryKey: [k, id] });
    }
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["alerts"] });
  };
}
