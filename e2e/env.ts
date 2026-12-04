// Ambiente dos testes e2e: banco próprio (sprezza_e2e) no Postgres do docker compose,
// API em 3402 e web em 5174, para não tocar nos dados de desenvolvimento.
// Senhas abaixo são de TESTE, só para ambiente local.
export const E2E_DB = "sprezza_e2e";
export const OWNER_BASE = "postgres://sprezza_owner:sprezza_owner_dev@localhost:55432";
export const OWNER_URL = `${OWNER_BASE}/${E2E_DB}`;
export const APP_URL = `postgres://sprezza_app:sprezza_app_dev@localhost:55432/${E2E_DB}`;
export const API_PORT = 3402;
export const WEB_PORT = 5174;

export const PASSWORD = "senha-e2e-forte-1";
export const TEMP_PASSWORD = "provisoria-e2e-1";
export const USERS = {
  admin: "e2e.admin",
  novo: "e2e.novo",
  bloqueio: "e2e.bloqueio",
  criado: "e2e.criado",
  pmo: "e2e.pmo",
  gestor: "e2e.gestor",
  colab: "e2e.colab",
} as const;
/** Fatia 2: nomes e projetos usados no fluxo de horas e alocação. */
export const COLAB_NAME = "Clara Colaboradora";
export const PROJECTS = { horas: "E2E-A", outro: "E2E-B" } as const;
export const FREE_PERSON = "Pessoa Sem Usuário";
/** Fatia 3: tarefas semeadas nos projetos da fatia 2. */
export const TASK_NAMES = { horas: "Tarefa de horas", outro: "Tarefa do outro" } as const;
