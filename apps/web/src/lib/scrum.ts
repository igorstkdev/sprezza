// Tipos, consultas e ação padrão do projeto Scrum. Nenhuma regra aqui: o servidor decide; a tela exibe e coleta.
import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  BacklogItemStatus,
  EstimationMode,
  ProductGoalStatus,
  RetroActionStatus,
  RuleErrorBody,
  RuleWarning,
  SprintEventKind,
  SprintItemOutcome,
  SprintState,
} from "@sprezza/shared";
import { api } from "./api";
import { asRuleError } from "./format";

export type ScrumRole = "po" | "sm" | "dev";
export interface ScrumPerson {
  personId: string;
  name: string;
}
export interface ScrumOverview {
  /** Nulos num pacote ágil do Híbrido que ainda não tem time. */
  packageId?: string | null;
  productOwner: ScrumPerson | null;
  scrumMaster: ScrumPerson | null;
  developers: ScrumPerson[];
  sprintLengthDays: number;
  practices: { estimation: EstimationMode; pointsSequence: number[] };
  myRoles: ScrumRole[];
  activeGoal: { id: string; text: string } | null;
  dodVersion: number | null;
  openSprint: { id: string; number: number; state: SprintState } | null;
  warnings: RuleWarning[];
}

export interface ProductGoal {
  id: string;
  text: string;
  status: ProductGoalStatus;
  createdAt?: string;
  closedAt?: string | null;
}
export interface DodVersion {
  id: string;
  version: number;
  criteria: { id: string; text: string }[];
  activeFrom: string;
}
export interface DodData {
  current: DodVersion | null;
  versions: DodVersion[];
}

export interface BacklogItem {
  id: string;
  code: string;
  kind: string;
  title: string;
  description: string | null;
  acceptanceCriteria: string | null;
  rank: string;
  estimate: number | null;
  status: BacklogItemStatus;
  sprintId: string | null;
  sprintNumber: number | null;
  sprintState: SprintState | null;
  dodChecks: string[];
  doneAt: string | null;
  parentId: string | null;
  defectOfItemId: string | null;
  returnedCount: number;
}
export interface BacklogItemDetail extends BacklogItem {
  history: { sprintId: string; sprintNumber: number; outcome: SprintItemOutcome | null; addedMidSprint: boolean }[];
}

export interface Sprint {
  id: string;
  number: number;
  goal: string | null;
  plan: string | null;
  startDate: string;
  endDate: string;
  state: SprintState;
  startedAt: string | null;
  closedAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
}
export interface SprintItem extends BacklogItem {
  outcome: SprintItemOutcome | null;
  addedMidSprint: boolean;
  renegotiationNote: string | null;
}
export interface SprintEvent {
  id: string;
  kind: SprintEventKind;
  heldOn: string;
  durationMinutes: number;
  notes: string | null;
  data: Record<string, unknown> | null;
}
export interface Impediment {
  id: string;
  code: string;
  title: string;
  description: string | null;
  priority: "low" | "medium" | "high" | "critical";
  status: "open" | "in_progress" | "resolved" | "closed" | "transferred";
  ownerPersonId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  resolution: string | null;
  sprintId: string | null;
  backlogItemId: string | null;
  backlogItemCode: string | null;
}
export interface RetroAction {
  id: string;
  sprintId: string;
  description: string;
  ownerPersonId: string | null;
  ownerName: string | null;
  backlogItemId: string | null;
  backlogItemCode: string | null;
  status: RetroActionStatus;
}
export interface SprintDetail {
  sprint: Sprint;
  items: SprintItem[];
  events: SprintEvent[];
  impediments: Impediment[];
  openImpediments: Impediment[];
  retroActions: RetroAction[];
  previousSprintNumber: number | null;
  previousRetroActions: RetroAction[];
  dod: DodVersion | null;
  warnings: RuleWarning[];
}
export interface Burndown {
  unit: "points" | "hours" | "items";
  total: number;
  days: { date: string; ideal: number; remaining: number | null }[];
}

/** Chave de escopo de um pacote ágil do Híbrido: os mesmos hooks/componentes do Scrum passam a falar com /packages/:nodeId/scrum. */
export const packageScope = (projectId: string, nodeId: string) => `${projectId}/packages/${nodeId}`;

const base = (id: string) => `/api/projects/${id}/scrum`;
export const scrumUrl = base;

export const useScrum = (id: string, enabled = true) =>
  useQuery({ queryKey: ["scrum", id, "overview"], queryFn: () => api<ScrumOverview>("GET", base(id)), enabled });
export const useBacklog = (id: string) =>
  useQuery({ queryKey: ["scrum", id, "backlog"], queryFn: () => api<BacklogItem[]>("GET", `${base(id)}/backlog`) });
export const useBacklogItem = (id: string, itemId: string | null) =>
  useQuery({
    queryKey: ["scrum", id, "backlog", itemId],
    queryFn: () => api<BacklogItemDetail>("GET", `${base(id)}/backlog/${itemId}`),
    enabled: !!itemId,
  });
export const useSprints = (id: string) =>
  useQuery({ queryKey: ["scrum", id, "sprints"], queryFn: () => api<Sprint[]>("GET", `${base(id)}/sprints`) });
export const useSprintDetail = (id: string, sprintId: string | null) =>
  useQuery({
    queryKey: ["scrum", id, "sprint", sprintId],
    queryFn: () => api<SprintDetail>("GET", `${base(id)}/sprints/${sprintId}`),
    enabled: !!sprintId,
  });
export const useBurndown = (id: string, sprintId: string | null) =>
  useQuery({
    queryKey: ["scrum", id, "burndown", sprintId],
    queryFn: () => api<Burndown>("GET", `${base(id)}/sprints/${sprintId}/burndown`),
    enabled: !!sprintId,
  });
export const useGoals = (id: string) =>
  useQuery({ queryKey: ["scrum", id, "goals"], queryFn: () => api<ProductGoal[]>("GET", `${base(id)}/product-goals`) });
export const useDod = (id: string) =>
  useQuery({ queryKey: ["scrum", id, "dod"], queryFn: () => api<DodData>("GET", `${base(id)}/dod`) });
export const useImpediments = (id: string) =>
  useQuery({ queryKey: ["scrum", id, "impediments"], queryFn: () => api<Impediment[]>("GET", `${base(id)}/impediments`) });

export function useRefreshScrum(id: string) {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["scrum", id] });
    const realId = id.split("/packages/")[0]!;
    void qc.invalidateQueries({ queryKey: ["members", realId] });
    void qc.invalidateQueries({ queryKey: ["alerts"] });
    if (id.includes("/packages/")) {
      for (const k of ["schedule", "evm", "wbs", "packages"]) void qc.invalidateQueries({ queryKey: [k, realId] });
    }
  }, [qc, id]);
}

/** Roda uma chamada à API: recusa vira BlockedPanel, avisos viram WarningPanel e as consultas do Scrum são recarregadas. */
export function useScrumAction(projectId: string) {
  const refresh = useRefreshScrum(projectId);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, warningsOf?: (r: T) => RuleWarning[] | undefined): Promise<{ ok: true; value: T } | { ok: false }> => {
      setBusy(true);
      try {
        const value = await fn();
        setError(null);
        setWarnings(warningsOf?.(value)?.map((w) => w.message) ?? []);
        refresh();
        return { ok: true, value };
      } catch (e) {
        setError(asRuleError(e));
        return { ok: false };
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );
  return { error, setError, warnings, setWarnings, busy, run };
}
