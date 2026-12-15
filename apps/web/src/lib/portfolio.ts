// Fatia 9b: painel do PMO (§8.3), portfólio/programa, previsão Scrum (§8.5) e
// encerrar/cancelar projeto Scrum. Só chamadas à API; nenhuma regra aqui.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DashboardFilter } from "@sprezza/shared";
import { api } from "./api";
import type { HealthLevel } from "./health";

export interface DashboardProject {
  id: string;
  code: string;
  name: string;
  type: string;
  department: string | null;
  programId: string | null;
  programName: string | null;
  portfolioId: string | null;
  portfolioName: string | null;
  managerId: string | null;
  managerName: string | null;
  health: HealthLevel;
  declared: HealthLevel | null;
  adherence: number | null;
}

export interface ScheduleRow {
  projectId: string;
  code: string;
  name: string;
  type: string;
  /** cpm = CPM × baseline; p85 = previsão Scrum × término; open_tasks = tarefas abertas × término. */
  basis: "cpm" | "p85" | "open_tasks";
  forecastFinish: string | null;
  referenceFinish: string | null;
  /** Dias úteis; positivo = atraso. */
  deviationDays: number | null;
}

export interface CostRow {
  projectId: string;
  code: string;
  name: string;
  type: string;
  /** evm = EAC × BAC; actual = custo real × orçamento ("sem EAC"). */
  kind: "evm" | "actual";
  bac: number | null;
  eac: number | null;
  eacMin: number | null;
  eacMax: number | null;
  /** Null para quem não vê custo de horas (Scrum e Simples fora do PMO). */
  actualCost: number | null;
  budget: number | null;
}

export interface ThreatRow {
  kind: "risk" | "issue";
  id: string;
  projectId: string;
  projectCode: string;
  code: string;
  title: string;
  score: number | null;
  priority: string | null;
  ownerName: string | null;
  dueDate: string | null;
  overdue: boolean;
}

export interface CapacityCell {
  weekStart: string;
  workdays: number;
  absentDays: number;
  /** Carga ÷ capacidade em %; null sem capacidade na semana. */
  pct: number | null;
  absent: boolean;
  overloaded: boolean;
}

export interface Dashboard {
  projects: DashboardProject[];
  schedule: ScheduleRow[];
  cost: {
    totals: { bac: number; eac: number | null; eacMin: number | null; eacMax: number | null; projects: number };
    projects: CostRow[];
  };
  threats: ThreatRow[];
  capacity: { weeks: string[]; people: { personId: string; name: string; department: string | null; weeks: CapacityCell[] }[] };
  ranking: { managerId: string; managerName: string; projects: number; average: number }[];
}

export function useDashboard(filter: DashboardFilter) {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
  return useQuery({
    queryKey: ["dashboard", qs],
    queryFn: () => api<Dashboard>("GET", `/api/portfolio/dashboard${qs ? `?${qs}` : ""}`),
  });
}

// ---------------------------------------------------------------- portfólio e programa

export interface Portfolio {
  id: string;
  name: string;
  description: string | null;
}
export interface Program {
  id: string;
  name: string;
  portfolioId: string;
  portfolioName: string;
}

export function usePortfolios() {
  return useQuery({ queryKey: ["portfolios"], queryFn: () => api<Portfolio[]>("GET", "/api/portfolios") });
}
export function usePrograms() {
  return useQuery({ queryKey: ["programs"], queryFn: () => api<Program[]>("GET", "/api/programs") });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["portfolios"] });
    void qc.invalidateQueries({ queryKey: ["programs"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
}

export function useSavePortfolio() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (p: { id?: string; name: string; description?: string | null }) =>
      p.id
        ? api<Portfolio>("PATCH", `/api/portfolios/${p.id}`, { name: p.name, description: p.description ?? null })
        : api<Portfolio>("POST", "/api/portfolios", { name: p.name, description: p.description ?? null }),
    onSuccess: done,
  });
}
export function useArchivePortfolio() {
  const done = useInvalidate();
  return useMutation({ mutationFn: (id: string) => api<unknown>("DELETE", `/api/portfolios/${id}`), onSuccess: done });
}
export function useSaveProgram() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (p: { id?: string; name: string; portfolioId: string }) =>
      p.id
        ? api<Program>("PATCH", `/api/programs/${p.id}`, { name: p.name, portfolioId: p.portfolioId })
        : api<Program>("POST", "/api/programs", { name: p.name, portfolioId: p.portfolioId }),
    onSuccess: done,
  });
}
export function useArchiveProgram() {
  const done = useInvalidate();
  return useMutation({ mutationFn: (id: string) => api<unknown>("DELETE", `/api/programs/${id}`), onSuccess: done });
}

export function useSetProjectProgram(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (programId: string | null) => api<unknown>("PATCH", `/api/projects/${projectId}/program`, { programId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["projects"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

// ---------------------------------------------------------------- previsão Scrum e encerramento

export interface ForecastBand {
  velocity: number;
  sprints: number | null;
  finish: string | null;
}
export type ScrumForecast =
  | { status: "estimation_off" }
  | ({
      unit: "points" | "hours";
      remaining: number;
      unestimated: number;
      velocities: { sprintId: string; number: number; value: number }[];
    } & (
      | { status: "not_enough_sprints"; closedSprints: number; needed: number }
      | { status: "done" }
      | { status: "ok"; p50: ForecastBand; p85: ForecastBand | null }
    ));

/** `base` = prefixo das rotas do escopo ágil (`/api/projects/:id/scrum` ou do pacote). */
export function useScrumForecast(base: string) {
  return useQuery({ queryKey: ["scrum-forecast", base], queryFn: () => api<ScrumForecast>("GET", `${base}/forecast`) });
}

export function useCloseScrumProject(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { goalOutcome?: "achieved" | "abandoned" }) => api<unknown>("POST", `/api/projects/${projectId}/scrum/close`, body),
    onSuccess: () => qc.invalidateQueries(),
  });
}
export function useCancelScrumProject(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) => api<unknown>("POST", `/api/projects/${projectId}/scrum/cancel`, { reason }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

// ---------------------------------------------------------------- Painel de KPIs (15/12/2026)

export interface Kpis {
  health: { green: number; amber: number; red: number; n_a: number; total: number };
  schedule: {
    withForecast: number;
    onTime: number;
    onTimeRate: number | null;
    averageDelay: number | null;
    worst: { projectId: string; code: string; name: string; type: string; days: number }[];
  };
  cost: { projects: number; cpi: number | null; spi: number | null; bac: number; eac: number | null; ac: number; ev: number; trend: { weekStart: string; cpi: number | null; spi: number | null }[] };
  agile: {
    projects: {
      projectId: string;
      code: string;
      name: string;
      unit: "points" | "hours" | "items";
      sprints: { number: number; velocity: number; commitmentRate: number | null }[];
      averageCommitment: number | null;
      forecast: { p50: string | null; p85: string | null } | null;
    }[];
  };
  operations: {
    boards: { boardId: string; name: string; leadAverage: number | null; leadP85: number | null; wip: number; throughput: { weekStart: string; count: number }[] }[];
    capacity: { people: number; overloaded: number; averageLoad: number | null };
    adherence: number | null;
  };
}

export function useKpis(filter: DashboardFilter) {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
  return useQuery({ queryKey: ["kpis", qs], queryFn: () => api<Kpis>("GET", `/api/portfolio/kpis${qs ? `?${qs}` : ""}`) });
}
