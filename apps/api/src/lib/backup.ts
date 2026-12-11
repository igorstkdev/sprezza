// Regras puras do backup (§11.2, INS-05 e INS-06): nome do arquivo,
// retenção e "hora do backup automático".

export const BACKUP_KINDS = ["auto", "manual", "pre-restore", "pre-update"] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

export const RETENTION_DEFAULT_DAYS = 30;
export const RETENTION_MIN_DAYS = 1;
export const RETENTION_MAX_DAYS = 365;
/** Hora local a partir da qual o backup automático do dia é feito. */
export const AUTO_BACKUP_HOUR = 2;

/** sprezza-20261210T153000123Z-manual.dump (instante em UTC, com milissegundos). */
const NAME = /^sprezza-(\d{8}T\d{9}Z)-(auto|manual|pre-restore|pre-update)\.dump$/;

export function backupFileName(at: Date, kind: BackupKind): string {
  const stamp = at.toISOString().replace(/[-:.]/g, ""); // 20261210T153000123Z
  return `sprezza-${stamp}-${kind}.dump`;
}

/** Lê nome → instante e tipo; null para qualquer outro arquivo (inclusive caminhos). */
export function parseBackupFileName(name: string): { at: Date; kind: BackupKind } | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const s = m[1]!;
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}.${s.slice(15, 18)}Z`;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? null : { at, kind: m[2] as BackupKind };
}

export interface BackupRef {
  name: string;
  at: Date;
  kind: BackupKind;
}

/**
 * INS-06: backups com mais de `retentionDays` dias são apagados, mas o mais
 * recente fica sempre (mesmo antigo), para nunca restar zero backups.
 */
export function selectExpired<T extends BackupRef>(backups: T[], retentionDays: number, now: Date): T[] {
  if (backups.length === 0) return [];
  const sorted = [...backups].sort((a, b) => b.at.getTime() - a.at.getTime());
  const limit = now.getTime() - retentionDays * 86_400_000;
  return sorted.slice(1).filter((b) => b.at.getTime() < limit);
}

/** Data (AAAA-MM-DD) e hora locais de um instante num fuso IANA. */
export function localParts(at: Date, timeZone: string): { date: string; hour: number } {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/**
 * INS-06: o automático do dia sai na primeira checagem depois das 02:00
 * locais em que ainda não houver backup automático daquele dia. Servidor
 * desligado às 2h faz o backup quando voltar.
 */
export function isAutoBackupDue(backups: BackupRef[], now: Date, timeZone: string): boolean {
  const today = localParts(now, timeZone);
  if (today.hour < AUTO_BACKUP_HOUR) return false;
  return !backups.some((b) => b.kind === "auto" && localParts(b.at, timeZone).date === today.date);
}
