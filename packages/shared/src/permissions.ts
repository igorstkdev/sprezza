// Matriz de permissões por perfil global (docs/spec/02-nucleo-comum.md §2.6).
// A API é a fonte da verdade (NUC-01); o front-end usa a mesma tabela
// apenas para esconder ações que seriam recusadas.
import type { GlobalRole } from "./enums.js";

export const CAPABILITIES = {
  manageUsers: ["admin"],
  manageLicense: ["admin"],
  managePolicy: ["pmo"],
  manageRateCards: ["pmo"],
  correctRecord: ["pmo"],
  /** Decisão do Igor (03/12/2026): Admin, PMO e Gestor mantêm Pessoas. */
  managePersons: ["admin", "pmo", "manager"],
  createProject: ["pmo", "manager"],
  viewFullPortfolio: ["pmo"],
  /** Gestor vê só a auditoria dos seus projetos (checado por projeto). */
  viewAudit: ["admin", "pmo", "manager"],
} as const satisfies Record<string, readonly GlobalRole[]>;

export type Capability = keyof typeof CAPABILITIES;

export function can(role: GlobalRole, capability: Capability): boolean {
  return (CAPABILITIES[capability] as readonly GlobalRole[]).includes(role);
}
