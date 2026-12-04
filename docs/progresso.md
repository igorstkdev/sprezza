# Progresso da construção

Atualizado ao fim de cada sessão. A próxima sessão começa lendo este arquivo.

## Estado atual

- Fatia em andamento: **2 — Pessoas, rate card, alocação, horas** (ainda não iniciada)
- Última sessão: 03/12/2026 — fatia 1 (Fundação) concluída

## Fatias

| # | Fatia | Status | Regras cobertas | Observações |
| --- | --- | --- | --- | --- |
| 1 | Fundação | Concluída | NUC-01, 02, 03, 04, 05, 08 · COR-01, 02, 03 · USR-01, 02, 03, 04, 05, 07 | 21 testes de regra contra Postgres real + 5 `test.todo` (regras transferidas) + 3 fluxos e2e. Ver pendências da fatia 1 |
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
- **Testes de fluxo (e2e)**: `pnpm test:e2e` (Playwright + `@playwright/test`, Microsoft Edge já instalado, sem baixar navegador). Recria o banco `sprezza_e2e` (`e2e/prepare-db.ts`), sobe API em `127.0.0.1:3402` e web em `127.0.0.1:5174` (convive com o `pnpm dev`). Fluxos: senha provisória → troca obrigatória → acesso; 5 tentativas erradas → bloqueio de 15 min (6ª recusada com a senha certa); Admin cria, desativa (sessão cai na hora) e reativa usuário. Skill `webapp-testing` instalada em `.claude/skills/` e usada para conferir as telas.
- **Pessoa arquivada** (decisão do Igor): o usuário dela não entra mais e as sessões abertas caem (migração `0003`, `archivePerson`, teste NUC-08).
- **Ambiente** (tudo no disco A:): projeto em `A:\Projetos\sprezza\sprezza`; store/cache do pnpm em `A:\Ferramentas\pnpm-*`; cache do npm em `A:\Ferramentas\npm-cache`; dados do Postgres no volume Docker (WSL do Docker em `A:\DockerDesktopWSL`). Portas: banco 55432, API 3401 (5433 e 3333 já estavam ocupadas por outros programas).

## Decisões tomadas durante a construção

| Data | Decisão (Igor) |
| --- | --- |
| 03/12/2026 | PostgreSQL 16 em Docker: compose para dev, Testcontainers nos testes |
| 03/12/2026 | Fatia 1 inclui USR-01 a 05 e 07; USR-06 fica para as fatias 4/6 |
| 03/12/2026 | Sessão de login: 12 h fixas a partir do login, sem renovação |
| 03/12/2026 | Pessoas: Admin, PMO e Gestor cadastram e editam; todos os perfis consultam |
| 03/12/2026 | Pessoa arquivada: o usuário dela não entra mais e as sessões abertas caem na hora (migração `0003`, teste NUC-08) |
| 03/12/2026 | Mudança só de último acesso, tentativas falhas ou bloqueio vai para o log de acesso, não para `audit_log` (§11.3). Perfil, desativação e senha continuam auditados (USR-04) |

Escolhas de implementação (sem regra nova, registradas para revisão):
- A 5ª senha errada já responde 423 (USR-07) informando o bloqueio; a 6ª, mesmo certa, também.
- Senha e hash nunca entram na auditoria; a troca aparece como `"password_changed": true`.
- Gestor vê auditoria só de projeto em que é Gerente ou Responsável (`project_manager` ou `responsible`).
- Arquivar (NUC-08) é um UPDATE de `archived_at`; aparece na auditoria como `update`.
- Log de acesso em arquivo próprio (`apps/api/logs/access.log`, JSON por linha): login ok, falha, bloqueio e logout.
- Sem proxy reverso: o IP gravado vem da conexão (`trustProxy: false`). Rever no instalador (fatia 12) se houver proxy HTTPS.

## Perguntas abertas para o Igor (da revisão da fatia 1)

1. Redefinir senha deve encerrar as sessões ativas do usuário? (§2.6 lista "encerrar sessões" como ação separada; hoje não encerra.)
2. Redefinir senha deve desbloquear um usuário bloqueado por tentativas (USR-07)? Hoje não desbloqueia: o bloqueio de 15 min segue valendo.
3. Auditoria do Gestor ("do seu projeto"): basta ser membro, ou só Gerente/Responsável como está hoje?
4. A troca de senha (senha atual errada) deve contar para o bloqueio de 5 tentativas?
5. Arquivar a Pessoa do **último Admin ativo**: hoje o arquivamento passa e esse Admin deixa de entrar, mas continua contando para a USR-01 — a organização pode ficar sem Admin utilizável. Recusar o arquivamento com USR-01, como na desativação? (achado médio do spec-reviewer)
6. Login, logout e "encerrar sessões" devem ir para `audit_log` além do log de acesso? Hoje só o log de acesso registra.
7. Correção com valores iguais aos atuais: hoje responde 200 e não grava nada em `audit_log`. Recusar (nada a corrigir) para não sumir do Índice de Aderência (COR-05)?

### Revisão do spec-reviewer (03/12/2026)

NUC-01..05, 08 · COR-01..03 · USR-01..05, 07: **OK**, cada uma com teste de nome iniciado pelo código. NUC-06/07, COR-04/05 e USR-06: transferidas (tabela abaixo). Achados baixos anotados para revisão futura: mensagem bruta do Postgres em `missing[]` nos 422 genéricos; 401 × 423 permite saber se um username existe; valores corrigidos sem validação de tipo além do banco; testes de USR-05 sem o caso do Gestor e de NUC-02 sem varrer `/api/audit`.

## Regras transferidas

Cada uma está no código como `test.todo` com o código no nome, no arquivo da sua família (`apps/api/test/NUC|COR|USR.rules.test.ts`).

| Regra | Fatia de destino | Motivo |
| --- | --- | --- |
| NUC-06 | 2 | Depende de alocação por período (`project_member.allocation_pct`) e do alerta de sobrecarga |
| NUC-07 | 2 | Depende do apontamento de horas (`time_entry`) e do rate card por vigência |
| COR-04 | 5 | Depende de baseline (`baseline_item`); a correção já grava `audit_log.action = 'correction'` |
| COR-05 | 9 | Depende do Índice de Aderência (`adherence_score`); mesma fonte da correção |
| USR-06 | 6 (PO/SM) e 4 (Gerente/Patrocinador) | Depende dos papéis obrigatórios de projeto e de projeto ativo por tipo |

USR-05 não foi transferida: a visibilidade usa `project`, `project_member` e `viewer_scope`, que já existem, e está testada (Colaborador, Leitor com escopo, PMO, Admin, acesso por URL direta). A criação de projeto (fatia 3) precisa respeitar a mesma regra.

## Pendências

- Fatia 1:
  - Regras transferidas: ver a tabela acima.
  - Responder às perguntas abertas 1 a 7 acima.
  - O PATH de sistema do Windows desta máquina perdeu `C:\Windows\System32` (só tem FFmpeg e Docker). O `pnpm test:e2e` contorna isso (`e2e/global-teardown.ts`), mas vale restaurar.
  - Criação de projeto pela API (`createProject` na matriz) fica para a fatia 3.
- ~~Exportar as abas "Modelo de dados" e "Gabaritos de teste"~~ — feito em 03/12/2026 (`docs/spec/13` e `14`).
