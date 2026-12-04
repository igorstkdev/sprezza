// Catálogo dos códigos de regra. Fonte: docs/spec/02-nucleo-comum.md.
// Toda recusa de regra devolve RuleErrorBody com um destes códigos.

export const RULES = {
  "NUC-01": "Toda escrita passa por verificação de permissão no servidor",
  "NUC-02": "Senha guardada com argon2id; a API nunca devolve senha ou hash",
  "NUC-03": "Dados isolados por organização (Row-Level Security)",
  "NUC-04": "Todo INSERT, UPDATE e DELETE grava auditoria com antes/depois",
  "NUC-05": "O registro de auditoria não pode ser editado nem apagado",
  "NUC-06": "Alocação acima de 100% no mesmo período gera alerta",
  "NUC-07": "Custo de horas usa o valor/hora vigente na data do apontamento",
  "NUC-08": "Exclusão de registro com histórico é lógica (arquivar)",
  "COR-01": "Só o PMO pode corrigir registro",
  "COR-02": "A correção altera dados, nunca o estado",
  "COR-03": "Correção exige motivo com no mínimo 15 caracteres",
  "COR-04": "Item baselinado corrigido mostra a marca \"corrigido\"",
  "COR-05": "Cada correção conta no Índice de Aderência",
  "USR-01": "Sempre existe ao menos um Administrador ativo",
  "USR-02": "Usuário desativado perde o acesso na hora",
  "USR-03": "Ninguém altera o próprio perfil global",
  "USR-04": "Mudança de perfil, desativação e redefinição de senha são auditadas",
  "USR-05": "Usuário só vê projetos em que é membro, salvo PMO e Leitor com escopo",
  "USR-06": "Usuário desativado não ocupa papel obrigatório em projeto ativo",
  "USR-07": "Senha mínima de 10 caracteres; bloqueio de 15 min após 5 falhas",
  "SIM-01": "Término não pode ser anterior ao início",
  "SIM-02": "Tarefa com dependência é empurrada quando a antecessora atrasa",
  "SIM-03": "Tarefa vencida e não concluída gera alerta ao responsável e ao gestor",
  "SIM-04": "Projeto Simples entra no portfólio com saúde calculada por prazo",
  "SIM-05": "Promoção para Tradicional preserva histórico e auditoria",
} as const;

export type RuleCode = keyof typeof RULES;

/** Corpo de erro padrão de regra: { code, message, missing }. */
export interface RuleErrorBody {
  code: RuleCode | "AUTH" | "VALIDATION" | "NOT_FOUND";
  message: string;
  missing: string[];
}

export const PASSWORD_MIN_LENGTH = 10;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;
export const SESSION_HOURS = 12;
export const CORRECTION_REASON_MIN = 15;
