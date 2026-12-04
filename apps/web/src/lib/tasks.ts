// Tipos e utilidades das tarefas do projeto Simples. Nenhuma regra aqui: só formato e agrupamento visual.
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { fmtDate } from "./format";
import { t } from "../i18n/pt-BR";

export type TaskCategory = "not_started" | "in_progress" | "completed" | "cancelled";

export interface TaskDto {
  id: string;
  projectId: string;
  code: string;
  name: string;
  groupName: string | null;
  responsiblePersonId: string | null;
  responsibleName: string | null;
  plannedStart: string | null;
  plannedFinish: string | null;
  simpleStatusId: string | null;
  statusName: string | null;
  status: TaskCategory;
  percentComplete: string | null;
  notes: string | null;
  rank: string;
  predecessorIds: string[];
  overdue: boolean;
}

export interface SimpleStatus {
  id: string;
  name: string;
  category: TaskCategory;
  position: number;
  isDefault: boolean;
}

export interface TaskResult {
  task: TaskDto;
  adjusted: TaskDto[];
}

export function useTasks(projectId: string) {
  return useQuery({ queryKey: ["tasks", projectId], queryFn: () => api<TaskDto[]>("GET", `/api/projects/${projectId}/tasks`) });
}

export function useSimpleStatuses() {
  return useQuery({ queryKey: ["simple-statuses"], queryFn: () => api<SimpleStatus[]>("GET", "/api/simple-statuses") });
}

/** Mensagem SIM-02 das tarefas empurradas, com a data de início antes → depois. */
export function adjustedMessage(before: TaskDto[], adjusted: TaskDto[]): string | null {
  if (adjusted.length === 0) return null;
  const items = adjusted
    .map((a) => {
      const old = before.find((b) => b.id === a.id);
      return `${a.name} (${fmtDate(old?.plannedStart) || "—"} → ${fmtDate(a.plannedStart) || "—"})`;
    })
    .join("; ");
  return t.simple.adjusted(adjusted.length, items);
}

export type GridRow = { kind: "group"; key: string; label: string } | { kind: "task"; key: string; task: TaskDto; index: number };

/** Insere cabeçalhos de grupo/fase quando o grupo muda; sem nenhum grupo, não insere nada. */
export function withGroups(tasks: TaskDto[]): GridRow[] {
  const anyGroup = tasks.some((x) => x.groupName);
  const rows: GridRow[] = [];
  let last: string | null | undefined = undefined;
  tasks.forEach((task, index) => {
    const g = task.groupName || null;
    if (anyGroup && g !== last) rows.push({ kind: "group", key: `g-${index}`, label: g ?? t.simple.noGroup });
    last = g;
    rows.push({ kind: "task", key: task.id, task, index });
  });
  return rows;
}

/** Dia absoluto (UTC) de uma data "aaaa-mm-dd". */
export function dayNum(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Math.floor(Date.UTC(y!, m! - 1, d!) / 86_400_000);
}

export function isoFromDay(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}
