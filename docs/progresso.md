# Progresso da construção

Atualizado ao fim de cada sessão. A próxima sessão começa lendo este arquivo.

## Estado atual

- Fatia em andamento: **4 — Tradicional I** (ainda não iniciada)
- Última sessão: 04/12/2026 — fatia 3 (Projeto Simples) concluída

## Fatias

| # | Fatia | Status | Regras cobertas | Observações |
| --- | --- | --- | --- | --- |
| 1 | Fundação | Concluída | NUC-01, 02, 03, 04, 05, 08 · COR-01, 02, 03 · USR-01, 02, 03, 04, 05, 07 | 26 testes de regra contra Postgres real + 5 `test.todo` (regras transferidas) + 3 fluxos e2e. Ver pendências da fatia 1 |
| 2 | Pessoas, rate card, alocação, horas | Concluída | NUC-06, NUC-07 | 20 testes novos (46 no total + 3 `test.todo` de outras fatias) + 2 fluxos e2e. Ver pendências da fatia 2 |
| 3 | Projeto Simples | Concluída | SIM-01, 02, 03, 04 | 42 testes novos (88 no total + 4 `test.todo`; SIM-05 transferida para a fatia 4) + 2 fluxos e2e (7 no total). Ver pendências da fatia 3 |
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

## Fatia 3 — o que foi feito

- **Banco:**
  - `0006` cria as tabelas `simple_task_status`, `task` (modelo §13, colunas do Tradicional ainda nulas), `task_dependency` e `project_health`, os enums `task_status`, `task_kind`, `dependency_type` e `health_level`, e a FK `time_entry.task_id`.
  - `0007` aplica `apply_business_table` nas três tabelas de negócio. `project_health` tem RLS e grants, mas não tem trigger de auditoria, porque é resultado de cálculo. A migração também cria os 4 status padrão por org e o check `time_entry_exactly_one_target`. Os apontamentos antigos sem alvo ganham a tarefa "Horas apontadas antes das tarefas", código 0. Por fim, cria a função `sweep_org_ids()` (SECURITY DEFINER), usada pela varredura.
- **API:**
  - Rotas em `apps/api/src/routes/simple.ts`:
    - `POST /api/projects` (só o tipo Simples nesta fatia) e `DELETE /api/projects/:id`, que arquiva, reavalia a NUC-06 e resolve os SIM-03;
    - `/api/projects/:id/tasks` (CRUD + `/move`);
    - `/api/projects/:id/import/preview` e `/import`;
    - `/api/simple-statuses`.
  - Serviços:
    - `task-service`: SIM-01, dependências, ciclo e SIM-02;
    - `simple-rules-service`: SIM-03, SIM-04, `orgToday`, calendário;
    - `sweep-service`: varredura ao subir e a cada 15 min, desligável com `DAILY_SWEEP=false`;
    - `import-service`: xlsx via `exceljs`, CSV/TAB próprio;
    - `simple-status-service`.
  - Funções puras em `lib/workdays.ts` (dias úteis) e `lib/rank.ts` (LexoRank simplificado).
  - `GET /api/projects` devolve `health`. `GET /api/alerts` agora inclui os alertas de que o usuário é dono e os SIM-03 dos projetos em que ele é Responsável, qualquer que seja o perfil.
  - `time_entry` exige `taskId` da tarefa do mesmo projeto e devolve `taskName`. Um 409 de unicidade agora traz `missing[]`.
- **Web:**
  - Projetos: "Novo projeto" e coluna Saúde.
  - Projeto Simples com abas:
    - **Grade:** TanStack Table; edição na célula; "Depois de"; arrastar e Alt+Setas; colar do Excel; vencida destacada; aviso SIM-02 no `WarningPanel`.
    - **Gantt:** SVG próprio, com setas fim→início e linha de hoje.
    - **Membros** e **Horas.**
  - Assistente de importação em 3 passos e tela "Status do Simples" (só o PMO). Minhas horas: a tarefa é obrigatória.
  - As telas foram conferidas por captura nos temas claro e escuro.
- **e2e:**
  - `e2e/slice3.spec.ts` cobre dois fluxos: criar projeto → importar CSV → grade e Gantt → atrasar A move B; e o BlockedPanel do SIM-01.
  - `slice2.spec.ts` agora escolhe a tarefa ao apontar horas.
- **Revisão do spec-reviewer (04/12/2026):** SIM-01..04 OK; SIM-05 transferida. Corrigido, com teste:
  - importar e ver o alerta valem para o Responsável de qualquer perfil;
  - trocar o Responsável reatribui o dono dos alertas SIM-03;
  - código de projeto duplicado responde com `missing[]`;
  - o SIM-02 só empurra quando há sobreposição (começar no sábado depois de uma tarefa de sexta não move).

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

| 04/12/2026 | Status do Simples: o PMO cria status com nome livre, cada um numa das 4 categorias fixas (Não iniciada, Em andamento, Concluída, Cancelada); as regras usam a categoria (tabela `simple_task_status`) |
| 04/12/2026 | SIM-02 em dias úteis (calendário + feriados): a sucessora começa no dia útil seguinte ao término da antecessora, mantém a duração em dias úteis e empurra em cascata; só para frente |
| 04/12/2026 | SIM-03: um alerta por tarefa; dono = responsável da tarefa ou, sem ele, o Responsável do projeto, que também vê; avaliado a cada escrita e na varredura diária; notificação na fatia 10 |
| 04/12/2026 | Simples: PMO e Responsável do projeto editam tudo (membros, importação, tarefas); Membro cria e edita tarefas; Leitor só consulta |
| 04/12/2026 | SIM-05 vai para a fatia 4; Kanban e calendário do Simples ficam como pendência |
| 04/12/2026 | SIM-04: canceladas fora da conta; projeto sem tarefas = n_a; saúde geral = pior das dimensões aplicáveis |
| 04/12/2026 | Dependência do Simples: várias antecessoras, só fim-início sem defasagem; vale a que termina por último; ciclo recusado |
| 04/12/2026 | Aprovadas com o plano: vencida = término < hoje (fuso da org) e categoria fora de concluída/cancelada; SIM-01 recusa com 422 "Término em ou após o início"; código do projeto digitado e único por org; Gestor que cria vira Responsável, PMO indica; início em fim de semana não é corrigido |

Escolhas de implementação da fatia 3 (sem regra nova, para revisão):
- SIM-02:
  - a restrição vale em toda escrita: criar B "depois de A", ou mudar o início de B, para antes do término de A também ajusta B;
  - empurra só quando há sobreposição;
  - sucessora concluída ou cancelada não é movida, e antecessora cancelada não empurra ninguém;
  - tarefa sem início não é empurrada;
  - a duração mínima é 1 dia útil.
- As datas da tarefa são opcionais. O `%` é digitado e opcional (§6.1) e não entra em nenhum cálculo.
- SIM-03 só vale em projeto ativo. O dono do alerta é buscado nesta ordem: responsável da tarefa → membro `responsible` → `project_manager` → `manager_person_id`. Com exatamente 10% de tarefas vencidas, a saúde fica âmbar.
- Status: a categoria não muda depois de criado; status padrão ou em uso não é arquivado.
- Importação:
  - o responsável é casado pelo nome ou e-mail da Pessoa, e o status pelo nome;
  - "Depois de" aceita o código ou o nome na planilha, ou o nome de uma tarefa já existente, separados por `;` ou `,`;
  - o código da planilha não vira o código da tarefa;
  - uma linha ruim recusa tudo (o código da recusa é SIM-01 se houver alguma linha com SIM-01).
- A varredura roda ao subir a API e a cada 15 minutos, então a virada do dia é percebida em até 15 minutos.
- Tarefas, status e projeto podem ser editados mesmo com o projeto encerrado (a spec não trata disso). Arquivar projeto continua com PMO ou Gestor Gerente/Responsável, como a alocação da fatia 2.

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
| SIM-05 | 4 | Promoção para Tradicional depende de EAP e TAP; `test.todo` em `SIM.rules.test.ts` |

USR-05 não foi transferida: a visibilidade usa `project`, `project_member` e `viewer_scope`, que já existem, e está testada (Colaborador, Leitor com escopo, PMO, Admin, acesso por URL direta). A criação de projeto (fatia 3) precisa respeitar a mesma regra.

## Pendências

- Fatia 1:
  - Regras transferidas: ver a tabela acima.
  - Criação de projeto pela API (`createProject` na matriz) fica para a fatia 3.
- Fatia 2:
  - ~~"Exatamente um alvo" em `time_entry`~~ — feito na fatia 3.
  - Arquivar projeto já reavalia a NUC-06 (fatia 3). Falta o mesmo para a mudança de status do projeto, que ainda não tem tela nem rota (fatias 4+).
  - Fatia 9: ausência no mapa de capacidade; painel de alertas (reconhecer, dono).
  - Sem teste de concorrência para NUC-06. Há lock advisory por pessoa e índice único `alert_open_uq`.
  - Editar ausência não existe (só criar e arquivar).
  - As telas não foram conferidas no tema escuro.
- ~~Exportar as abas "Modelo de dados" e "Gabaritos de teste"~~ — feito em 03/12/2026 (`docs/spec/13` e `14`).
- Fatia 3:
  - SIM-05 (promoção para Tradicional) na fatia 4.
  - Kanban e calendário do Simples (visões dos mesmos dados).
  - Notificação do SIM-03 ao responsável e ao gestor (fatia 10). Hoje o alerta é só um registro, listado em `/api/alerts`.
  - Correção de registro (COR) para `task` ainda não está em `CORRECTABLE`.
  - FKs de `time_entry.backlog_item_id` e `ops_card_id` (fatias 6 e 11).
  - Na grade, as últimas colunas (%, Depois de, Observação) ficam na rolagem horizontal em telas de até ~1440 px.
  - A grade esconde ações só pelo perfil global, não pelo papel no projeto: o Leitor vê os controles e recebe o BlockedPanel.
  - `POST /import` devolve `adjusted` como contagem, não como lista.
