// Documentos, gates e Canvas (fatia 8b). Nenhuma regra aqui: tipos da API e hooks de leitura.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type DocLinkType = "deliverable" | "gate" | "decision" | "risk" | "expense";

export interface DocVersion {
  id: string;
  version: number;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  uploadedAt: string;
  uploadedByName: string | null;
}

export interface DocumentDto {
  id: string;
  title: string;
  folder: string | null;
  currentVersion: number;
  linkedType: DocLinkType | null;
  linkedId: string | null;
  linkedLabel: string | null;
  versions: DocVersion[];
}

export type GateKey = "g1" | "g2" | "g3" | "g4";
export interface GateDto {
  id: string;
  gate: GateKey;
  status: "pending" | "approved";
  approvedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  evidence: { id: string; title: string; currentVersion: number; archived: boolean }[];
}

export const CANVAS_TEXT_KEYS = [
  "justifications",
  "smartObjective",
  "benefits",
  "product",
  "requirements",
  "stakeholders",
  "team",
  "assumptions",
  "deliverableGroups",
  "constraints",
  "risks",
  "costs",
] as const;
export type CanvasTextKey = (typeof CANVAS_TEXT_KEYS)[number];
export interface CanvasBlocks extends Partial<Record<CanvasTextKey, string | null>> {
  timeline?: { name: string; date: string }[] | null;
  costEstimate?: number | null;
}
export interface CanvasDto {
  projectId: string;
  blocks: CanvasBlocks;
  canEdit: boolean;
  canGenerateCharter: boolean;
}

const base = (id: string) => `/api/projects/${id}`;

export const downloadUrl = (projectId: string, documentId: string, version: number) =>
  `${base(projectId)}/documents/${documentId}/versions/${version}/download`;

/** "1,2 MB" / "340 KB" / "12 B" */
export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} KB`;
  return `${(kb / 1024).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/** "2026-12-03T10:00:00Z" -> "03/12/2026" no fuso de São Paulo. */
export function fmtInstantDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

export function useDocuments(id: string) {
  return useQuery({ queryKey: ["documents", id], queryFn: () => api<DocumentDto[]>("GET", `${base(id)}/documents`), retry: false });
}
export function useGates(id: string) {
  return useQuery({ queryKey: ["gates", id], queryFn: () => api<GateDto[]>("GET", `${base(id)}/gates`), retry: false });
}
export function useCanvas(id: string) {
  return useQuery({ queryKey: ["canvas", id], queryFn: () => api<CanvasDto>("GET", `${base(id)}/canvas`), retry: false });
}

/** Invalida o que os documentos tocam (lista, gates, despesas). */
export function useRefreshDocs(id: string) {
  const qc = useQueryClient();
  return () => {
    for (const k of ["documents", "gates", "expenses"]) void qc.invalidateQueries({ queryKey: [k, id] });
  };
}
