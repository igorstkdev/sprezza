import type { Capability, GlobalRole, RuleCode } from "@sprezza/shared";
import { CAPABILITIES, GLOBAL_ROLE_LABELS, can, isAdminRole, isPmoRole } from "@sprezza/shared";
import type { AutomationCtx, DbContext } from "../db/client.js";
import { RuleError } from "./errors.js";

export interface AuthCtx {
  sessionId: string;
  userId: string;
  orgId: string;
  personId: string;
  role: GlobalRole;
  /** GRP-01: empresa do PMO de empresa; null = grupo inteiro (e sempre null fora do PMO). */
  companyScope?: string | null;
  mustChangePassword: boolean;
  ip: string | null;
  /** Fatia 10: a ação é de uma automação, com as permissões de quem a configurou (AUT-01). */
  automation?: AutomationCtx | null;
}

export function dbCtx(auth: AuthCtx): DbContext {
  return { orgId: auth.orgId, userId: auth.userId, ip: auth.ip, automation: auth.automation ?? null };
}

/** NUC-01: toda escrita checa permissão no servidor. */
/** GRP-04: capacidades que valem para o grupo inteiro (o PMO de empresa não tem). */
const GROUP_WIDE: readonly Capability[] = ["managePolicy", "manageRateCards", "manageSimpleStatuses", "managePortfolio", "manageCompanies"];

export function assertCan(auth: AuthCtx, capability: Capability, code: RuleCode = "NUC-01"): void {
  if (can(auth.role, capability)) {
    if (GROUP_WIDE.includes(capability) && auth.role === "pmo" && auth.companyScope) {
      throw new RuleError(403, capability === "manageCompanies" ? "GRP-02" : "GRP-04",
        "Isto vale para o grupo inteiro: só o PMO do grupo altera.", ["Ser PMO do grupo ou Proprietário"]);
    }
    return;
  }
  const roles = (CAPABILITIES[capability] as readonly GlobalRole[]).map((r) => GLOBAL_ROLE_LABELS[r]);
  throw new RuleError(403, code, "Seu perfil não permite esta ação.", [
    `Perfil ${roles.join(" ou ")}`,
  ]);
}

/** PMO ou Proprietário (USR-08). O PMO de empresa só exerce isso nos projetos que vê (GRP-01). */
export function isPmo(auth: Pick<AuthCtx, "role">): boolean {
  return isPmoRole(auth.role);
}

/** PMO do grupo ou Proprietário: quem altera o que vale para o grupo inteiro (GRP-02, GRP-04). */
export function isGroupPmo(auth: Pick<AuthCtx, "role" | "companyScope">): boolean {
  return auth.role === "owner" || (auth.role === "pmo" && !auth.companyScope);
}

/** Administrador ou Proprietário. */
export function isAdmin(auth: Pick<AuthCtx, "role">): boolean {
  return isAdminRole(auth.role);
}

/** GRP-04: o que vale para o grupo inteiro só o PMO do grupo altera. */
export function assertGroupPmo(auth: AuthCtx, what: string): void {
  if (!isPmo(auth) || isGroupPmo(auth)) return;
  throw new RuleError(403, "GRP-04", `${what} vale para o grupo inteiro: só o PMO do grupo altera.`, ["Ser PMO do grupo"]);
}
