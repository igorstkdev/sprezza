import type { Capability, GlobalRole, RuleCode } from "@sprezza/shared";
import { CAPABILITIES, GLOBAL_ROLE_LABELS, can } from "@sprezza/shared";
import type { AutomationCtx, DbContext } from "../db/client.js";
import { RuleError } from "./errors.js";

export interface AuthCtx {
  sessionId: string;
  userId: string;
  orgId: string;
  personId: string;
  role: GlobalRole;
  mustChangePassword: boolean;
  ip: string | null;
  /** Fatia 10: a ação é de uma automação, com as permissões de quem a configurou (AUT-01). */
  automation?: AutomationCtx | null;
}

export function dbCtx(auth: AuthCtx): DbContext {
  return { orgId: auth.orgId, userId: auth.userId, ip: auth.ip, automation: auth.automation ?? null };
}

/** NUC-01: toda escrita checa permissão no servidor. */
export function assertCan(auth: AuthCtx, capability: Capability, code: RuleCode = "NUC-01"): void {
  if (can(auth.role, capability)) return;
  const roles = (CAPABILITIES[capability] as readonly GlobalRole[]).map((r) => GLOBAL_ROLE_LABELS[r]);
  throw new RuleError(403, code, "Seu perfil não permite esta ação.", [
    `Perfil ${roles.join(" ou ")}`,
  ]);
}
