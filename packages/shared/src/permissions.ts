// Matriz de permissões por perfil global (docs/spec/02-nucleo-comum.md §2.6).
// A API é a fonte da verdade (NUC-01); o front-end usa a mesma tabela
// apenas para esconder ações que seriam recusadas.
import type { GlobalRole } from "./enums.js";

export const CAPABILITIES = {
  manageUsers: ["admin"],
  manageLicense: ["admin"],
  /** Fatia 12 (INS-04): backup e restauração da instalação, só o Administrador. */
  manageBackup: ["admin"],
  managePolicy: ["pmo"],
  manageRateCards: ["pmo"],
  correctRecord: ["pmo"],
  /** Decisão do Igor (03/12/2026): Admin, PMO e Gestor mantêm Pessoas. */
  managePersons: ["admin", "pmo", "manager"],
  /** Decisão do Igor (03/12/2026): ausência segue a regra de Pessoas. */
  manageAbsences: ["admin", "pmo", "manager"],
  /** Decisão do Igor (03/12/2026): valores/hora e custo de horas só o PMO vê. */
  viewCosts: ["pmo"],
  /**
   * Alocar pessoas em projeto: PMO sempre; Gestor só onde é Gerente ou
   * Responsável (checado por projeto no serviço). Decisão do Igor, 03/12/2026.
   */
  manageAllocations: ["pmo", "manager"],
  /** Alertas: PMO todos; Gestor os das pessoas dos seus projetos. */
  viewAlerts: ["pmo", "manager"],
  createProject: ["pmo", "manager"],
  /** Trocar patrocinador ou gerente do Tradicional: só o PMO (decisão do Igor, 04/12/2026). */
  changeRequiredRoles: ["pmo"],
  /** Trocar PO ou SM do Scrum: só o PMO (decisão do Igor, 07/12/2026). */
  changeScrumRoles: ["pmo"],
  /** Status configuráveis do Simples (§6.1): só o PMO. */
  manageSimpleStatuses: ["pmo"],
  viewFullPortfolio: ["pmo"],
  /**
   * Painel do PMO (§8.3), pela linha "Ver portfólio completo" da §2.6: PMO tudo,
   * Gestor só os seus projetos, Leitor o concedido; Admin e Colaborador não.
   */
  viewDashboard: ["pmo", "manager", "viewer"],
  /** Cadastro de portfólio e programa e o programa do projeto: só o PMO (decisão do Igor, 09/12/2026). */
  managePortfolio: ["pmo"],
  /** Gestor vê só a auditoria dos seus projetos (checado por projeto). */
  viewAudit: ["admin", "pmo", "manager"],
  /**
   * Fatia 10: automações (camada 3) e lembretes do projeto: PMO sempre; Gestor só
   * onde é Gerente/Responsável/PO (checado por projeto no serviço).
   */
  manageAutomations: ["pmo", "manager"],
  /** Servidor de e-mail (SMTP): só o Admin (decisão do Igor, 10/12/2026). */
  manageSmtp: ["admin"],
  /** Fatia 11: Quadro Operacional. PMO e Gestor criam quadros (decisão do Igor, 10/12/2026). */
  createOpsBoard: ["pmo", "manager"],
  /** CFG-01: configuração do ambiente (modo, nome e logo). */
  manageSettings: ["admin"],
  /** GRP-02: cadastro de empresas do grupo (o PMO de empresa é recusado no serviço). */
  manageCompanies: ["pmo"],
} as const satisfies Record<string, readonly GlobalRole[]>;

export type Capability = keyof typeof CAPABILITIES;

/** Pedido do Igor (14/12/2026): o Proprietário tem todas as capacidades (USR-08). */
export function can(role: GlobalRole, capability: Capability): boolean {
  if (role === "owner") return true;
  return (CAPABILITIES[capability] as readonly GlobalRole[]).includes(role);
}

/** PMO ou Proprietário: quem tem os poderes de PMO nos projetos que vê. */
export function isPmoRole(role: GlobalRole): boolean {
  return role === "pmo" || role === "owner";
}

/** Administrador ou Proprietário: quem tem os poderes técnicos (USR-01 conta os dois). */
export function isAdminRole(role: GlobalRole): boolean {
  return role === "admin" || role === "owner";
}
