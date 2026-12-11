import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type LicenseState = "valid" | "expiring" | "expired" | "missing";

export interface LicenseInfo {
  state: LicenseState;
  installationCode: string;
  orgName: string;
  maxActiveUsers: number;
  activeUsers: number;
  validUntil: string | null;
  issuedAt: string | null;
  daysLeft: number | null;
  readOnly: boolean;
  tampered: boolean;
}
export interface LicenseBanner {
  state: LicenseState;
  validUntil: string | null;
  daysLeft: number | null;
  readOnly: boolean;
}
export interface BackupInfo {
  name: string;
  kind: "auto" | "manual" | "pre-restore" | "pre-update";
  createdAt: string;
  sizeBytes: number;
  /** Anexos levados pelo backup (null: backup só do banco). */
  attachments: number | null;
  appVersion: string;
  migration: string;
  createdBy: string | null;
}
export interface BackupList {
  backups: BackupInfo[];
  settings: { retentionDays: number };
}

export function useLicense() {
  return useQuery({ queryKey: ["license"], queryFn: () => api<LicenseInfo>("GET", "/api/license"), retry: false });
}

export function useInstallLicense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (license: string) => api<LicenseInfo & { overLimit: boolean }>("POST", "/api/license", { license }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["license"] });
      void qc.invalidateQueries({ queryKey: ["license-banner"] });
    },
  });
}

export function useLicenseBanner() {
  return useQuery({
    queryKey: ["license-banner"],
    queryFn: () => api<LicenseBanner>("GET", "/api/license/banner"),
    retry: false,
    refetchInterval: 10 * 60 * 1000,
  });
}

export function useBackups() {
  return useQuery({ queryKey: ["backups"], queryFn: () => api<BackupList>("GET", "/api/backups"), retry: false });
}

export function useCreateBackup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<BackupInfo>("POST", "/api/backups"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["backups"] }),
  });
}

export function useSaveRetention() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (retentionDays: number) => api<{ retentionDays: number }>("PATCH", "/api/backups/settings", { retentionDays }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["backups"] }),
  });
}

export function useRestoreBackup() {
  return useMutation({
    mutationFn: (v: { name: string; confirm: string }) =>
      api<{ preRestore: string }>("POST", `/api/backups/${encodeURIComponent(v.name)}/restore`, { confirm: v.confirm }),
  });
}

export const RESTORED_FLAG = "sprezza.restored";
