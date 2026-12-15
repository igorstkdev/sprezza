// Pedido do Igor (14/12/2026): marca do ambiente, empresas do grupo, perfil e busca.
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { CompanyInput, CompanyUpdate, OrgSettingsInput, ProfileUpdate } from "@sprezza/shared";
import { api } from "./api";

export interface Branding {
  name: string;
  mode: "personal" | "colab";
  hasLogo: boolean;
  logoVersion: string;
  company: { id: string; name: string; shortName: string; hasLogo: boolean; logoVersion: string } | null;
  hasCompanies: boolean;
}

export function useBranding() {
  return useQuery({ queryKey: ["branding"], queryFn: () => api<Branding>("GET", "/api/branding"), staleTime: 60_000 });
}

export interface OrgSettings {
  name: string;
  mode: "personal" | "colab";
  hasLogo: boolean;
  logoVersion: string;
}

export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: () => api<OrgSettings>("GET", "/api/settings") });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: OrgSettingsInput) => api<OrgSettings>("PATCH", "/api/settings", v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["branding"] });
    },
  });
}

export interface Company {
  id: string;
  name: string;
  shortName: string;
  hasLogo: boolean;
  logoVersion: string;
  activeProjects: number;
  activeBoards: number;
  people: number;
}

export function useCompanies() {
  return useQuery({ queryKey: ["companies"], queryFn: () => api<Company[]>("GET", "/api/companies"), staleTime: 60_000 });
}

export function useSaveCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...v }: (CompanyInput | CompanyUpdate) & { id?: string }) =>
      id ? api<Company>("PATCH", `/api/companies/${id}`, v) : api<Company>("POST", "/api/companies", v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["branding"] });
    },
  });
}

export function useArchiveCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/api/companies/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["companies"] }),
  });
}

export function useSetProjectCompanies(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { companyId: string | null; participantIds: string[] }) => api<void>("PUT", `/api/projects/${projectId}/companies`, v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["project", projectId] });
      void qc.invalidateQueries({ queryKey: ["projects"] });
      void qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export const companyLogoUrl = (c: { id: string; logoVersion: string }) => `/api/companies/${c.id}/logo?v=${c.logoVersion}`;
export const orgLogoUrl = (b: { logoVersion: string }) => `/api/branding/logo?v=${b.logoVersion}`;
export const avatarUrl = (userId: string, version: string) => `/api/avatars/${userId}?v=${version}`;

export interface Profile {
  userId: string;
  personId: string;
  username: string;
  name: string;
  email: string;
  phone: string | null;
  bio: string | null;
  homePage: string | null;
  jobTitle: string | null;
  department: string | null;
  globalRole: string;
  companyName: string | null;
  hasAvatar: boolean;
  avatarVersion: string;
  memberSince: string;
  projects: number;
}

export function useProfile() {
  return useQuery({ queryKey: ["profile"], queryFn: () => api<Profile>("GET", "/api/me/profile") });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: ProfileUpdate) => api<Profile>("PATCH", "/api/me/profile", v),
    onSuccess: (p) => {
      qc.setQueryData(["profile"], p);
      void qc.invalidateQueries({ queryKey: ["session"] });
    },
  });
}

export type SearchKind = "project" | "task" | "backlog" | "risk" | "issue" | "document" | "card" | "board" | "person";
export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  context: string | null;
  href: string;
  projectType: string | null;
}

export function useSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ["search", term],
    queryFn: () => api<SearchHit[]>("GET", `/api/search?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });
}

/**
 * Lê uma imagem escolhida pelo usuário e devolve um data URL quadrado e reduzido
 * (a foto do perfil vira 256 × 256 em WEBP; a logo mantém a proporção até 512 px).
 */
export async function imageToDataUrl(file: File, opts: { square: boolean; max: number }): Promise<string> {
  if (file.type === "image/svg+xml") {
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
  }
  const bmp = await createImageBitmap(file);
  let sx = 0;
  let sy = 0;
  let sw = bmp.width;
  let sh = bmp.height;
  if (opts.square) {
    const side = Math.min(sw, sh);
    sx = (sw - side) / 2;
    sy = (sh - side) / 2;
    sw = sh = side;
  }
  const scale = Math.min(1, opts.max / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas.getContext("2d")!.drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(opts.square ? "image/webp" : "image/png", 0.86);
}
