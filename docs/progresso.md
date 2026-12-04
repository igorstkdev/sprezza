# Progresso da construção

Atualizado ao fim de cada sessão. A próxima sessão começa lendo este arquivo.

## Estado atual

- Fatia em andamento: **3 — Projeto Simples** (ainda não iniciada)
- Última sessão: 03/12/2026 — fatia 2 (Pessoas, rate card, alocação, horas) concluída

## Fatias

| # | Fatia | Status | Regras cobertas | Observações |
| --- | --- | --- | --- | --- |
| 1 | Fundação | Concluída | NUC-01, 02, 03, 04, 05, 08 · COR-01, 02, 03 · USR-01, 02, 03, 04, 05, 07 | 26 testes de regra contra Postgres real + 5 `test.todo` (regras transferidas) + 3 fluxos e2e. Ver pendências da fatia 1 |
| 2 | Pessoas, rate card, alocação, horas | Concluída | NUC-06, NUC-07 | 20 testes novos (46 no total + 3 `test.todo` de outras fatias) + 2 fluxos e2e. Ver pendências da fatia 2 |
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

## Fatia 2 — o que foi feito

- **Banco:** migração `0004` (`time_entry`, `alert`, enum `alert_severity`) e `0005` com a função `apply_business_table(t)`, que aplica a uma tabela nova os triggers de colunas padrão e auditoria, a RLS e os grants sem DELETE. Use-a nas próximas fatias.
- **API** (`apps/api/src/routes/slice2.ts` + serviços):
  - `/api/rate-cards` (só PMO): `resolveRate` pega primeiro o valor da pessoa e depois o do cargo atual dela.
  - `/api/absences`.
  - `/api/projects/:id/members`: `evaluateOverload` devolve `warnings[]` e abre ou resolve o alerta NUC-06.
  - `/api/time-entries`: a taxa e o custo ficam congelados na gravação.
  - `/api/alerts`.
  - Código 23P01 (vigência sobreposta) agora responde 409.
  - O helper `assertManagesProject` libera o PMO e o Gerente/Responsável do projeto.
- **Web:** telas Valor/hora, detalhe de Pessoa (ausências e selo de sobrecarga), detalhe de Projeto (membros e alocação com aviso NUC-06, horas do projeto) e Minhas horas. Componente `WarningPanel` para aviso que não bloqueia.
- **Seed:** rate cards por cargo e por pessoa, alocações e um caso de sobrecarga na org Alfa. **e2e:** `e2e/slice2.spec.ts`.
- **Revisão do spec-reviewer (03/12/2026):** corrigidos estes pontos, cada um com teste:
  - a auditoria mostrava valor/hora e custo a Admin e Gestor;
  - editar só as horas reprecificava o apontamento pela tabela atual;
  - o Leitor membro conseguia apontar horas (matriz §2.6: Leitor só consulta);
  - a correção de `project_member` não reavaliava a NUC-06;
  - arquivar a Pessoa não encerrava o alerta dela;
  - não dava para limpar o fim de vigência na tela.

## Decisões tomadas durante a construção

| Data | Decisão (Igor) |
| --- | --- |
| 03/12/2026 | PostgreSQL 16 em Docker: compose para dev, Testcontainers nos testes |
| 03/12/2026 | Fatia 1 inclui USR-01 a 05 e 07; USR-06 fica para as fatias 4/6 |
| 03/12/2026 | Sessão de login: 12 h fixas a partir do login, sem renovação |
| 03/12/2026 | Pessoas: Admin, PMO e Gestor cadastram e editam; todos os perfis consultam |
| 03/12/2026 | Pessoa arquivada: o usuário dela não entra mais e as sessões abertas caem na hora (migração `0003`, teste NUC-08) |
| 03/12/2026 | Mudança só de último acesso, tentativas falhas ou bloqueio vai para o log de acesso, não para `audit_log` (§11.3). Perfil, desativação e senha continuam auditados (USR-04) |
| 03/12/2026 | Redefinir senha (Admin) encerra na hora as sessões abertas do usuário (teste USR-02) |
| 03/12/2026 | Redefinir senha (Admin) desbloqueia: zera tentativas e o bloqueio do USR-07 (teste USR-07) |
| 03/12/2026 | Auditoria do Gestor: só projetos em que é Gerente ou Responsável (confirma o que já está implementado) |
| 03/12/2026 | Na troca de senha, errar a senha atual conta para o bloqueio de 5 tentativas (USR-07). Bloqueado, a troca é recusada com 423 até com a senha certa, como o login (teste USR-07) |
| 03/12/2026 | Arquivar a Pessoa do último Admin ativo é recusado com USR-01, como a desativação. Admin com Pessoa arquivada deixa de contar como Admin ativo (teste USR-01) |
| 03/12/2026 | Login, logout e "encerrar sessões" ficam só no log de acesso, fora de `audit_log` (confirma o que já está implementado) |
| 03/12/2026 | Correção sem nenhum valor diferente do atual é recusada: 422 COR-02, missing "Ao menos um campo com valor diferente do atual", nada é gravado. A comparação é feita no tipo da coluna (teste COR-02) |

| 03/12/2026 | `time_entry`: alvo (tarefa, item, cartão) opcional na fatia 2; "exatamente um alvo" entra na fatia 3, e a partir dela apontamento só no projeto é recusado |
| 03/12/2026 | Sem valor/hora vigente (pessoa nem cargo) na data: apontamento recusado, 422 NUC-07, missing "Valor/hora vigente para <Pessoa> em dd/mm/aaaa" |
| 03/12/2026 | NUC-06: alerta persistido em `alert`, um aberto por pessoa, não bloqueia, resolve quando a soma volta a ≤ 100%; ausência fica fora (mapa de capacidade, fatia 9) |
| 03/12/2026 | Horas: cada pessoa aponta só as próprias, em projeto do qual é membro. Alocação: PMO e Gestor Gerente/Responsável do projeto. Ausência: Admin, PMO, Gestor. Valor/hora e custo: só PMO vê (inclusive na auditoria) |

| 03/12/2026 | Ausências: todos os perfis veem o período; o motivo só Admin, PMO e Gestor (para os demais `reason` vem nulo e a tela mostra "Ausente") (teste NUC-01) |
| 03/12/2026 | Horas só em projeto ativo: apontar, editar ou arquivar apontamento de projeto encerrado ou cancelado é recusado com 422, missing "Projeto ativo (situação atual: …)" (teste NUC-07) |

Escolhas de implementação da fatia 2 (sem regra nova, para revisão):
- O cargo usado no rate card é o `job_title` atual da pessoa.
- Mudar a data do apontamento busca a taxa vigente na nova data; mudar só as horas mantém a taxa congelada.
- NUC-06: membro sem % não conta; data nula = período aberto daquele lado; contam só membros não arquivados de projetos `active`. O título do alerta aponta o primeiro dia acima de 100%.
- Horas > 0, sem limite diário (a spec não fixa um).
- Ao realocar uma pessoa num papel que tinha sido arquivado, o registro arquivado volta a valer (a unicidade é por projeto, pessoa e papel).

Escolhas de implementação (sem regra nova, registradas para revisão):
- A 5ª senha errada já responde 423 (USR-07) informando o bloqueio; a 6ª, mesmo certa, também.
- Senha e hash nunca entram na auditoria; a troca aparece como `"password_changed": true`.
- Arquivar (NUC-08) é um UPDATE de `archived_at`; aparece na auditoria como `update`.
- Log de acesso em arquivo próprio (`apps/api/logs/access.log`, JSON por linha): login ok, falha, bloqueio e logout.
- Sem proxy reverso: o IP gravado vem da conexão (`trustProxy: false`). Rever no instalador (fatia 12) se houver proxy HTTPS.

## Perguntas abertas para o Igor

Nenhuma. As 2 perguntas da fatia 2 foram respondidas em 03/12/2026 (tabela de decisões acima).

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
  - Criação de projeto pela API (`createProject` na matriz) fica para a fatia 3.
- Fatia 2:
  - Fatia 3: "exatamente um alvo" em `time_entry` (FKs para `task`, check `= 1`, aceitar o alvo no `timeEntryInputSchema`).
  - Fatias 3+: mudar o status ou arquivar um projeto precisa chamar `evaluateOverload` para as pessoas alocadas nele.
  - Fatia 9: ausência no mapa de capacidade; painel de alertas (reconhecer, dono).
  - Sem teste de concorrência para NUC-06. Há lock advisory por pessoa e índice único `alert_open_uq`.
  - Editar ausência não existe (só criar e arquivar).
  - As telas não foram conferidas no tema escuro.
- ~~Exportar as abas "Modelo de dados" e "Gabaritos de teste"~~ — feito em 03/12/2026 (`docs/spec/13` e `14`).
