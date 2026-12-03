# Progresso da construção

Atualizado ao fim de cada sessão. A próxima sessão começa lendo este arquivo.

## Estado atual

- Fatia em andamento: **2 — Pessoas, rate card, alocação, horas** (ainda não iniciada)
- Última sessão: 03/12/2026 — fatia 1 (Fundação) concluída

## Fatias

| # | Fatia | Status | Regras cobertas | Observações |
| --- | --- | --- | --- | --- |
| 1 | Fundação | Concluída | NUC-01, 02, 03, 04, 05, 08 · COR-01, 02, 03 · USR-01, 02, 03, 04, 05, 07 | 20 testes de regra contra Postgres real. Ver pendências da fatia 1 |
| 2 | Pessoas, rate card, alocação, horas | Não iniciada | — | Tabelas `rate_card` (com vigência sem sobreposição) e `absence` já existem |
| 3 | Projeto Simples | Não iniciada | — | |
| 4 | Tradicional I (TAP, EAP, CPM) | Não iniciada | — | |
| 5 | Tradicional II (baseline, CR, EVM) | Não iniciada | — | |
| 6 | Scrum | Não iniciada | — | |
| 7 | Híbrido | Não iniciada | — | |
| 8 | Ferramentas de gestão | Não iniciada | — | |
| 9 | Saúde, alertas, painel do PMO | Não iniciada | — | |
| 10 | Notificações e automações | Não iniciada | — | |
| 11 | Quadro Operacional | Não iniciada | — | |
| 12 | Instalador, backup, licença | Não iniciada | — | |

## Fatia 1 — o que foi feito

- **Monorepo** pnpm: `apps/api` (Fastify + Drizzle), `apps/web` (React + Vite + Tailwind v4), `packages/shared` (enums, códigos de regra, matriz de permissões, schemas Zod). TypeScript 6 (o typescript-eslint ainda não aceita o 7).
- **Banco** (migrações em `apps/api/db/migrations`):
  - `0000` funções base: `uuid_generate_v7()`, `app_org_id()`, `app_user_id()`, papel `sprezza_app` (sem BYPASSRLS, não é dono).
  - `0001` tabelas do Núcleo (gerada pelo Drizzle Kit) + `portfolio`, `program`, `project`, `project_member`.
  - `0002` `audit_log` particionado por mês e bloqueado para UPDATE/DELETE/TRUNCATE até para o dono (NUC-05); trigger genérico de auditoria; trigger de colunas padrão; RLS por `org_id` em todas as tabelas; o papel da aplicação não tem DELETE (NUC-08); funções `auth_find_user` / `auth_find_session` (SECURITY DEFINER) para o login antes de existir org no contexto.
  - Contexto por transação: a API faz `set_config('app.org_id' | 'app.user_id' | 'app.ip', …, true)` em `withTx` (`apps/api/src/db/client.ts`).
- **API**: login com argon2id, cookie httpOnly de 12 h, bloqueio de 15 min após 5 falhas, troca obrigatória da senha provisória, usuários (criar, perfil, desativar/reativar, redefinir senha, encerrar sessões, histórico), pessoas (CRUD com arquivamento), projetos (só leitura com visibilidade USR-05), correção de registro, consulta de auditoria. Toda recusa: `{ code, message, missing[] }`.
- **Web**: tokens gerados de `docs/design/tokens.json` (`scripts/gen-tokens.mjs`), Geist local (@fontsource), temas claro/escuro/sistema, textos em `apps/web/src/i18n/pt-BR.ts`. Telas: Entrar, Trocar senha, Layout base (menu lateral + seletor de tema), Início, Projetos, Pessoas, Usuários. Componentes: Button, TextField/SelectField, StatusPill, BlockedPanel, Toast, ThemeSwitch, Dialog, DataGrid.
- **Ambiente** (tudo no disco A:): projeto em `A:\Projetos\sprezza\sprezza`; store/cache do pnpm em `A:\Ferramentas\pnpm-*`; cache do npm em `A:\Ferramentas\npm-cache`; dados do Postgres no volume Docker (WSL do Docker em `A:\DockerDesktopWSL`). Portas: banco 55432, API 3401 (5433 e 3333 já estavam ocupadas por outros programas).

## Decisões tomadas durante a construção

| Data | Decisão (Igor) |
| --- | --- |
| 03/12/2026 | PostgreSQL 16 em Docker: compose para dev, Testcontainers nos testes |
| 03/12/2026 | Fatia 1 inclui USR-01 a 05 e 07; USR-06 fica para as fatias 4/6 |
| 03/12/2026 | Sessão de login: 12 h fixas a partir do login, sem renovação |
| 03/12/2026 | Pessoas: Admin, PMO e Gestor cadastram e editam; todos os perfis consultam |
| 03/12/2026 | Mudança só de último acesso, tentativas falhas ou bloqueio vai para o log de acesso, não para `audit_log` (§11.3). Perfil, desativação e senha continuam auditados (USR-04) |

Escolhas de implementação (sem regra nova, registradas para revisão):
- A 5ª senha errada já responde 423 (USR-07) informando o bloqueio; a 6ª, mesmo certa, também.
- Senha e hash nunca entram na auditoria; a troca aparece como `"password_changed": true`.
- Gestor vê auditoria só de projeto em que é Gerente ou Responsável (`project_manager` ou `responsible`).
- Arquivar (NUC-08) é um UPDATE de `archived_at`; aparece na auditoria como `update`.
- Log de acesso em arquivo próprio (`apps/api/logs/access.log`, JSON por linha): login ok, falha, bloqueio e logout.
- Sem proxy reverso: o IP gravado vem da conexão (`trustProxy: false`). Rever no instalador (fatia 12) se houver proxy HTTPS.

## Perguntas abertas para o Igor (da revisão da fatia 1)

1. Arquivar uma Pessoa que tem usuário: hoje o usuário continua ativo e entra. Recusar o arquivamento enquanto houver usuário ativo, ou desativar o usuário junto?
2. Redefinir senha deve encerrar as sessões ativas do usuário? (§2.6 lista "encerrar sessões" como ação separada; hoje não encerra.)
3. Redefinir senha deve desbloquear um usuário bloqueado por tentativas (USR-07)? Hoje não desbloqueia: o bloqueio de 15 min segue valendo.
4. Auditoria do Gestor ("do seu projeto"): basta ser membro, ou só Gerente/Responsável como está hoje?
5. A troca de senha (senha atual errada) deve contar para o bloqueio de 5 tentativas?

## Pendências

- Fatia 1:
  - **USR-06** (usuário desativado não ocupa papel obrigatório): implementar quando existirem PO/SM (fatia 6) e Gerente/Patrocinador (fatia 4).
  - **COR-04** (marca "corrigido" em item baselinado): fatia 5. A fonte já existe: `audit_log.action = 'correction'`.
  - **COR-05** (correção conta no Índice de Aderência): fatia 9, mesma fonte.
  - **NUC-06/07**: fatia 2.
  - Criação de projeto pela API (`createProject` na matriz) fica para a fatia 3.
  - Instalar a skill `webapp-testing` e escrever os fluxos Playwright (login → troca de senha → usuários).
- ~~Exportar as abas "Modelo de dados" e "Gabaritos de teste"~~ — feito em 03/12/2026 (`docs/spec/13` e `14`).
