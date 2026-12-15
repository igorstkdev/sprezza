# Progresso da construção

Atualizado ao fim de cada sessão. A próxima sessão começa lendo este arquivo.

## Estado atual

- Próxima fatia: nenhuma no roteiro (§12.1). Falta o teste de instalação limpa numa máquina Windows nova (roteiro em `installer/TESTE-INSTALACAO.md`), que fica com o Igor
- Última sessão: 14/12/2026 — segunda rodada de refinamentos do Igor: Proprietário, empresas do grupo, configurações, perfil, busca, relatório da sprint, painel, HTTPS confiável e instalador 1.1.0 (ver "Refinamentos de 14/12/2026, segunda rodada"). Antes, na mesma data: painéis de projetos, botão voltar, OPS-08, identidade v2 e instalador 1.0.0

## Fatias

| # | Fatia | Status | Regras cobertas | Observações |
| --- | --- | --- | --- | --- |
| 1 | Fundação | Concluída | NUC-01, 02, 03, 04, 05, 08 · COR-01, 02, 03 · USR-01, 02, 03, 04, 05, 07 | 26 testes de regra contra Postgres real + 5 `test.todo` (regras transferidas) + 3 fluxos e2e. Ver pendências da fatia 1 |
| 2 | Pessoas, rate card, alocação, horas | Concluída | NUC-06, NUC-07 | 20 testes novos (46 no total + 3 `test.todo` de outras fatias) + 2 fluxos e2e. Ver pendências da fatia 2 |
| 3 | Projeto Simples | Concluída | SIM-01, 02, 03, 04 | 42 testes novos (88 no total + 4 `test.todo`; SIM-05 transferida para a fatia 4) + 2 fluxos e2e (7 no total). Ver pendências da fatia 3 |
| 4 | Tradicional I (TAP, EAP, CPM) | Concluída | TRD-01, 07, 08 · SIM-05 · USR-06 (Gerente/Patrocinador) | 124 testes (+ 3 `test.todo`), gabaritos G1/G1.1/G1.2/G2 exatos + e2e `slice4.spec.ts` (10 fluxos no total). Ver pendências da fatia 4 |
| 5a | Tradicional II (baseline, CR, avanço, EVM) | Concluída | TRD-02, 03, 04, 05, 06, 09, 11, 12, 16, 17, 18 · COR-04 | 158 testes (+ 2 `test.todo`), G3 exato + e2e `slice5.spec.ts` (16 fluxos no total). Ver pendências da fatia 5a |
| 5b | Tradicional II (aceite, G3, G4, encerramento) | Concluída | TRD-10, 13, 14, 15 | 176 testes (+ 2 `test.todo`) + e2e `slice5b.spec.ts` (20 fluxos no total). Ver pendências da fatia 5b |
| 6 | Scrum | Concluída | SCR-01 a 21 · USR-06 (PO/SM) | 207 testes (+ 1 `test.todo`) + e2e `slice6.spec.ts` (27 fluxos no total). Ver pendências e perguntas da fatia 6 |
| 7 | Híbrido | Concluída | HIB-01 a 06 | 233 testes (+ 1 `test.todo`; 26 do Híbrido) + e2e `slice7.spec.ts` (30 fluxos no total). Ver pendências da fatia 7 |
| 8a | Ferramentas de gestão I (registros, Ishikawa, GUT, vínculos) | Concluída | FER-01, 02, 03, 04, 06, 07 | 258 testes (+ 1 `test.todo`; 25 FER) + e2e `slice8.spec.ts` (33 fluxos no total). Ver pendências da fatia 8a |
| 8b | Ferramentas de gestão II (documentos, gates, Canvas) | Concluída | FER-05 | 273 testes (+ 1 `test.todo`; 15 novos em `FER.documents.rules.test.ts`) + e2e `slice8b.spec.ts` (35 fluxos no total). Ver pendências da fatia 8b |
| 9a | Saúde, alertas, Índice de Aderência | Concluída | §8.1, §8.2, §8.4 · COR-05 · G4 | 314 testes (26 em `HEALTH.rules`, 15 em `HEALTH.lib`; sem `test.todo`) + e2e `slice9a.spec.ts` (37 fluxos no total). Ver pendências da fatia 9a |
| 9b | Painel do PMO, capacidade, previsão Scrum, encerrar Scrum | Concluída | §8.3, §8.4 (painel e ranking), §8.5 · §2.6 (ver portfólio) | 343 testes (20 em `PMO.rules`, 9 em `PMO.lib`) + e2e `slice9b.spec.ts` (39 fluxos no total). Ver pendências da fatia 9b |
| 10 | Notificações e automações | Concluída | AUT-01 a 05 · §9.2 | 377 testes (24 em `AUT.rules`, 10 em `AUT.lib`) + e2e `slice10.spec.ts` (42 fluxos no total). Ver pendências da fatia 10 |
| 11 | Quadro Operacional | Concluída | OPS-01 a 07 (família nova) · §6.2 | 415 testes (11 em `OPS.lib`, 27 em `OPS.rules`) + e2e `slice11.spec.ts` (45 fluxos no total). Ver pendências da fatia 11 |
| 12 | Instalador, backup, atualização, licença | Concluída (falta a instalação limpa em máquina nova) | INS-01 a 06 (família nova) · §11.2 · §11.3 (HTTPS) | 442 testes (10 em `INS.lib`, 17 em `INS.rules`) + e2e `slice12.spec.ts` (48 fluxos no total) + ensaio de instalação, restauração e atualização nesta máquina. Ver pendências da fatia 12 |

## Ajustes de 14/12/2026 (pedido do Igor)

- **Painéis de projetos:** Início mostra a saúde dos projetos ativos (faixa verde/âmbar/vermelho), os alertas abertos, os painéis dos projetos e os quadros. Projetos virou grade de painéis (`ProjectPanel`) com filtro por tipo, busca, "mostrar encerrados" e alternância Painéis/Lista (guardada no navegador). A linha do tempo do painel mostra onde hoje cai entre início e término (só datas; nenhum indicador calculado na tela).
- **Botão voltar** (`BackButton`) no detalhe do projeto, do quadro e da pessoa: volta pelo histórico; aberto por link direto, vai para a lista.
- **OPS-08 (regra nova):** o quadro pode ser vinculado a um projeto ou ficar independente. Vincula/desvincula quem configura o quadro (Responsável ou PMO, OPS-07) e vê o projeto (USR-05); projeto inexistente/arquivado → 422. Migração `0034` (`ops_board.project_id` + trigger de mesma organização). `GET /api/ops-boards?projectId=`. O vínculo não muda as regras do quadro e ele continua fora dos indicadores (OPS-06). Tela: campo "Projeto vinculado" no novo quadro e na Configuração, filtro Vinculados/Independentes, chip do projeto no quadro e "Quadros do projeto" (com "Novo quadro do projeto") no detalhe do projeto. 3 testes novos em `OPS.rules` (30 no arquivo, todos passando).
- **Identidade v2:** logo em `docs/design/logo/` e `apps/web/public/brand/`; tokens v2 (marinho, esmeralda, cor por tipo, `on-ink`, `selected`); menu lateral marinho agrupado (Trabalho, Gestão, Administração), tema por ícones, tela de entrada com o cronograma da marca, favicon. CLAUDE.md e `docs/design/README.md` atualizados.
- **Instalador do cliente (1.0.0):** no formato do Quote — senha provisória do Administrador gerada pelo `install.ps1` e mostrada na última tela, conferência de portas livres, licença `.lic` ao lado do instalador já vem preenchida, abrir no navegador ao terminar, ícone e imagens da marca no assistente (`installer/assets`, `gerar-imagens.ps1`).
- e2e: `openProject` dos specs passou a abrir o projeto pelo painel (`data-testid="project-panels"`) e o link do menu "Projetos" usa `exact: true`.
- Pendências: `docs/spec/13` (modelo) e §6.2 ainda não citam `ops_board.project_id` nem OPS-08 (não mexi na spec sem pedido); telas internas (abas do Tradicional/Scrum, grades) herdaram os tokens novos mas não foram redesenhadas uma a uma; capturas antigas em `docs/design/capturas-*` mostram a identidade v1.

## Refinamentos de 14/12/2026, segunda rodada (pedido do Igor)

Decisões do Igor nesta rodada: perfil novo **Proprietário**; **empresas dentro do grupo** (uma instalação = o grupo); modo Pessoal/Colab muda **só a marca**; documentação de projeto fica de fora (a aba Documentos já atende).

- **USR-08 Proprietário** (`owner`, valor novo do enum `global_role`): soma Administrador, PMO e Gestor (`can()` devolve tudo; `isPmo`/`isAdmin` em `lib/auth-context.ts`); as regras de método continuam valendo. Só um Proprietário concede, retira, desativa ou redefine a senha de um Proprietário. Conta como Administrador na USR-01. O instalador cria o usuário inicial como Proprietário. Instalações existentes: depois das migrações, `runMigrations` promove uma vez o Administrador ativo mais antigo de cada organização sem Proprietário (marca `organization.settings.ownerBootstrap`; orgs novas já nascem marcadas). Fora da migração porque o valor novo do enum só pode ser usado depois de confirmado.
- **USR-09 perfil**: `GET/PATCH /api/me/profile` (e-mail e telefone da Pessoa; foto, apresentação e página inicial do usuário), foto em `GET /api/avatars/:userId`. Foto PNG/JPG/WEBP até 256 KB, conferida pelos bytes. Tela Meu perfil (`/perfil`), menu da conta no rodapé do menu lateral, foto no menu, login abre na página inicial escolhida.
- **GRP-01 a 05 empresas do grupo** (migração `0035`): `company`, `project_company`, `person.company_id`, `app_user.company_scope_id` (abrangência do PMO), `project.company_id` (líder), `ops_board.company_id`, triggers de mesma organização. PMO de empresa vê e exerce poder de PMO só nos projetos/quadros da empresa dele (líder ou participante) — `visibleTo`, `pmoOn`, alertas, auditoria, quadros; cria só na própria empresa; política, valores/hora, status do Simples, portfólios e empresas são do PMO do grupo (`assertCan` recusa com GRP-04/GRP-02). Empresa com projeto/quadro ativo não é arquivada. Telas: Configurações › Empresas, abrangência do PMO em Usuários, empresa líder e participantes no projeto, escolha da empresa ao criar projeto/quadro, chip da empresa nos painéis, filtro por empresa no Painel.
- **CFG-01/02 configurações**: `GET/PATCH /api/settings` (nome, modo, logo em `organization.settings`), `GET /api/branding` (+ `/logo`). Só Administrador/Proprietário altera. Logo PNG/JPG/WEBP/SVG até 512 KB; SVG com script/eventos é recusado e as imagens saem com CSP `sandbox`. Configurações virou área em abas (Geral, Empresas, Licença, Backups, E-mail, Política, Status do Simples) — as rotas antigas continuam. No modo Colab, a logo da empresa da pessoa (ou da organização) divide o topo do menu com a do Sprezza.
- **Relatório da sprint**: `GET .../sprints/:id/report` (compromisso, entregue, devolvido, incluído na renegociação, % do compromisso, velocity × média das 3 anteriores, burndown, dailies, impedimentos, ações da Retro, Review e Retro). Aparece na Review, na Retro e depois de encerrada, com o gráfico de velocity por sprint. "Abrir Planning" some em projeto encerrado.
- **Busca global**: `GET /api/search?q=` (projetos, tarefas, backlog, riscos, issues, documentos, quadros, cartões, pessoas), sem acento e só o que a pessoa vê; paleta com Ctrl+K ou "/".
- **Painel**: filtros de projeto e empresa, faixa "O que pede atenção" (contagens dos números do servidor, com atalho para a seção), barras de atraso e de custo × orçamento nas tabelas.
- **Portfólios**: passo a passo de como o projeto entra no portfólio (portfólio › programa › projeto), projetos dentro de cada programa e "Projetos sem programa" com troca rápida.
- **Interface**: tema em menu suspenso; marcador do menu que desliza entre itens; gesto próprio de cada ícone ao passar o ponteiro; transição curta entre páginas; rodapé "Sprezza © 2027 - Sistema de Gestão de Projetos | Desenvolvido por Igor Cruz"; respeita `prefers-reduced-motion`.
- **Demonstração**: Scrum concluído DEMO-QUOTE "Desenvolvimento do Quote" (5 sprints, velocity 18/16/21/24/20, burndown dia a dia, Product Goal alcançado); datas das sprints do DEMO-APP recuadas (burndown real); portfólio "Transformação digital" com 2 programas; empresas Aurora Distribuidora e Horizonte Atacado (B2B compartilhado); modo Colab.
- **HTTPS confiável**: o instalador cria uma autoridade local, emite o certificado do servidor (nome, localhost e IPs; 825 dias), confia nela em LocalMachine\Root e apaga a chave privada da autoridade. A atualização troca o certificado autoassinado das instalações 1.0.0 e renova quando faltam menos de 120 dias. A desinstalação tira a autoridade da lista de confiança. Outras máquinas da rede: importar `sprezza-autoridade.cer` da pasta de dados.
- **1.1.1:** Sair encerra a sessão e abre `/entrar` do mesmo endereço com recarga completa (antes ficava no Início vazio); e2e em `auth.spec.ts`. A demonstração completa uma carga feita por versão anterior (só acrescenta DEMO-QUOTE, datas das sprints do DEMO-APP, portfólio e empresas; não muda o modo do ambiente); teste em `DEMO.test.ts`. Instalação do Igor nesta máquina atualizada para 1.1.1 e demonstração completada nela; o usuário `igor` foi promovido a Proprietário direto no banco (o automático promoveu o `admin`).
- Testes: `GRP.rules.test.ts` (16: USR-08, USR-09, GRP-01 a 05, CFG-01/02, busca), relatório da sprint no fluxo completo do `SCR.rules`, demonstração em `DEMO.test.ts`.
- Pendências: `docs/spec/` não cita Proprietário, empresas, configurações nem as regras USR-08/09, GRP e CFG (não mexi sem pedido); IPs no certificado mudam se o servidor trocar de IP (o nome da máquina continua valendo); Firefox usa a própria lista de confiança.

## Ajustes de 15/12/2026 (pedido do Igor, versão 1.2.0, instalada na máquina do Igor)

- **Resultado da sprint coerente com o burndown:** cumprido = Feito até o término da sprint (mesma régua do burndown). O que ficou pronto depois e foi apresentado na Review conta na velocity, mas aparece à parte ("Feito após o término"); o relatório traz também "Restante no término" (último dia do burndown). Causa do caso relatado: ao completar a demonstração antiga (1.1.1), as datas de conclusão do DEMO-APP foram calculadas a partir de hoje e não das datas da sprint; corrigido no cenário (datas a partir do início de cada sprint) e nos dados da instalação do Igor.
- **Burndown colorido:** o restante fica vermelho acima do ideal, verde abaixo e azul igual (cada trecho com a cor do dia em que termina); legenda própria.
- "Mostrar encerrados e cancelados" em Projetos fica guardado por usuário no navegador.
- Logo do Sprezza maior no menu e na entrada; a entrada mostra um Gantt que se monta (semanas, barras, dependências, avanço, marco e linha de hoje).
- **Painel × Relatório:** o antigo Painel do PMO (§8.3, as quatro perguntas em tabelas) virou **Relatório** (`/relatorio`). O **Painel** (`/painel`) mostra KPIs em gráficos, com os quatro grupos escolhidos pelo Igor: saúde e prazo (rosca da saúde, % no prazo, atraso médio, 5 mais atrasados), custo (CPI e SPI do portfólio = ΣEV/ΣAC e ΣEV/ΣPV, com as faixas da §8.1; orçamento × EAC × AC; CPI/SPI por semana das fotos do EVM), entrega ágil (velocity e compromisso cumprido das últimas 6 sprints por projeto Scrum, previsão P50/P85) e operação e equipe (ocupação média da semana, pessoas acima de 100%, aderência média, lead time e vazão de cada quadro). Calculado em `GET /api/portfolio/kpis` (`kpi-service.ts`), com os mesmos filtros e a mesma visibilidade do Relatório; os filtros valem para as duas telas durante a sessão.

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

## Fatia 4 — o que foi feito

- **Banco:** migração `0008` (Drizzle) cria `charter`, `wbs_node`, `cpm_result` e os enums `wbs_kind` e `wbs_execution_mode`, mais a FK `task.wbs_node_id`. A `0009` aplica `apply_business_table` em `charter` e `wbs_node`. `cpm_result` tem RLS e grants, sem auditoria (é resultado de cálculo). Dois triggers protegem a estrutura:
  - `wbs_node_parent`: Entrega fica sob Fase e Pacote sob Entrega, no mesmo projeto;
  - `task_wbs`: no Tradicional a tarefa fica num pacote do projeto; no Simples, `wbs_node_id` é nulo.
- **CPM puro** em `apps/api/src/lib/cpm.ts`:
  - passagem de ida e de volta com TI/II/TT/IT e defasagem; folga total; Kahn com desempate estável;
  - o ciclo é devolvido com as tarefas envolvidas (TRD-08).
- **Datas:** `lib/workdays.ts` ganhou `workdaySeries` e `cpmDates` (índice de dia útil → data; marco no dia do término da antecessora).
- **Gabaritos:** `TRD.lib.test.ts` confere G1, G1.1, G1.2 e G2 exatos, mais lag negativo e IT.
- **Serviços:**
  - `traditional-service`: acesso, TAP (rascunho, aprovação só do patrocinador, somente leitura depois) e `advancePhase` (G1 com TRD-01; do Planejamento recusa com TRD-04 até a fatia 5).
  - `schedule-service`: EAP com códigos gerados pela posição e somas do pacote; tarefas, dependências e `recomputeCpm` em toda escrita, que grava `cpm_result` e as datas planejadas.
  - `promotion-service`: SIM-05.
  - `project-service.createProject` aceita Tradicional: patrocinador, gerente e início obrigatórios; nasce na Iniciação com TAP vazio.
  - USR-06 (`assertNoRequiredRole`) em `deactivate` e `archivePerson`: 409 com a lista de projetos.
- **Rotas** em `routes/traditional.ts`: `/charter`, `/charter/approve`, `/phase/advance`, `/wbs`, `/schedule/tasks`, `/schedule/dependencies`, `/promote`.
- **Seed:** projeto Tradicional nasce na Iniciação com início, patrocinador e gerente tirados dos membros. ALF-001 tem patrocinador = leitor. `createTask` põe tarefas do Tradicional num ramo "Geral" da EAP.
- **Testes:** `TRD.rules.test.ts` (24), SIM-05 (4) em `SIM.rules.test.ts`, USR-06 em `USR.rules.test.ts`.
- **Troca de patrocinador ou gerente** (decisão do Igor): `POST /api/projects/:id/required-roles`, só o PMO, motivo com no mínimo 15 caracteres, auditada como `method_action` com o motivo. Arquiva o papel antigo em `project_member` e reavalia a NUC-06. A correção de registro recusa `sponsor_person_id` e `manager_person_id` do Tradicional (COR-02), e a tela de Membros não inclui nem arquiva esses papéis. Corrigir `start_date` de um Tradicional recalcula o CPM.
- **Web:**
  - `pages/TraditionalProject.tsx`: stepper de fases e abas TAP, EAP, Cronograma, Gantt, Membros e Horas. Os componentes ficam em `components/trad/` (`CharterTab`, `WbsTab`, `ScheduleTab`, `TradGantt`, `RequiredRolesDialog`).
  - "Novo projeto" ganhou o tipo Tradicional. O projeto Simples ganhou "Promover para Tradicional" (`PromoteDialog`).
  - `MembersPanel` e `ProjectHours` foram para `components/ProjectPanels.tsx`.
  - Capturas nos dois temas em `docs/design/capturas-fatia4/`.
- **e2e** (`e2e/slice4.spec.ts`): Gestor cria → avançar recusado (TRD-01) → patrocinadora aprova → avança → cronograma do G1 com 16 dias úteis e caminho crítico → Gantt → ciclo recusado na tela (TRD-08). O `slice2.spec.ts` abre as abas Horas/Membros, porque o E2E-A é Tradicional.
- **Revisão do spec-reviewer (04/12/2026):** TRD-01, 07 e 08 e os gabaritos estão OK; não houve achado de gravidade alta. Corrigido, com teste:
  - atalhos para trocar papéis (correção de registro e Membros);
  - início corrigido sem recalcular o CPM;
  - `PATCH /persons {active:false}` contornava a USR-06;
  - `GET /charter` gravava;
  - promoção sem reavaliar a NUC-06 e fechando períodos abertos;
  - testes do G1/G2 frouxos.

Escolhas de implementação da fatia 4 (sem regra nova, para revisão):
- `charter` tem `id` próprio e `project_id` único (o modelo usa `project_id` como chave), porque o trigger de auditoria usa `id` como entidade. A coluna `key_stakeholders` não existe no modelo §13, mas "partes interessadas principais" é campo obrigatório do TAP (§4.2).
- TAP completo = os 10 campos do TAP preenchidos (marcos ≥ 1), mais patrocinador e gerente do projeto. Aprovar um TAP já aprovado é recusado.
- O patrocinador aprova seja qual for o perfil global, inclusive Leitor: aprovar é ação do papel no projeto. A aprovação é auditada como `method_action`; a mudança de fase, como `state_change`.
- EAP estrita (Fase → Entrega → Pacote). O código é gerado pela posição e recalculado ao reordenar. Reordenar só entre irmãos. Só nó vazio é arquivado.
- Tarefa tem duração ≥ 1 dia útil; marco tem 0. Lag negativo é aceito, mas nada começa antes do dia 0. O projeto começa no primeiro dia útil em ou após a data de início. Término previsto = maior término planejado.
- Uma dependência por par de tarefas (409 na repetida). TRD-08 recusa com o caminho do ciclo e nada é gravado.
- Tentar digitar datas no Tradicional é ignorado (o schema não aceita os campos).
- Tarefas concluídas e canceladas ficam fora do CPM em qualquer recálculo, não só na promoção, e as dependências que as citam não empurram ninguém. Na fatia 5, com datas reais, isso deve ser revisto.
- Avançar fase exige projeto `active`. TAP, EAP e cronograma de projeto encerrado ou cancelado continuam editáveis, como no Simples (a spec não trata disso). Um Simples encerrado pode ser promovido.
- Limites técnicos: duração até 3650 dias úteis e defasagem entre −3650 e +3650. Um Gerente com perfil Leitor não edita.
- Os schemas Zod validam o corpo antes da checagem de permissão nas rotas do Tradicional. Quem não tem permissão e manda corpo inválido recebe 422 em vez de 403.
- Custo e horas planejados (tarefa, pacote, orçamento do TAP) ficam visíveis a quem vê o projeto. A decisão de 03/12 ("só PMO vê custo") foi lida como valendo para valor/hora e custo de horas apontadas. Confirmar com o Igor.
- Promoção:
  - PMO e Responsável promovem;
  - duração = dias úteis entre início e término do Simples (sem as duas datas, 1);
  - Responsável e Membro viram Membro da equipe;
  - TAP pré-preenchido com objetivo, escopo macro ("Entregas: …") e orçamento;
  - alertas SIM-03 resolvidos e saúde de prazo simples volta a `n_a`;
  - a mudança de tipo é auditada como `method_action`;
  - as datas passam a vir do CPM a partir do início do projeto.
- USR-06 responde 409 (como USR-01) e vale para projeto `active` Tradicional/Híbrido em que a pessoa é `sponsor_person_id` ou `manager_person_id`.

## Fatia 5a — o que foi feito

- **Banco:** `0010` (Drizzle) cria `baseline`, `baseline_item`, `baseline_pv`, `change_request`, `evm_snapshot` (+ `late`), `expense`, `risk` (score gerado), `risk_review`, `raci_assignment` e os enums `cr_status`, `risk_strategy`, `risk_status`, `raci_letter`, `expense_category`; colunas `project.execution_started_on`, `task.last_progress_on`, `cpm_result.forecast_start/finish`. A `0011` aplica `apply_business_table`; `baseline*` e `evm_snapshot` só têm SELECT/INSERT e trigger `reject_mutation` (recusa UPDATE/DELETE até para o dono); índice único de um "A" por entrega e trigger `raci_deliverable`; FK `task.rework_of_task_id`.
- **Puro:** `lib/evm.ts` (PV linear por dia útil, curva S semanal, EV ponderado, índices; G3 exato com a armadilha da média) e `lib/forecast.ts` (CPM de previsão com datas reais e avanço).
- **Serviços:** `baseline-service` (G2: TRD-02/03, versão vN com itens e curva S), `change-request-service` (operações, impacto simulado em savepoint, TRD-06 com impacto recalculado na aprovação, aplica e gera vN+1), `progress-service` (TRD-04/09/11, status derivado), `evm-service` (EVM corrente, snapshot semanal TRD-16, alerta TRD-17), `risk-service` (TRD-12, revisão), `raci-service`, `expense-service`, `policy-service`. `schedule-service.planner` recusa com TRD-05 quando há baseline; funções internas (`insertTask`, `patchTask`, `insertDependency`, `insertWbsNode`, `patchWbsNode`) usadas pela CR. `advancePhase` faz o G2 (grava `execution_started_on`) e, da Execução, recusa com TRD-14 até a 5b. TRD-18 em `time-entry-service`; apontar horas atualiza `last_progress_on` e resolve o TRD-17. Correção de registro aceita `task` (nome, responsável, notas, datas reais; planejados recusados com TRD-05; datas reais revalidadas pela TRD-09) e recusa `start_date` de Tradicional com baseline. A varredura chama `sweepTraditional` (previsão, snapshots, tarefa parada) e aceita `orgIds` nos testes.
- **Rotas** em `routes/traditional-execution.ts`: `/baseline`, `/baseline/approve`, `/schedule/tasks/:taskId/progress`, `/change-requests` (+ `/submit`, `/approve`, `/reject`), `/evm`, `/evm/snapshots`, `/expenses`, `/risks`, `/risks/review`, `/raci`.
- **Testes:** `TRD.execution.rules.test.ts` (29: TRD-02, 03, 04, 05, 06, 09, 11, 12, 16, 17, 18, COR-04, USR-05 das rotas novas) e G3 em `TRD.lib.test.ts`. Total 158 + 2 `test.todo`. O seed grava a tarefa de apontamento do Tradicional em andamento (TRD-18).
- **Web:** abas Riscos, RACI, Baseline e CR (versões, comparação, editor de operações da CR, decisão com nota) e EVM (cartões e curva S em Recharts, adicionado ao web); Cronograma com colunas de execução, diálogo de avanço, aviso TRD-05 e selo "corrigido" (abre a auditoria do item); Despesas na aba Horas; botão de avançar fase no cabeçalho do projeto. Capturas nos dois temas em `docs/design/capturas-fatia5/` (o e2e grava com `CAPTURAS=1`).
- **e2e** `e2e/slice5.spec.ts` (5 testes): G1 → pendências TRD-02/03 e TRD-04 → RACI, TRD-12 e revisão de riscos → patrocinador aprova a baseline → Execução (TRD-14, TRD-09, avanço, despesa, EVM) → CR com impacto, aprovação do patrocinador e baseline v2.
- **Revisão do spec-reviewer (05/12/2026):** todas as regras OK, sem achado alto. Corrigido: TRD-06 usava o impacto congelado na submissão (agora recalcula na aprovação, com teste); avanço igual ao atual "resolvia" o TRD-17; abrir uma CR podia regravar datas planejadas pelo calendário atual (o "antes" agora roda no savepoint); correção de datas reais sem recalcular a previsão nem checar data futura; revisão de riscos com `clock_timestamp()`.

Escolhas de implementação da fatia 5a (sem regra nova, para revisão):
- G2 em dois passos: o patrocinador aprova a baseline (recusa a outros com 403 TRD-04) e o Gerente/PMO avança. Pacote completo = responsável, ao menos uma tarefa, custo e horas > 0 e critério de aceite. Risco crítico sem dono/plano também bloqueia o G2.
- CR só depois da baseline; membros (não Leitor) e PMO criam e submetem; o patrocinador também aprova abaixo do limite; o Gerente rejeita qualquer CR (a TRD-06 trata da aprovação); aprovar e rejeitar exigem nota. Rejeitar não gera baseline. Cancelar tarefa por CR tira a tarefa da baseline nova (o AC dela continua).
- Com baseline, as concluídas voltam ao CPM do plano (revê a nota da fatia 4); a previsão fixa concluídas nas datas reais.
- Avanço: término real exige 100%; datas reais não futuras; lançar o mesmo avanço é recusado (não conta como atualização).
- Snapshot grava reais em `numeric(14,2)`; semanas atrasadas usam o estado do dia da gravação (decisão do Igor), marcadas `late`.
- RACI e riscos editáveis em qualquer fase; o RACI não entra na baseline.
- TRD-18 só no Tradicional; editar horas/data de apontamento de tarefa já concluída continua permitido.

## Fatia 5b — o que foi feito

- **Banco:** `0012` (Drizzle) cria `issue`, `lesson_learned`, `closure_term` e os enums `issue_kind`, `issue_priority`, `issue_status` (com `transferred`). `risk_status` ganha `transferred`, e `risk` ganha `transferred_to`. `wbs_node` ganha `cancelled_at` e `cancelled_by_cr_id`. Checks: transferido exige destino; aceite e cancelamento só em entrega e nunca os dois juntos. A `0013` aplica `apply_business_table` nas três tabelas novas e cria o trigger `wbs_node_closure_final`, que impede desfazer aceite ou cancelamento. Os checks comparam `status::text`, porque o valor novo do enum não pode ser usado na mesma transação.
- **Serviços:**
  - `closing-service`: aceite da entrega (TRD-10), `passG3` (TRD-14), `passG4` (TRD-15: reavalia a NUC-06 e resolve os alertas do projeto) e termo de encerramento (rascunho e aprovação).
  - `issue-service`: issues (TRD-13) e lições aprendidas.
  - `advancePhase` agora faz o G3 e o G4.
  - CR: operação `cancel_deliverable` e regra de que o aceite é final. CR só na Execução.
  - A baseline nova deixa de fora a entrega cancelada e o que está abaixo dela.
  - `GET /wbs` traz o estado da entrega, quem tem o "A" do RACI e `packageCompleted`.
  - No Encerramento, avanço e horas são recusados (despesas já eram só na Execução).
  - Risco ganhou `transferredTo`.
- **Rotas** em `routes/traditional-closing.ts`: `/wbs/:nodeId/accept`, `/issues`, `/lessons` e `/closure-term` (+ `/approve`).
- **Testes:** `TRD.closing.rules.test.ts` (17) e um TRD-02 novo em `TRD.execution.rules.test.ts`. Os cenários do Tradicional foram para `test/trd-fixtures.ts`, que a 5a também usa. Total: 176 + 2 `test.todo`.
- **Web:**
  - EAP: estado da entrega (aberta, aceita por quem e quando, cancelada pela CR), botão "Registrar aceite" para o "A" e selo "Concluído" no pacote.
  - Abas novas: Issues (`IssuesTab`), Lições (`LessonsTab`) e Encerramento (`ClosureTab`, com o checklist do G4 vindo do servidor e o termo).
  - Riscos ganharam o status Transferido. A CR ganhou a operação "Cancelar entrega". O botão do cabeçalho mostra "Encerrar projeto" no Encerramento.
  - Capturas nos dois temas em `docs/design/capturas-fatia5b/`.
- **e2e** `e2e/slice5b.spec.ts` (4 testes): G3 recusado (TRD-14) → CR cancela a entrega 2 → aceite recusado com tarefa aberta (TRD-10) e registrado pela patrocinadora → Encerramento → issue crítica sem prazo recusada (TRD-13) → encerrar sem lição recusado (TRD-15) → lição, termo aprovado → Encerrado. O `slice5.spec.ts` foi ajustado à nova mensagem do TRD-14.
- **Revisão do spec-reviewer (07/12/2026):** TRD-10, 13, 14 e 15 estão OK, sem achado de gravidade alta. Corrigido:
  - o trigger do aceite final passou a proteger também `accepted_by`, `archived_at` e `cancelled_by_cr_id`;
  - o termo aprovado ficou imutável no banco (`closure_term_approved_final`);
  - testes novos: issue resolvida bloqueia o G4, o G4 resolve os alertas, CR sobre entrega cancelada é recusada e os dois triggers.
  Os achados que dependem de regra viraram perguntas abaixo.

Escolhas de implementação da fatia 5b (sem regra nova, para revisão):
- A tabela `gate` do modelo não foi criada: a fase do projeto e a auditoria `state_change` registram os gates. A evidência por documento fica para a fatia 8.
- Entrega sem nenhuma tarefa pode ser aceita. O "A" aceita qualquer que seja o perfil global (confirmado pelo Igor em 07/12). O aceite é `method_action`, e os gates G3 e G4 são `state_change`.
- "Aceite é final" na CR: a CR é recusada (422 VALIDATION) quando cria, edita ou cancela tarefa, pacote ou dependência (do lado da sucessora) de uma entrega aceita ou cancelada.
- Risco transferido, como o fechado, fica fora da TRD-12.
- O termo só é redigido e aprovado no Encerramento. A ordem do checklist do G4 é: lição, riscos, issues, termo.
- Lição: código LIC-nnn; a fase padrão é a fase atual; excluir é arquivar, e lição arquivada não conta para o G4. Issue: código ISS-nnn, com vínculo opcional a risco ou tarefa do projeto.
- Os snapshots de EVM continuam no Encerramento e param quando o projeto é encerrado.

## Fatia 6 — o que foi feito

- **Banco:** `0014` (Drizzle) cria `agile_scope`, `definition_of_done`, `product_goal`, `backlog_item`, `sprint`, `sprint_item`, `sprint_event`, `retro_action` e os enums do Scrum; FKs pendentes de `time_entry.backlog_item_id`, `issue.backlog_item_id` e `issue.sprint_id`. Índices únicos parciais: um Product Goal ativo por escopo (SCR-21), uma sprint aberta (planejamento a Retro) por escopo (SCR-04/16), um evento de cada tipo por sprint (menos a Daily). Checks: PO ≠ SM, sprint de até 1 mês (SCR-05), item na sprint ⇔ estado A fazer/Em andamento/Feito, `done_at` ⇔ Feito, item no meio da sprint exige o PO (SCR-08). A `0015` aplica `apply_business_table` e cria as defesas no banco: DoD publicada imutável, `sprint_locked_fields` (goal e datas só no planejamento; estado final não muda) e `backlog_item_done_final` (SCR-19).
- **Serviços:**
  - `scrum-service`: acesso por papel (`scrumAccess`, `assertRole`), criação (SCR-01), troca de PO/SM pelo PMO, práticas, Product Goal (SCR-09/21), DoD versionada (SCR-02), impedimentos (`issue` com `kind = impediment`, SCR-18) e alerta de time acima de 10 pessoas (`SCR-TEAM`).
  - `backlog-service`: itens ITM-nnn, refinar/descartar (PO), ordenar (SCR-09), DoD marcada por item, A fazer ↔ Em andamento, Feito (SCR-10, SCR-19), defeito vinculado.
  - `sprint-service`: máquina de estados (Planning → Em andamento → Review → Retro → Encerrada, ou Cancelada), eventos com timebox (SCR-20), SCR-03/04/05/06/07/08/11/12/13/14/15/16/17, ações da Retro e burndown calculado.
  - Horas aceitam item da sprint em andamento como alvo; Membros recusa segundo PO/SM (SCR-01) e PO/SM como Developer; USR-06 cobre PO e SM.
- **Rotas** em `routes/scrum.ts` (`/api/projects/:id/scrum/...`).
- **Testes:** `SCR.rules.test.ts` (30, inclusive o fluxo completo de 2 sprints) e USR-06 de PO/SM. Total: 207 + 1 `test.todo` (COR-05).
- **Web:** `ScrumProject.tsx` com abas Sprint (stepper dos eventos, Planning, quadro com checklist da DoD, Daily, impedimentos abertos, burndown em Recharts, Review, Retro, resumo), Product Backlog (ordem só para o PO, marca "Voltou de sprint", registrar defeito), Product Goal e DoD (versões e práticas), Impedimentos, Membros e Horas; "Trocar PO ou SM" para o PMO; criação de projeto com o tipo Scrum. Hooks em `lib/scrum.ts`, componentes em `components/scrum/`. O rótulo do papel `developer` passou a "Developer" em todos os tipos. Capturas nos dois temas em `docs/design/capturas-fatia6/`.
- **e2e** `e2e/slice6.spec.ts` (7 testes): SCR-01, 02, 03, 07, 09, 10, 11, 12, 14, 15, 17, 19 e 20 vistos na tela, e o ciclo completo da sprint.

- **Revisão do spec-reviewer (07/12/2026):** SCR-01 a 21 OK, sem achado alto, nenhum atalho na sequência da sprint nem bloqueio contornável por outra rota (correção, membros, issues, horas). Corrigido:
  - SCR-18: impedimento sem sprint entra na sprint aberta; o painel e a Review listam todo impedimento aberto do projeto, inclusive de sprint anterior;
  - SCR-10: id de critério da DoD nunca é reaproveitado entre versões (um critério novo herdaria a marcação de um removido);
  - o Leitor recebe 403 antes da checagem de projeto ativo; item Feito ou descartado não muda de posição;
  - alertas SCR-17 (ação ligada depois) e SCR-20 (registro corrigido dentro do limite) passam a ser resolvidos;
  - cancelar uma sprint ainda em planejamento não soma "retorno" nos itens.
  Ficaram como estão (baixos): registrar a Retro de novo acrescenta ações (não há editar/remover ação); horas antigas de item continuam editáveis depois da sprint; mudar a sequência de pontos não revalida estimativas antigas.

Escolhas de implementação da fatia 6 (sem regra nova, para revisão):
- SCR-04 × SCR-16: abrir Planning com outra sprint em planejamento ou em andamento recusa com SCR-04; em Review ou Retro, com SCR-16.
- A Planning é registrada como evento (data e duração) ao iniciar a sprint; sem isso não há timebox para a SCR-20.
- SCR-12: a Review registrada tem feedback e ajustes; "itens apresentados" só é exigido se a sprint tem item Feito. Depois de abrir a Review nada mais vira Feito.
- SCR-17: a ação da Retro "entra no Sprint Backlog" quando é ligada a um item que está na sprint seguinte. O alerta aparece na Planning e é gravado ao iniciar.
- SCR-20: o alerta é por evento registrado (`alert` com `entity_type = sprint_event`); a Daily sempre 15 min; limite = teto × min(dias, 30) / 30, arredondado para baixo.
- Cancelar vale para sprint em planejamento ou em andamento; o item que volta (SCR-15 ou cancelamento) fica Refinado, guarda as marcações da DoD e soma 1 em `returned_count`.
- Item no meio da sprint (SCR-08) precisa estar Refinado, como na Planning.
- Datas sugeridas: início = hoje ou o dia seguinte ao término da última sprint (o que for depois); término = início + duração − 1. Início no passado é aceito.
- Impedimento: código ISS-nnn (mesma sequência das issues), dono padrão = SM, crítico exige dono e prazo (TRD-13, como a issue), não é "transferido".
- Na tela, "Registrar defeito" aparece só em item Feito (o caso comum); a API aceita qualquer item.
- Membros do Scrum só o PMO aloca (o projeto Scrum não tem Gerente/Responsável); o Gestor que cria não vira membro (confirmado pelo Igor).

## Fatia 7 — o que foi feito

- **Banco:** `0016` (Drizzle) cria `agile_scope_member` (Developers do pacote), `task.is_agile_block` (+ índice único de um bloco ativo por pacote), `issue.agile_scope_id` (impedimento por escopo) e deixa PO/SM do `agile_scope` nulos só em escopo de pacote (check `agile_scope_scrum_roles`). A `0017` aplica `apply_business_table` em `agile_scope_member`, cria os triggers `wbs_node_agile` (execução ágil só em projeto Híbrido, HIB-01) e `agile_scope_wbs` (escopo de pacote aponta pacote ágil do mesmo projeto) e liga os impedimentos antigos do Scrum ao escopo do projeto.
- **Scrum por escopo:** `scrumAccess(tx, auth, ref: ScopeRef)` aceita o id do projeto Scrum ou `{ projectId, packageId }`; as funções de `scrum-service`, `backlog-service` e `sprint-service` recebem `ScopeRef`. `routes/scrum.ts` monta as mesmas rotas em `/:id/scrum` e `/:id/packages/:nodeId/scrum`. Impedimentos filtrados por `agile_scope_id`.
- **`hybrid-service`:** `setExecutionMode` (HIB-01, antes do G2), `applyExecutionMode` (também usada pela CR `set_execution_mode`, que cancela as tarefas intocadas do pacote e passa as dependências externas para o bloco), `setPackageTeam`, `listPackages`, `assertPackageCanSprint` (TRD-04 fora da Execução; HIB-02), `syncAgileBlock` (HIB-03: %, status e datas reais da tarefa-bloco; recalcula a previsão), `evaluateSprintsBeyondPackage` (HIB-04, alerta ao Gerente por sprint) e `agilePackageGaps` (HIB-05).
- **Integrações:** `tradReadable` aceita `hybrid`; criação do Híbrido pelo caminho do Tradicional; HIB-06 em `schedule-service` (tarefa em pacote ágil, mover ou arquivar o bloco) e na CR (`cancel_task` do bloco); HIB-03 em `recordProgress`; HIB-05 no aceite da entrega antes da TRD-10; horas na tarefa-bloco recusadas (TRD-18) e item de pacote só na Execução; TRD-17 ignora a tarefa-bloco; a varredura e o EVM incluem o Híbrido; CR aprovada reavalia a HIB-04. Rotas novas em `routes/traditional.ts`: `/wbs/:nodeId/execution-mode`, `/packages`, `/packages/:nodeId/team`.
- **Testes:** `HIB.rules.test.ts` (26) + `hib-fixtures.ts`. Total: 233 + 1 `test.todo`.
- **Web:** tipo Híbrido em "Novo projeto"; o Híbrido abre `TraditionalProject` com a aba **Pacotes ágeis** (`components/trad/PackagesTab.tsx`: seletor, cartão com % do pacote, término planejado e da baseline, time; diálogo "Time do pacote"; aviso HIB-04 com "Abrir change request", que abre o editor de CR já com "Mudar modo do pacote"; sub-abas Sprint, Product Backlog, Product Goal e DoD e Impedimentos reaproveitadas do Scrum com a chave `packageScope(projectId, nodeId)`). EAP: selo "Ágil" e ação "Execução ágil/preditiva" (`ExecutionModeDialog`). Cronograma: selo "Bloco ágil", sem lançar avanço nem adicionar tarefa no pacote ágil. `CrEditor`: operação "Mudar modo do pacote". Capturas nos dois temas em `docs/design/capturas-fatia7/`.
- **e2e** `e2e/slice7.spec.ts` (3 testes): marcar pacote ágil na EAP, bloco no cronograma, time do pacote, % do pacote pelos itens Feitos (HIB-03), aviso HIB-04 com atalho de CR e aceite recusado com HIB-05.
- **Revisão do spec-reviewer (08/12/2026):** HIB-01 a 06 implementadas e testadas; EV usa o % da tarefa-bloco (sem média). Corrigido, com teste:
  - impedimento de pacote aparecia e era resolvido pela lista de issues do projeto (furava a SCR-18);
  - entrega aceita ou cancelada ainda deixava mexer no backlog e nas sprints do pacote (agora somente leitura, como o aceite final);
  - correção de registro mudava as datas reais da tarefa-bloco (recusa com HIB-03);
  - a tela de Membros arquivava quem está no time do pacote (recusa listando o pacote);
  - alerta de time acima de 10 pessoas valia para o Híbrido inteiro (agora por pacote);
  - início real do bloco podia ficar no futuro (usa a data da Planning registrada, se anterior); `syncAgileBlock` agora trava o cronograma;
  - o teste de "dois pacotes independentes" passou a usar dois pacotes ágeis de fato.

Escolhas de implementação da fatia 7 (sem regra nova, para revisão):
- HIB-03: total = estimativas dos itens não descartados; item sem estimativa conta 0; total 0 → 0%. A tarefa-bloco fica em andamento desde a 1ª sprint iniciada (início real = início dela) e concluída (100%, término real = dia do último item Feito) quando não resta item ativo e há ao menos um Feito. Pacote com tudo descartado e nada Feito não conclui (a TRD-10 lista o bloco).
- Marcar como ágil antes do G2 com tarefas no pacote é recusado com HIB-06 (listando as tarefas); desmarcar antes do G2 com itens no backlog é recusado com HIB-01; sem itens, arquiva o bloco, as dependências dele e o escopo.
- Abrir a Planning e iniciar a sprint do pacote fora da Execução recusam com TRD-04; sem PO, SM ou DoD, com HIB-02 (a SCR-02 do Scrum fica atrás dela).
- HIB-04: alerta por sprint (`entity_type = sprint`), dono = Gerente do projeto; avalia sprints iniciadas (inclusive encerradas) contra o término do bloco na baseline de maior versão.
- Time do pacote: pessoas precisam ser membros do projeto (qualquer papel); PO ≠ SM e nenhum dos dois é Developer (SCR-01). O PO/SM do pacote não vira linha em `project_member`.
- O PMO trocando PO/SM depois da 1ª sprint grava `method_action` com o motivo.

## Fatia 8a — o que foi feito

- **Banco:** `0018` (Drizzle) cria `decision` (DEC-nnn; índice único de uma decisão por CR), `stakeholder` (check pessoa XOR nome externo; interesse e influência 1–5), `ishikawa` (+ `action_description` e `closed_at`; um por issue; check `ishikawa_closed_complete` = FER-03 no banco) e `gut_score` (score gerado G×U×T; único por entidade) e os enums `ishikawa_status` e `gut_entity`. A `0019` aplica `apply_business_table` nas quatro e cria o trigger `ishikawa_closed_final` (análise fechada não muda).
- **Acesso comum** (`governance-service.ts`): `governanceReadable` (USR-05, qualquer tipo) e `governanceEditor` (PMO, Gerente/Responsável ou membro; Leitor nunca; projeto encerrado recusa). Riscos, issues e lições passaram a usá-lo; a revisão de riscos (TRD-03) continua só no Tradicional/Híbrido.
- **Serviços:**
  - `risk-service`: FER-01 (`occurrenceIssue` obrigatório ao passar para ocorrido; a issue nasce na mesma transação com `risk_id` e a categoria do risco; TRD-13 recusa a marcação inteira); DTO com `gut` e `linkedIssues`; `?order=gut`.
  - `issue-service`: `insertIssue` reutilizável; FER-02 (`ishikawaSuggestion` = critical/repeated, `ishikawaId`); GUT; `?order=gut`; FER-07 `lessonSuggestions`.
  - `scrum-service`: impedimento ganhou categoria (conta na FER-02) e a sugestão de Ishikawa.
  - Novos: `decision-service` (manual + `recordChangeRequestDecision` chamado na aprovação e na rejeição da CR, FER-04), `stakeholder-service`, `ishikawa-service` (FER-03), `gut-service`.
  - Criação de projeto aceita `tags` (Simples, Tradicional, Scrum); `textArray` foi para `lib/format.ts`.
  - Correção de registro aceita `decision` (inclusive `options` em jsonb) e `stakeholder`.
- **Rotas** em `routes/governance.ts`: `/decisions`, `/stakeholders`, `/ishikawa` (+ `/close`), `/gut`, `/lesson-suggestions`. `/risks`, `/issues` e `/lessons` mantêm os caminhos, agora em todos os tipos.
- **Web:** aba "Governança" no Simples, Scrum, Tradicional e Híbrido, com sub-abas Riscos, Issues, Decisões, Partes interessadas e Lições (Riscos, Issues e Lições saíram da barra principal do Tradicional). `components/governance/`: `OccurredDialog` (FER-01), selo FER-02 com "Abrir Ishikawa", `IshikawaPanel` (6M em grade, até 5 porquês), `GutDialog` e alternador Prioridade/GUT, `DecisionsTab` (selo "Gerada pela CR", sem editar), `StakeholdersTab` (pessoa ou externa + matriz poder × interesse), painel "Lições de outros projetos" e diálogo "Lições relacionadas" ao criar projeto (campo Etiquetas). Hooks em `lib/governance.ts`. Capturas claro/escuro em `docs/design/capturas-fatia8/`.
- **Testes:** `FER.rules.test.ts` (25 testes) + e2e `slice8.spec.ts` (3 fluxos: risco ocorrido → issue → Ishikawa recusado e fechado → decisão → lição sugerida em projeto parecido). `slice5` e `slice5b` entram nas abas pela Governança.
- **Revisão do spec-reviewer (08/12/2026):** FER-01, 02, 03, 04, 06 e 07 OK, sem achado alto, sem contorno por outra rota. Corrigido: correção de `decision.options` (jsonb) daria 500; faltavam testes de Leitor, quem é de fora e projeto encerrado em Ishikawa, GUT, issue e lição, e de Ishikawa com issue de outro projeto. Também corrigido no e2e: o aviso de revisão de riscos (TRD-03) aparecia no Simples.

## Fatia 8b — o que foi feito

- **Banco:** `0020` (Drizzle) cria `document`, `document_version` (único por documento e versão; tamanho ≤ 50 MB), `gate` (único por projeto e gate; `evidence_document_ids uuid[]`) e `project_canvas`, os enums `document_link_type`, `gate_code` e `gate_status`, e as FKs `decision.gate_id → gate` e `expense.document_id → document`. A `0021` cria os gates dos Tradicionais/Híbridos existentes conforme a fase (aprovados com `approved_at = updated_at` do projeto e `approved_by` nulo, por falta da data real), aplica `apply_business_table` nas quatro tabelas e cria os triggers `document_version_immutable` (FER-05: UPDATE/DELETE recusados até para o dono) e `gate_forward_only` (aprovado não volta, aprovação não muda, evidência só cresce, gate não é apagado nem arquivado).
- **Arquivos:** `lib/file-store.ts` grava o upload em temporário calculando o sha256 e move para `<FILES_DIR>/<org>/<sha256>` (padrão `apps/api/data/files`, fora do git; os testes usam `test-files/<uuid>` e apagam no fim). Acima de 50 MB recusa com 422 "Arquivo de até 50 MB". Nova dependência `@fastify/multipart`.
- **Serviços:** `document-service` (listar, criar, nova versão, editar título/pasta/vínculo, arquivar, download; `PUT` numa versão responde 422 FER-05 "Subir uma nova versão"; vínculo validado no mesmo projeto: entrega, gate, decisão, risco, despesa), `gate-service` (`ensureGates` na criação e na promoção, `approveGate` em cada passo do `advancePhase`, evidência por Gerente e PMO), `canvas-service` (13 blocos, mapa para o TAP, "Gerar rascunho do TAP" só preenche campos vazios, promoção SIM-05 usa o Canvas), despesa com `documentId` e `attachToExpense` (pasta "Despesas"; o segundo comprovante vira v2), decisão com `gateId`, correção de registro de `document` (só título e pasta).
- **Rotas** em `routes/documents.ts`: `/documents` (+ `/versions`, `/versions/:v/download`, `/archive`), `/gates` (+ `/:gate/evidence`), `/expenses/:id/attachment`, `/canvas` (+ `/generate-charter`).
- **Web:** sub-aba Documentos na Governança (todos os tipos), painel Gates e aba Canvas no Tradicional/Híbrido, sub-aba Canvas no Simples, coluna Comprovante nas Despesas. Arquivos `components/governance/DocumentsTab.tsx`, `components/trad/GatesPanel.tsx`, `components/trad/CanvasTab.tsx`, `lib/documents.ts`; `apiUpload` em `lib/api.ts`.
- **Testes:** `FER.documents.rules.test.ts` (15) + e2e `slice8b.spec.ts` (documento v1 → v2 com download da v1; Canvas → rascunho do TAP). O e2e achou um bug: a tela manda `null` nos blocos vazios do Canvas e o servidor recusava; o esquema passou a aceitar `null`.
- **Revisão do spec-reviewer (08/12/2026):** FER-05 e as decisões da 8b OK, sem contorno grave. Corrigido: documento arquivado deixava de ser baixável (agora baixa, como evidência e comprovante); temporário do upload ficava em disco se o envio caísse no meio; testes de COR de versão, Leitor editando/arquivando e download com id de outro projeto ficaram mais firmes.

## Fatia 9a — o que foi feito

- **Banco:** `0022` (Drizzle) cria `adherence_score` (único por projeto e dia, 0–100) e `blocked_attempt`, e a coluna `project_health.declared_at`. A `0023` aplica RLS e grants sem DELETE; `adherence_score_immutable` (dia já sucedido por outro não muda nem some, nem para o dono); `blocked_attempt` só recebe INSERT; `project_health_declared_audit` grava em `audit_log` só a mudança da declaração (o recálculo não gera ruído).
- **Regras puras:** `lib/health.ts` (faixas de prazo, custo, sprint, riscos, issues, pior dimensão e a conta do índice). Pesos e constantes em `@sprezza/shared` (`ADHERENCE_DEFAULT_WEIGHTS`, `HEALTH_REASON_MIN`…).
- **Serviços:** `health-service` (`recomputeHealth` por tipo, `getHealth`, `declareHealth`, `clearDeclaredHealth`; o Simples passa a usar o mesmo cálculo), `adherence-service` (contagem na janela de 30 dias no fuso da org, `sweepAdherence`, pesos do PMO, `recordBlockedAttempt`), `alert-service.acknowledgeAlert` e lista de alertas com dono, projeto e reconhecimento. `burndownSeries` extraído do burndown da sprint para a saúde usar a mesma série.
- **Quando recalcula:** hook `onSend` no `app.ts` depois de toda escrita bem-sucedida em `/api/projects/:id/...` ou `/api/time-entries`, e a varredura (todos os projetos + índice do dia). O `setErrorHandler` grava `blocked_attempt` para recusa 422 com código de regra nessas rotas (fora de VALIDATION, AUTH, NOT_FOUND, NUC-01, USR-05).
- **Rotas:** `GET /projects/:id/health`, `POST|DELETE /projects/:id/health/declared` (o DELETE leva `{ reason }`), `GET /projects/:id/adherence`, `POST /alerts/:id/acknowledge`, `GET|POST /policy/adherence-weights`. A lista de projetos traz todas as dimensões e a declarada.
- **Web:** `HealthHeader` no cabeçalho de todo projeto (calculada × declarada, detalhes por dimensão, diálogo de justificativa, Aderência com detalhamento), página **Alertas** (abertos/reconhecidos/resolvidos, reconhecer, atalho "Resolver" por regra via `?aba=`), página **Política** (pesos, só PMO).
- **Testes:** `HEALTH.lib.test.ts` (G4 a partir do G3, bordas de cada faixa, índice), `HEALTH.rules.test.ts` (Tradicional por EVM, Simples, Scrum com burndown e impedimento, riscos, issues, congelada no encerrado, declarada e permissões, alertas, os cinco itens do índice, COR-05, pesos, imutabilidade e janela) + e2e `slice9a.spec.ts` (declarar saúde; reconhecer alerta que continua até resolver). SIM-04: a geral de um Simples sem tarefas passou de n_a para verde, porque riscos e issues agora se aplicam.
- **Revisão do spec-reviewer (09/12/2026):** sem achado alto. Corrigido: recusa em `/api/time-entries` passou a contar como tentativa bloqueada; testes novos de saúde congelada, tentativas de usuários diferentes e "o primeiro reconhecimento vale"; 403 exato para quem não reconhece.

## Fatia 9b — o que foi feito

- **Banco:** sem migração. `portfolio` e `program` já existiam com RLS e auditoria desde a fatia 1; o projeto já tinha `program_id`.
- **Regras puras:** `lib/portfolio.ts` (`percentile`, `velocityForecast`, `capacityWeek`, `deviationWorkdays`). Constantes em `@sprezza/shared` (`VELOCITY_WINDOW` 6, `VELOCITY_MIN_SPRINTS` 3, `CAPACITY_WEEKS` 12, `PROJECT_CANCEL_REASON_MIN` 15) e capacidades `viewDashboard` (PMO, Gestor, Leitor) e `managePortfolio` (PMO).
- **Serviços:** `portfolio-service` (cadastro de portfólio e programa; programa do projeto; `getDashboard` com as quatro perguntas, filtros e ranking), `forecast-service` (`scopeForecast` por escopo ágil, também no pacote do Híbrido), `scrum-closing-service` (encerrar e cancelar). `assertGovernanceOpen` passou a recusar também o projeto cancelado.
- **Rotas:** `GET /api/portfolio/dashboard`, `/api/portfolios`, `/api/programs` (GET, POST, PATCH, DELETE), `PATCH /api/projects/:id/program`, `GET .../scrum/forecast`, `POST /api/projects/:id/scrum/close|cancel`. O resumo do projeto traz `programId`, `programName` e `portfolioName`.
- **Web:** página **Painel** (filtros; Quando termina?, Quanto vai custar?, O que ameaça?, Quem está sobrecarregado?; Aderência por projeto e por gerente), página **Portfólios** (só PMO), programa no cabeçalho do projeto (o PMO liga e desliga), cartão "Previsão de entrega" na aba Product Goal e DoD (também no pacote ágil), "Encerrar projeto" e "Cancelar projeto" no cabeçalho do Scrum. Arquivos `pages/DashboardPage.tsx`, `pages/PortfoliosPage.tsx`, `components/scrum/ProjectCloseDialogs.tsx`, `lib/portfolio.ts`. Capturas nos dois temas em `docs/design/capturas-fatia9b/`.
- **Testes:** `PMO.lib.test.ts` (percentil, P50/P85, janela de 6, mínimo de 3, capacidade com ausência e feriado), `PMO.rules.test.ts` (quem vê; as quatro perguntas; filtros; ranking; portfólio e programa; previsão; encerrar e cancelar) + e2e `slice9b.spec.ts` (painel com as perguntas na ordem e filtro; PO recusado sem lição e cancelamento com justificativa).
- **Revisão do spec-reviewer (09/12/2026):** sem achado alto. Corrigido: membros (incluir, alterar, arquivar) e saúde declarada passaram a ser recusados em projeto encerrado ou cancelado; o custo real de Scrum e Simples no painel só vai para o PMO (decisão de 03/12: custo de horas só o PMO vê); o índice de aderência por projeto aparece no painel; teste do cancelado cobre governança, equipe, saúde declarada, sprint, Product Goal, DoD, impedimentos e saída do painel.
- **Escolhas de implementação (aprovadas pelo Igor em 09/12/2026):**
  - pela §2.6, o Admin **não** vê o painel (o plano dizia "PMO e Admin"); "os seus projetos" do Gestor = projetos em que é membro, o mesmo critério da lista de projetos (USR-05);
  - só projetos ativos entram no painel; no Scrum, o "gerente" (filtro e ranking) é o PO;
  - EAC principal = BAC/CPI (sem CPI, AC + (BAC − EV)); a faixa usa as três fórmulas;
  - o mapa de capacidade lista as pessoas alocadas nos projetos do painel, com o total delas em todos os projetos ativos;
  - o ranking usa o último índice gravado de cada projeto e respeita os filtros;
  - programa com projeto ligado não é arquivado; o PMO pode ligar programa também a projeto encerrado.

## Fatia 10 — o que foi feito

- **Banco:** `0025` (Drizzle) cria `notification`, `notification_pref`, `automation`, `automation_run`, `automation_event` (fila interna do motor) e `org_smtp`. A `0026` refaz `audit_row()` para gravar `actor_automation_id` (de `app.automation_id`) e nunca a senha do SMTP; RLS: cada usuário só lê os seus avisos (a varredura, sem usuário, vê todos); `notification_pref` lida por quem avisa e gravada só pelo dono, com trigger que recusa silenciar aprovação (AUT-05); `automation_run` só INSERT. A `0027` cria `notification_put` (SECURITY DEFINER, restrita à org do contexto: `INSERT ... ON CONFLICT` exigia que a linha passasse na política de leitura). A `0028` audita cada execução de automação.
- **Contexto:** `withTx` ganhou `automation` (id, chain_id e a cadeia), lido pela auditoria e pelos eventos; `AuthCtx` leva a automação quando a ação é dela.
- **Serviços:** `notification-service` (`notify` com visibilidade USR-05, exclusão de quem agiu, preferências e dedupe; lista, contador, lidas; preferências), `mail-service` (SMTP do Admin com senha cifrada, fila a cada minuto com até 5 tentativas e espera crescente, e-mail de teste; status report com os indicadores no corpo), `automation-service` (cadastro com AUT-02, lembretes de camada 2, motor: eventos depois do commit, cada automação na sua transação com o `AuthCtx` de quem configurou, permissão conferida de novo na execução, cadeia ≤ 3 com `loop_stopped` + alerta AUT-04 aos PMOs), `automation-events`, `task-signals`, `approval-signals` (CR e gates G1/G2/G4), `notification-sweep` (prazo em X dias, vencida, sprint, Review, issue crítica vencida, aprovações, status report), `status-report-service`. `raiseAlert` passou a avisar o dono (SIM-03 como "tarefa vencida", também ao gestor). Avisos e gatilhos ligados em tarefa (Simples, cronograma, avanço), item de backlog, issue, impedimento, ação da Retro e risco.
- **Rotas:** `/api/notifications` (lista, `unread-count`, `:id/read`, `read-all`), `/api/me/notification-prefs`, `/api/projects/:id/automations` (GET, POST, PATCH, DELETE), `/api/projects/:id/reminders`, `/api/admin/smtp` (GET, PUT, `test`). A auditoria devolve `automationId` e `automationName`.
- **Web:** sino no cabeçalho (contador, últimas 8, marcar todas, ver todas), página **Notificações** (status report expansível só com indicadores), **Preferências de notificação** (aprovações aparecem como "Sempre ligado", sem opção), aba **Automações** em todos os tipos (lembretes, lista, nova automação de catálogo fixo, histórico), página **E-mail (SMTP)** só para o Admin; a auditoria mostra "automação X, configurada por Fulano". Arquivos `components/NotificationBell.tsx`, `components/AutomationsTab.tsx`, `pages/NotificationsPage.tsx`, `pages/NotificationPrefsPage.tsx`, `pages/SmtpPage.tsx`, `lib/notifications.ts`, `lib/automations.ts`. Capturas nos dois temas em `docs/design/capturas-fatia10/`.
- **Testes:** `AUT.lib.test.ts` (catálogo AUT-02, cadeia AUT-04, travas AUT-05, relógio do status report, cifra) e `AUT.rules.test.ts` (AUT-01 por TRD-05, desativado, perfil perdido e ação fora do catálogo; AUT-02; AUT-03 na tarefa e na execução; AUT-04 ciclo e 4º nível; AUT-05 na API e no banco; cada aviso da §9.2; e-mail com SMTP falso e nova tentativa) + e2e `slice10.spec.ts` (sino, preferências, aba Automações). `.env.example` ganhou `SPREZZA_SECRET_KEY`.
- **Revisão do spec-reviewer (10/12/2026):** sem achado alto. Corrigido: a auditoria na tela identifica a automação; a execução confere de novo se quem configurou ainda gerencia o projeto e vai para `audit_log` (cobre "notificar"); o status report não leva a justificativa da saúde declarada (texto livre); a fila de e-mail ignora usuário inativo; o SMTP sem `secure` não desliga mais o STARTTLS.

## Fatia 11 — o que foi feito

- **Banco:** `0029` (Drizzle) cria `ops_board`, `ops_board_member` (tabela nova, decisão do Igor), `ops_column`, `ops_card`, `ops_card_move`; enums `ops_board_role` e `ops_card_priority`; `gut_entity` ganha `ops_card`; `gut_score.project_id` passa a aceitar nulo, com `ops_board_id` e check "exatamente um"; FK de `time_entry.ops_card_id`. A `0030` aplica `apply_business_table` (RLS, auditoria, sem DELETE) às quatro tabelas de negócio; `ops_card_move` só INSERT e imutável; trigger `ops_card_track_move` grava todo movimento (criação e troca de coluna, com quem moveu); trigger `ops_card_converted_locked` deixa o cartão convertido somente leitura. A `0031` garante no banco que o cartão fica em coluna ativa do próprio quadro.
- **Regras puras:** `lib/ops-metrics.ts` (`cardTimes`, `boardMetrics`, `localDate`, `weekStart`; reaproveita `percentile` da 9b). Constantes em `@sprezza/shared` (`OPS_DEFAULT_COLUMNS`, `OPS_THROUGHPUT_WEEKS` 12, `OPS_BOARD_ROLES`) e capacidade `createOpsBoard` (PMO, Gestor).
- **Serviços:** `ops-board-service` (`boardAccess` com papel efetivo, quadros, membros, colunas com OPS-04, reordenar, política de WIP) e `ops-card-service` (criar e mover com WIP sob lock advisory por coluna, editar, arquivar, GUT, converter, métricas). A conversão chama `createProject` num savepoint da mesma transação (sem `createProjectTx`: a função já roda em `withTx`, e passar a transação dá o mesmo efeito sem mudar o código existente).
- **Rotas:** `/api/ops-boards` (GET, POST, GET/PATCH/DELETE `:id`, `members`, `columns`, `columns/order`, `cards`, `metrics`), `/api/ops-columns/:id` (PATCH, DELETE), `/api/ops-cards/:id` (PATCH, DELETE, `move`, `gut`, `convert`), `GET|POST /api/policy/wip`.
- **Web:** item **Quadros** no menu; `pages/OpsBoardsPage.tsx` (lista e novo quadro) e `pages/OpsBoardPage.tsx` (Kanban com arrastar e "Mover para" por teclado, contagem/limite por coluna e "acima do limite", cartão com prioridade, GUT, prazo, etiquetas e responsável, diálogo de GUT, arquivar, "Virar projeto"; aba Métricas com lead e cycle (média, P50, P85), vazão de 12 semanas e idade dos cartões em andamento; aba Configuração com colunas, WIP, membros e arquivar). WIP obrigatório na página **Política**. `lib/ops.ts`. Capturas nos dois temas em `docs/design/capturas-fatia11/`.
- **Testes:** `OPS.lib.test.ts` (lead, cycle, idade, reabertura, volta à primeira coluna, fuso e semana, vazão com semana vazia, janela, convertido fora) e `OPS.rules.test.ts` (OPS-01 a 07, Admin com papel, cartão em coluna de outro quadro, NUC-03, NUC-04, NUC-08, conversão atômica e só leitura) + e2e `slice11.spec.ts` (criar quadro e levar cartão até Concluído com métricas; WIP recusa com o painel; converter em Simples).
- **Revisão do spec-reviewer (10/12/2026):** corrigido: coluna com cartão convertido não é arquivada (o vínculo sumia do quadro); integridade cartão↔coluna↔quadro também no banco (`0031`); conversão concorrente espera a primeira (`for update`) e recusa com OPS-05; reenviar `wipEnforced: false` num quadro já desligado é aceito com a política ligada. Mantido de propósito: Admin que recebe papel no quadro atua conforme o papel (como em projeto, §2.6); o PMO converte cartão sem ser membro (ele vê e configura todos os quadros).

## Fatia 12 — o que foi feito

- **Regras:** família nova `INS` (aprovada pelo Igor): INS-01 limite de usuários ativos, INS-02 somente leitura sem licença válida, INS-03 assinatura e org, INS-04 só o Admin, INS-05 backup antes de restaurar/atualizar e recusa de backup mais novo, INS-06 automático diário e retenção. Capacidade nova `manageBackup` (Admin).
- **Banco:** `0032` cria `license` (org_id PK, org_name, max_active_users, valid_until, issued_at, payload, signature + colunas de auditoria); `0033` aplica RLS, auditoria e sem DELETE.
- **Licença:** `lib/license.ts` (Ed25519 do Node, sem dependência nova; arquivo `.lic` = JSON com payload em base64 e assinatura), `lib/license-keys.ts` (chave pública de produção; a de desenvolvimento em `apps/api/dev-license/` só vale fora de produção, e o bundle compila `production = true`), `services/license-service.ts` (estado numa consulta só, assinatura reconferida a cada uso com cache, `assertWritable` no hook do `app.ts`, `assertSeatAvailable` com lock por org em `createUser`/`reactivate`, conferência na inicialização com log). Rotas `GET|POST /api/license`, `GET /api/license/banner`. Ferramentas do fornecedor `scripts/license/keygen.ts` e `sign.ts`; **chave privada de produção em `A:\Ferramentas\sprezza-license\` (fora do git; guardar cópia de segurança)**.
- **Backup:** `lib/backup.ts` (nome do arquivo, retenção, hora do automático) e `services/backup-service.ts` (`pg_dump -Fc` com a conexão de dono e senha por variável de ambiente, `.json` ao lado com versão/migração/autor, retenção no arquivo de configuração da instalação com gravação atômica, automático a cada 15 min depois das 02:00 locais). **Restauração** em banco temporário e troca por nome (o `pg_restore --clean` não derruba a `audit_log` particionada): em falha o banco em uso fica intacto; antes, backup `pre-restore`; durante, 503 de manutenção; depois, migrações, todas as sessões revogadas e auditoria `installation` em cada org. `updateInstallation`: backup `pre-update` e só então migrações. Rotas `GET|POST /api/backups`, `PATCH /api/backups/settings`, `POST /api/backups/:name/restore` (confirmação com o nome do arquivo).
- **Operação e build:** `ops-cli` (`init`, `backup`, `update`, `check`), `lib/install-config.ts` (configuração da instalação em `SPREZZA_CONFIG`), `server.ts` com HTTPS (PFX) e cookie `Secure`; a API serve o web compilado (`@fastify/static`, fallback do SPA). `apps/api/build.mjs` (esbuild; `argon2` e `pg` fora do bundle). `pnpm build` e `pnpm build:installer`.
- **Instalador (`installer/`):** Inno Setup 7 em pt-BR (`sprezza.iss`): pasta de dados, portas HTTPS (8443) e PostgreSQL (5442, só localhost), arquivo de licença e Admin inicial (senha provisória ≥ 10, troca obrigatória). `scripts/install.ps1`: initdb (scram, ICU pt-BR), serviço `SprezzaPostgreSQL` (`pg_ctl register`, NetworkService), senhas aleatórias, certificado autoassinado (PFX + `.cer` para confiar), `ops-cli init` (org com o id e o nome da licença), serviço `SprezzaAPI` (WinSW), firewall, ACL de `config`, `backups` e `files` só para SYSTEM e Administradores. Atualização pela mesma `.exe` (para os serviços, backup `pre-update`, migrações). Desinstalar remove serviços e firewall e mantém os dados. Dependências oficiais em `A:\Ferramentas\sprezza-installer-deps` (Node 22.24, PostgreSQL 16.16, WinSW 2.12) e Inno Setup 7.1.1 em `A:\Ferramentas\InnoSetup7`. Saída: `installer/out/Sprezza-Setup-0.1.0.exe`.
- **Web (ui-builder):** páginas **Licença** (`/licenca`) e **Backups** (`/backups`), faixa global da licença (somente leitura para todos; vencimento para Admin e PMO), aviso de manutenção no 503 INS-05, aviso "Backup restaurado" no login. Capturas em `docs/design/capturas-fatia12/`.
- **Testes:** `INS.lib.test.ts` e `INS.rules.test.ts` (incluindo backup → restauração real num banco próprio do container, com o `pg_dump` 16 em `PG_BIN_DIR`); seed, helpers e e2e instalam licença de desenvolvimento. e2e `slice12.spec.ts`.
- **Ensaio nesta máquina (sem serviços, sem elevação):** `install.ps1 -NoServices` com o pacote montado: banco, org da licença e Admin criados; API em produção com HTTPS respondeu, cookie `Secure`, troca de senha obrigatória, backup automático e manual, restauração real (dado posterior some, sessões caem) e `-Update` com backup `pre-update`; `ops-cli check` ok. A pasta `A:\SprezzaEnsaio` ficou (a remoção foi bloqueada pelo ambiente): pode ser apagada.
- **Anexos no backup (decisão do Igor, 10/12/2026):** o backup leva também a pasta de anexos (FER-05), de forma incremental: acervo único `backups/files/<org>/<sha256>` (os anexos são imutáveis e endereçados por conteúdo) e a lista de cada backup em `<nome>.files.json`. A restauração repõe os anexos que faltam antes de trocar o banco; a retenção apaga do acervo o que nenhum backup restante usa. Coluna "Anexos" na tela. Testes INS-05 e INS-06 com anexos.
- **Revisão do spec-reviewer (10/12/2026):** sem regra faltando. Corrigido: gravação atômica do arquivo de configuração; backup sem versão tem mensagem própria; ACL também em `backups` e `files`; função SQL não usada removida; conferido no bundle que a chave de desenvolvimento não vale.

## Demonstração (11/12/2026, pedido do Igor)

- `apps/api/src/demo/demo-scenario.ts`: distribuidora fictícia com 11 pessoas (6 com acesso, senha `Demo-Sprezza-2026`) e um projeto de cada tipo, criados pela API com o papel certo (regras, auditoria e indicadores valem): **DEMO-ERP** Tradicional em Execução (TAP, EAP com 2 entregas e 6 tarefas, RACI, riscos, baseline, avanço, horas e despesas de consultoria, issue e decisão; saúde âmbar), **DEMO-APP** Scrum (DoD, objetivo do produto, 10 itens, 2 sprints encerradas com Review e Retro, 3ª em andamento), **DEMO-B2B** Híbrido (pacote preditivo e pacote ágil com sprint), **DEMO-EVT** Simples (8 tarefas com grupos e dependências, uma vencida) e o quadro **Service Desk de TI** (11 cartões com histórico de 6 semanas). Datas relativas a hoje (dias úteis).
- Gravado direto (como o seed): pessoas, usuários, valor/hora e o recuo das datas dos movimentos do quadro (para lead/cycle time realistas).
- `ops-cli demo [--org-id]` na instalação; `pnpm --filter @sprezza/api db:demo [--new-org "Nome"]` no desenvolvimento; teste `DEMO.test.ts`.
- Os usuários da demonstração ocupam 6 vagas da licença; carregar de novo é recusado.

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

| 04/12/2026 | TAP: só o usuário da Pessoa patrocinadora aprova; Gerente e PMO editam o rascunho; aprovado, o TAP fica somente leitura |
| 04/12/2026 | G1: ação explícita "Avançar para Planejamento" (Gerente do projeto e PMO), recusada com TRD-01 listando o que falta |
| 04/12/2026 | Na Iniciação só o TAP é editável; EAP, tarefas e dependências recusam com TRD-01 até o G1 |
| 04/12/2026 | Datas do Tradicional só pelo CPM: usuário digita duração (dias úteis) e dependências; início/término planejados = cedo do CPM, ancorados no início do projeto |
| 04/12/2026 | SIM-05: cada grupo vira Fase + Entrega + Pacote de mesmo nome (sem grupo → "Geral"); mesmos IDs; dependências mantidas; projeto entra na Iniciação com TAP pré-preenchido |
| 04/12/2026 | Tradicional: EAP, dicionário, tarefas e dependências editados por PMO e Gerente do projeto; demais consultam |
| 04/12/2026 | Horas e custo planejados digitados na tarefa; o pacote mostra a soma calculada no servidor |
| 04/12/2026 | Marco exibido no dia do término da antecessora (Go-live do G2 = 04/05/2027); sem antecessora, no início do projeto |
| 04/12/2026 | Trocar patrocinador ou gerente do Tradicional: só o PMO, por ação própria auditada e com motivo; correção de registro e tela de Membros não mexem nesses papéis |
| 04/12/2026 | Trocar o patrocinador depois do TAP aprovado não exige nova aprovação |
| 04/12/2026 | Patrocinador e gerente precisam ser pessoas diferentes (criar, promover e trocar) |
| 04/12/2026 | Promoção: tarefas concluídas e canceladas ficam fora do CPM e guardam as datas do Simples; só as abertas são reagendadas |

| 05/12/2026 | Fatia 5 dividida: 5a = G2, baseline, CR, avanço, EVM, snapshots, despesas, riscos e RACI mínimos (TRD-02, 03, 04, 05, 06, 09, 11, 12, 16, 17, 18, COR-04); 5b = aceite, G3, issues, lições, termo, G4 (TRD-10, 13, 14, 15) |
| 05/12/2026 | Riscos revisados (TRD-03): ação explícita "Revisar riscos" do Gerente, auditada; mudança em risco depois dela exige nova revisão; risco aberto com score ≥ política precisa de dono e plano (TRD-12) |
| 05/12/2026 | CR (TRD-06): abaixo do limite o Gerente aprova; acima só o patrocinador; vale o valor absoluto do impacto em custo; sem limite na política, toda CR vai ao patrocinador |
| 05/12/2026 | Aceite de entrega (5b): quem tem o "A" no RACI, com todas as tarefas concluídas ou canceladas |
| 05/12/2026 | CR = lista de operações; impacto em prazo pelo CPM simulado e em custo calculado; aprovada, aplica e gera baseline vN+1 |
| 05/12/2026 | Avanço lançado por Gerente, PMO e responsável da tarefa; status derivado (início real → em andamento; término real + 100% → concluída) |
| 05/12/2026 | Retrabalho (TRD-11) entra por CR, com `rework_of_task_id` |
| 05/12/2026 | EVM (índices e valores agregados) visível a quem vê o projeto; valor/hora e custo por apontamento continuam só PMO |
| 05/12/2026 | Snapshot de EVM: semana segunda–domingo, gravado na primeira varredura após o domingo; semana perdida gravada depois com `late = true`; imutável |
| 05/12/2026 | PV linear por dia útil da tarefa, somado por semana; marco PV 0; BAC = soma do custo planejado das tarefas da baseline |
| 05/12/2026 | TRD-17: atualização = lançar % ou data real, ou apontar horas; limite em dias úteis; alerta ao responsável (ou Gerente), resolvido na próxima atualização |
| 05/12/2026 | Despesas: Gerente e PMO lançam, só na Execução; anexo na fatia 8 |
| 07/12/2026 | TRD-10: pacote concluído é derivado (todas as tarefas concluídas ou canceladas + aceite da entrega); não há ação "concluir pacote"; o aceite é recusado com TRD-10 listando as tarefas abertas |
| 07/12/2026 | TRD-14: entrega cancelada pela operação `cancel_deliverable` da CR, que cancela as tarefas abertas e grava a CR na entrega; a entrega sai da baseline nova |
| 07/12/2026 | TRD-15: status novo "transferido" em risco e issue, com destino obrigatório |
| 07/12/2026 | Termo de encerramento: Gerente e PMO redigem (resumo e resultados × objetivos obrigatórios); só o patrocinador aprova; aprovado fica somente leitura; Gerente/PMO encerram o projeto (G4) |
| 07/12/2026 | Issues e lições: membros (não Leitor) e PMO registram e editam, em qualquer fase |
| 07/12/2026 | Encerramento: avanço, horas, despesas e CR recusados; governança (riscos, issues, lições, termo, RACI) segue; depois do G4 fase e situação ficam "encerrado" |
| 07/12/2026 | Aceite de entrega é final: CR não mexe em entrega aceita nem a cancela |
| 07/12/2026 | G3: change request submetida e não decidida bloqueia o Encerramento (TRD-14 lista "Change request CR-00n …: aprovar ou rejeitar") |
| 07/12/2026 | G2: o plano tem ao menos uma entrega na EAP (TRD-02 "Ao menos uma entrega na EAP") |
| 07/12/2026 | Projeto encerrado (G4) é somente leitura: riscos, revisão de riscos, issues, lições e RACI recusam escrita (422); ajustes só por correção de registro do PMO |
| 07/12/2026 | "A" do RACI ou patrocinador com perfil global Leitor aprova (aceite, termo, TAP, baseline): aprovar é ação do papel no projeto; exceção registrada à §2.6 |
| 07/12/2026 | TRD-06: o limite vale por CR, sobre o impacto dela recalculado na aprovação; CRs pequenas não são somadas (dividir um impacto grande em várias CRs fica como está) |
| 07/12/2026 | Scrum: o SM registra a Retro e depois encerra a sprint (ação explícita, recusada com SCR-14); os itens não Feitos voltam ao backlog no encerramento |
| 07/12/2026 | DoD: PO, SM e PMO publicam versões; vale a vigente para itens ainda não Feitos |
| 07/12/2026 | Backlog: PO, SM e Developers criam itens; só o PO marca Refinado ou Descartado (ordem e Product Goal só o PO, SCR-09) |
| 07/12/2026 | SCR-20: limite proporcional = teto × dias corridos da sprint / 30 (Planning 8 h, Review 4 h, Retro 3 h); Daily sempre 15 min |
| 07/12/2026 | Sprint cancelada é final: o PO cancela com motivo, os itens não Feitos voltam, os Feitos continuam Feitos e a próxima Planning é liberada; não há Review de sprint cancelada |
| 07/12/2026 | Iniciar sprint: PO, SM ou Developer. Abrir Review, abrir Retro e encerrar: só o SM. O PMO não faz transição de método |
| 07/12/2026 | Trocar PO ou SM: só o PMO, auditado (`method_action`), motivo ≥ 15; PO ≠ SM; PO e SM não acumulam o papel de Developer |
| 07/12/2026 | Práticas da §3.6 na fatia 6: estimativa (story points com sequência configurável, ou horas), tipo do item com pai e burndown da sprint. DoR, WIP, velocity, burnup e P50/P85 ficam para depois |
| 07/12/2026 | Datas da sprint: duração padrão do projeto (1–30 dias corridos); a Planning sugere início e término, editáveis até iniciar (≤ 1 mês); ativa, o término trava |
| 07/12/2026 | Horas no Scrum só em item da sprint em andamento (A fazer, Em andamento ou Feito); NUC-07 igual |
| 07/12/2026 | Product Goal não é exigido para a Planning |
| 07/12/2026 | Encerrar ou cancelar o projeto Scrum inteiro fica para a fatia 9 |
| 07/12/2026 | Gestor que cria um Scrum não ganha papel: só vê o projeto se for PO, SM ou Developer; no Scrum só o PMO aloca (confirma o implementado) |
| 07/12/2026 | Datas da sprint no passado continuam aceitas na Planning (confirma o implementado) |
| 07/12/2026 | O PO cancela a sprint em planejamento ou em andamento, com motivo (confirma o implementado) |
| 07/12/2026 | Impedimento: qualquer pessoa do Scrum Team registra e atualiza; só o SM muda para resolvido ou fechado (teste SCR-18) |
| 07/12/2026 | Review e Retro aceitam data a partir do início da sprint, até hoje (confirma o implementado) |
| 07/12/2026 | Defeito (SCR-19) pode se vincular a qualquer item do backlog, não só a item Feito (teste SCR-19) |
| 08/12/2026 | HIB-06: marcar o pacote como ágil cria nele uma única tarefa-bloco (duração em dias úteis, horas e custo digitados pelo Gerente), que entra em dependências, CPM, baseline e PV como qualquer tarefa; o % dela vem da HIB-03; itens do backlog nunca têm datas |
| 08/12/2026 | Pacote ágil tem PO, SM e lista própria de Developers (pessoas já membros do projeto) |
| 08/12/2026 | HIB-05 vale no aceite da entrega: recusado enquanto houver item do backlog de pacote ágil dela fora de Feito/Descartado (lista os itens) |
| 08/12/2026 | Híbrido: backlog, PO/SM, DoD e Product Goal a partir do Planejamento; iniciar sprint só na Execução (depois do G2) |
| 08/12/2026 | HIB-01 depois do G2: operação de CR `set_execution_mode`. Preditivo→ágil só se nenhuma tarefa do pacote teve avanço ou horas (tarefas canceladas, nasce a tarefa-bloco com duração/horas/custo da CR); ágil→preditivo só se o pacote nunca iniciou sprint; gera baseline vN+1 |
| 08/12/2026 | HIB-04: término da sprint × término planejado da tarefa-bloco na baseline vigente; alerta ao iniciar a sprint, reavaliado a cada CR aprovada; atalho abre CR nova apontando o pacote |
| 08/12/2026 | PMO e Gerente marcam o pacote como ágil e definem PO, SM e Developers até a primeira sprint; depois, trocar PO/SM só o PMO (motivo ≥ 15, auditado); Developers seguem com PMO e Gerente |
| 08/12/2026 | Entrega aceita ou cancelada deixa o pacote ágil dela somente leitura: backlog, sprints e DoD recusam escrita (teste "HIB-05 aceite é final") |
| 08/12/2026 | Quem está no time de um pacote ágil não é arquivado do projeto pela tela de Membros enquanto não sair do time do pacote (teste "Membros: quem está no time do pacote") |
| 08/12/2026 | Horas no pacote ágil só em item da sprint em andamento do pacote; a tarefa-bloco não recebe apontamento nem avanço digitado; o custo entra no AC do projeto |
| 08/12/2026 | Fatia 8 dividida: 8a = registros de governança em todos os tipos, decisões, partes interessadas, Ishikawa, GUT, FER-01/02/03/04/06/07; 8b = documentos com versões (FER-05), tabela `gate` com evidência, anexo de despesa, Project Model Canvas |
| 08/12/2026 | Riscos, issues, decisões, lições e partes interessadas em todos os tipos; editam PMO, Gerente/Responsável e membros (Leitor nunca); no Scrum, membros = PO, SM e Developers; projeto encerrado é somente leitura |
| 08/12/2026 | TRD-12 e TRD-13 valem em todos os tipos de projeto |
| 08/12/2026 | FER-01: marcar o risco como ocorrido pede os dados da issue (pré-preenchidos: título do risco, dono, prazo, prioridade alta ou crítica se o risco era crítico); TRD-13 vale |
| 08/12/2026 | FER-02: conta issues e impedimentos não arquivados do projeto com a mesma categoria (sem diferença de maiúsculas/espaços), em qualquer status; a sugestão aparece na issue crítica ou da 3ª em diante, até existir Ishikawa dela; não grava alerta |
| 08/12/2026 | FER-03: a ação é texto (coluna `action_description`) + responsável + prazo, com tarefa do projeto opcional |
| 08/12/2026 | FER-04: decisões manuais pelos mesmos papéis dos registros; decisão gerada por CR não é editada nem arquivada (só correção do PMO) |
| 08/12/2026 | FER-07: lições são base da empresa (a sugestão mostra lição de projeto que o usuário não vê); aparecem depois de criar o projeto e num painel da aba Lições; ordem = critérios em comum (tipo, departamento, etiquetas), depois a mais recente |
| 08/12/2026 | Telas: aba "Governança" em todos os tipos, com sub-abas Riscos, Issues, Decisões, Partes interessadas e Lições |
| 08/12/2026 | Project Model Canvas com os 13 blocos clássicos. Mapa para o TAP: Justificativas → justificativa; Objetivo SMART → objetivo; Benefícios → critérios de sucesso; Produto + Requisitos + Grupos de entregas → escopo macro; Stakeholders → partes interessadas principais; Premissas → premissas; Restrições → restrições; Linha do tempo → marcos; Custos → orçamento (só o valor). Equipe, Riscos e o texto de Custos ficam só no Canvas |
| 08/12/2026 | "Gerar rascunho do TAP": só no Tradicional/Híbrido, na Iniciação, com o TAP em rascunho (recusa TRD-01); preenche só campos vazios. No Simples o Canvas é registro e alimenta o TAP na promoção (SIM-05) |
| 08/12/2026 | Evidência de gate é opcional e nunca bloqueia; pode ser acrescentada também depois do gate aprovado, nunca removida |
| 08/12/2026 | Documentos: sobem e versionam os mesmos papéis da governança (Leitor nunca; projeto encerrado só leitura); quem vê o projeto baixa qualquer versão; qualquer tipo de arquivo até 50 MB; o documento é arquivado, versões nunca apagadas |
| 08/12/2026 | Evidência de gate pode ser acrescentada também com o projeto encerrado (evidência do G4); o resto do projeto encerrado continua somente leitura |
| 09/12/2026 | Fatia 9 dividida: 9a = saúde calculada e declarada, alertas (reconhecer, dono, atalho), Índice de Aderência e COR-05; 9b = painel do PMO (4 perguntas, filtros, ranking por gerente), mapa de capacidade com ausência, previsão Scrum P50/P85, encerrar/cancelar projeto Scrum |
| 09/12/2026 | Saúde "Sprint": burndown × linha ideal no dia. Verde: restante ≤ ideal; âmbar: acima do ideal até 20% do total da sprint; vermelho: acima disso ou impedimento crítico aberto há mais de 2 dias; sem sprint em andamento = n_a; no Híbrido, a pior entre os pacotes ágeis |
| 09/12/2026 | Índice de Aderência: 100 menos o peso de cada ocorrência nos últimos 30 dias, mínimo 0, uma linha por dia. Pesos padrão: correção −5, alerta sem reconhecer > 5 dias −3, tarefa parada (TRD-17) −2, timebox estourado (SCR-20) −3, tentativa bloqueada da 3ª em diante na mesma regra/usuário/projeto −2 cada; o PMO ajusta |
| 09/12/2026 | Saúde declarada: Gerente (Tradicional/Híbrido), Responsável (Simples), PO (Scrum) e PMO; justificativa ≥ 15; auditada; a calculada continua ao lado |
| 09/12/2026 | Retirar a saúde declarada também exige justificativa ≥ 15, pelos mesmos papéis; o motivo vai para `audit_log.reason` (migração `0024`, teste "§8 retirar a declaração") |
| 09/12/2026 | Aprovadas com o plano da 9a: prazo pelo SPI e atraso previsto (dias úteis entre término previsto e da baseline ÷ duração da baseline); 2 ou mais riscos críticos com plano em dia = âmbar; issue crítica = prioridade crítica não resolvida (impedimentos incluídos); saúde congelada em projeto encerrado/cancelado; declaração fica até ser trocada ou retirada; reconhecem o alerta o dono, o Gerente/Responsável e o PMO; tentativa bloqueada = recusa 422 com código de regra em rota de projeto; ranking por gerente na 9b |
| 09/12/2026 | Encerrar/cancelar projeto Scrum: PO ou PMO; só sem sprint aberta (planejamento a Retro); encerrar exige ao menos 1 lição aprendida; cancelar exige motivo ≥ 15; Product Goal ativo vira abandonado no cancelamento e alcançado ou abandonado (escolha do PO) no encerramento; projeto fica somente leitura, saúde congela, alertas do projeto resolvidos |
| 09/12/2026 | Previsão Scrum P50/P85: últimas até 6 sprints encerradas (mínimo 3); restante = estimativas dos itens do Product Backlog fora de Feito e Descartado; P50 = restante ÷ mediana da velocity, P85 = restante ÷ velocity no percentil 15; sprints → data pela duração da última sprint; itens sem estimativa contados como aviso; só com a prática de estimativa ligada |
| 09/12/2026 | Portfólio e programa: cadastro simples pelo PMO (nome; programa ligado a portfólio; arquivar) e campo Programa no projeto, usados nos filtros do painel |
| 09/12/2026 | Aprovadas as escolhas da 9b: Admin não vê o painel (§2.6); "seus projetos" do Gestor = onde é membro; só projetos ativos no painel; no Scrum o gerente é o PO; EAC principal BAC/CPI (sem CPI, AC + (BAC − EV)); capacidade lista quem está alocado nos projetos do painel, com o total em todos os ativos; ranking pelo último índice e com filtros; programa com projeto ligado não é arquivado |
| 09/12/2026 | Painel do PMO, Scrum e Simples sem baseline/EVM: prazo do Scrum = P85 × término do projeto; Simples = maior término das tarefas abertas × término do projeto; custo = real (horas + despesas) × orçamento, marcado "sem EAC" e fora do total EAC do portfólio |
| 10/12/2026 | Fatia 10, camada 3 (§9.1 é v2, mas AUT-01/02/04 dependem dela): motor no servidor **sem editor** — gatilho e ações de lista fixa, permissões de quem configurou, auditoria com a origem, cadeia ≤ 3 com alerta ao PMO, recusa de ação que muda estado do método. Editor completo "Quando X, faça Y" fica na v2 |
| 10/12/2026 | E-mail: o Admin cadastra o SMTP numa tela; envio por fila com nova tentativa; sem SMTP, só o aviso dentro do sistema |
| 10/12/2026 | AUT-05: só os avisos de aprovação (CR aguardando minha aprovação; gate aguardando o patrocinador) ficam travados; risco crítico e issue crítica vencida podem ser silenciados |
| 10/12/2026 | Status report semanal: segunda-feira a partir das 8h no fuso da organização, projetos ativos com Patrocinador, no sistema e por e-mail, só com indicadores |
| 10/12/2026 | Fatia 11 (Quadro Operacional): permissão por membros do quadro (tabela nova `ops_board_member`; PMO e Gestor criam; quem cria vira Responsável, o PMO indica; Responsável e PMO configuram; Membros trabalham nos cartões; PMO vê todos; Leitor membro só consulta); família de códigos nova `OPS`; política com `wip_enforced` liga o WIP de todos os quadros e o quadro não desliga; lead = criação → conclusão, cycle = primeira saída da primeira coluna → conclusão, idade = hoje − início do cycle, vazão por semana seg–dom no fuso da org, reaberto conta pela última conclusão; sem horas no cartão na v1; conversão em Simples ou Tradicional deixa o cartão somente leitura e fora das métricas |
| 10/12/2026 | Aprovadas as escolhas do plano da fatia 11: prioridade Baixa/Média/Alta/Crítica + GUT opcional (ordem: GUT, prioridade, prazo, criação; sem ordem manual); GUT do cartão em `gut_score` com `ops_board_id`; quadro novo com A fazer, Em andamento, Concluído; baixar o WIP abaixo da contagem é aceito; conversão com o formulário preenchido a partir do cartão; solicitante em texto livre; responsável do cartão é membro ativo do quadro |
| 10/12/2026 | Fatia 12 (§11.2), recomendações aprovadas: licença acima do limite recusa criar/reativar usuário; vencida ou ausente = somente leitura para todos, o Admin ainda instala a nova; aviso 30 dias antes. Licença Ed25519 emitida pelo fornecedor com script (chave privada fora do repositório). Restauração do banco inteiro só pelo Admin, pela tela, confirmando o nome; backup antes, manutenção, sessões derrubadas, migrações depois. Instalador Inno Setup + WinSW + PostgreSQL 16 e Node portáteis. Família de códigos nova `INS` |
| 10/12/2026 | Escolhas de implementação da fatia 12: licença vale até `valid_until` inclusive no fuso da org; limite abaixo dos ativos é aceito com aviso (ninguém é desativado); aviso de vencimento para Admin e PMO; varredura, e-mail e backup automático continuam sem licença; a licença traz `orgId`/`orgName` e o instalador cria a org com eles (renovação pelo "código da instalação"); automático depois das 02:00 locais, um por dia; retenção 1–365 vale para todos os tipos, mantendo o mais recente; Inno Setup 7 (o 6 do plano foi substituído pela versão atual) |
| 10/12/2026 | Fatia 12: o backup inclui a pasta de anexos (pergunta do spec-reviewer; o Igor escolheu incluir) |
| 10/12/2026 | Aprovadas as escolhas do plano da fatia 10: "atribuído a mim" = tarefa, ação da Retro, issue e impedimento com dono (item de backlog não ganha responsável); "Sprint Goal em risco" = saúde da sprint não verde a até 2 dias do término (avisa PO, SM e Developers); "Review aguardando" = no dia do término sem Review registrada (SM e PO); gate aguardando = TAP pronto (G1), baseline pronta (G2), termo pronto (G4); prazo em X dias com X = 2 padrão, por projeto (Gerente/Responsável/PO), e cada usuário liga/desliga tipo × canal; tipo extra "alerta aberto para mim" (cobre SIM-03 e HIB-04); só recebe quem vê o projeto; CR ao patrocinador e ao Gerente quando abaixo do limite; AUT-01 testada pela regra do método (TRD-05), por quem foi desativado e por ação fora do catálogo; senha do SMTP cifrada com `SPREZZA_SECRET_KEY` e tabela `org_smtp` |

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
- Sem proxy reverso: o IP gravado vem da conexão (`trustProxy: false`). Fatia 12: o HTTPS é direto na API, sem proxy; mantido.

## Perguntas abertas para o Igor

Nenhuma. As 6 perguntas da fatia 6 foram respondidas em 07/12/2026 (tabela de decisões acima).

As 4 perguntas da fatia 5b foram respondidas em 07/12/2026 (tabela de decisões acima).

As perguntas das fatias 1 e 2 foram respondidas em 03/12/2026 (tabela de decisões acima).

### Revisão do spec-reviewer (03/12/2026)

NUC-01..05, 08 · COR-01..03 · USR-01..05, 07: **OK**, cada uma com teste de nome iniciado pelo código. NUC-06/07, COR-04/05 e USR-06: transferidas (tabela abaixo). Achados baixos anotados para revisão futura: mensagem bruta do Postgres em `missing[]` nos 422 genéricos; 401 × 423 permite saber se um username existe; valores corrigidos sem validação de tipo além do banco; testes de USR-05 sem o caso do Gestor e de NUC-02 sem varrer `/api/audit`.

## Regras transferidas

Cada uma está no código como `test.todo` com o código no nome, no arquivo da sua família (`apps/api/test/NUC|COR|USR.rules.test.ts`).

| Regra | Fatia de destino | Motivo |
| --- | --- | --- |
| NUC-06 | 2 | Depende de alocação por período (`project_member.allocation_pct`) e do alerta de sobrecarga |
| NUC-07 | 2 | Depende do apontamento de horas (`time_entry`) e do rate card por vigência |
| COR-04 | 5 | Feita na fatia 5a (`TRD.execution.rules.test.ts`) |
| COR-05 | 9 | Feita na fatia 9a (`HEALTH.rules.test.ts`) |
| USR-06 | 6 (PO/SM) | Feita: Gerente/Patrocinador na fatia 4, PO e SM na fatia 6 (`USR.rules.test.ts`) |

USR-05 não foi transferida: a visibilidade usa `project`, `project_member` e `viewer_scope`, que já existem, e está testada (Colaborador, Leitor com escopo, PMO, Admin, acesso por URL direta). A criação de projeto (fatia 3) precisa respeitar a mesma regra.

## Pendências

- Fatia 12:
  - Teste do Igor nesta máquina (10/12/2026): a instalação com serviços funcionou; rodar o `.exe` de novo (atualização) falhou no `winsw refresh` (não existe no WinSW 2.12) e deixou a API parada. Corrigido; o assistente também passou a recusar pasta de dados que já tenha conteúdo (o teste usou `A:\Arquivos de Programas`).
  - Teste do Igor (11/12/2026): faltava a tela de cadastro de Pessoa (a API existia desde a fatia 2; seeds e testes criavam direto no banco), e numa instalação nova o Admin não tinha como criar o primeiro usuário. Corrigido com "Nova pessoa" em Pessoas (Admin, PMO, Gestor) e e2e do caminho Admin → Pessoa → usuário PMO. Também: atalho na área de trabalho e desinstalação sem sobras no instalador.
  - **Instalação limpa numa máquina Windows nova** (critério da §12.1): este Windows é Home, sem Windows Sandbox nem Hyper-V; o teste fica com o Igor, pelo roteiro `installer/TESTE-INSTALACAO.md`. O caminho com serviços (`pg_ctl register`, WinSW, firewall, ACL) não foi executado aqui (exige elevação).
  - Anexos no backup (decisão do Igor): acervo incremental; a restauração só repõe os que faltam, e anexos enviados depois do backup ficam em disco sem registro no banco (órfãos, sem limpeza).
  - Com a licença vencida o Admin também não faz backup nem restaura (só instala a licença), pela leitura estrita do INS-02. Confirmar.
  - Trocar tema/densidade (preferências) também é recusado com a licença vencida (INS-02 estrito).
  - Se as migrações falharem depois da troca de bancos na restauração, o banco anterior já foi apagado: o recurso é o backup `pre-restore` (a mensagem cobre só falha do `pg_restore`). Atualização com migração falha deixa o serviço parado, sem desfazer os arquivos novos.
  - Sem teste do 503 de manutenção, de nome de backup com `../` pela API (o nome só é aceito se estiver na lista) e da recusa da chave de desenvolvimento rodando o bundle (conferido lendo o `dist`).
  - O `.exe` não tem assinatura de código (SmartScreen avisa); o certificado HTTPS é autoassinado (o roteiro explica como confiar). O instalador não confere se as portas estão livres.
  - `docs/spec/13-modelo-de-dados.md` não foi alterado: `license` ganhou `org_name`, `issued_at` e `payload` (alterar só a pedido do Igor, também no Claude Doc).
  - O pacote leva todas as dependências de produção da API em `node_modules` (só `argon2` e `pg` são usadas fora do bundle).

- Fatia 11:
  - `docs/spec/13-modelo-de-dados.md` não foi alterado: faltam `ops_board_member`, `ops_card.priority` como enum e `gut_score.ops_board_id`/`project_id` nulo (alterar só a pedido do Igor, também no Claude Doc).
  - Perguntas ao Igor: cartão concluído e depois arquivado sai da vazão, do lead e do cycle (hoje sai); as métricas usam o estado atual das colunas (reordenar colunas ou mudar "conclusão" muda o passado).
  - Lead e cycle consideram só os cartões concluídos dentro das 12 semanas da vazão (escolha de implementação).
  - Uma pessoa com perfil Leitor pode ser indicada como Responsável do quadro e não consegue configurá-lo (o PMO ainda configura).
  - Sem notificações nem automações de cartão (a §9.2 não lista), sem correção de registro (COR) de cartão, `custom_fields` do cartão sem tela; o quadro não aparece na busca nem no painel.
  - Sem teste de concorrência do WIP (há lock advisory por coluna); `createCard` escolhe a primeira coluna antes do lock.
  - A GUT de cartão convertido é barrada só no serviço (o trigger de somente leitura cobre `ops_card`, não `gut_score`).

- Fatia 10:
  - Status report só sai se a varredura rodar na segunda depois das 8h; com o servidor parado na segunda, a semana não é recuperada. Decidir se deve sair no primeiro dia útil seguinte.
  - A lista de avisos não confere a visibilidade de novo na leitura: quem saiu do projeto continua vendo avisos antigos (inclusive o status report, se era patrocinador).
  - O motor marca o evento como processado antes de executar; uma queda entre as duas etapas perde o evento (fica sem `automation_run`). Mais de 200 eventos numa escrita ficam para a próxima.
  - `risk_became_critical` dispara só na escrita do risco, não quando o PMO baixa o limite da política. Importação de cronograma e bloco do Híbrido não avisam "atribuído".
  - O trigger de AUT-05 tem os tipos de aprovação fixos no SQL; tipo novo exige migração.
  - Notificação de impedimento do Scrum abre a aba Governança (não a de Impedimentos).
  - Editor completo de automações (camada 3) fica na v2.

- Fatia 9b:
  - O CPM de previsão (fatia 5a) agenda tarefa não iniciada a partir de hoje, mesmo antes do início do projeto: um Tradicional com início futuro aparece adiantado no painel e no EVM (no teste, 88 dias úteis). Decidir se o não iniciado deve respeitar o início do projeto.
  - Velocity usa a estimativa atual do item, não a da época da sprint; restante soma todos os itens (épico e filhos estimados contariam em dobro).
  - Sem teste da previsão no pacote ágil do Híbrido; no Híbrido, o painel usa o CPM e não a previsão dos pacotes.
  - A tela do Scrum ainda mostra controles de escrita com o projeto encerrado/cancelado (o servidor recusa); só "Alterar papéis" some.
  - O preview do app desktop não subiu o Vite nesta sessão (rodado direto, sobe); a conferência visual foi pelo Playwright.

- Fatia 9a:
  - ~~Para a 9b: painel do PMO, capacidade, previsão Scrum, encerrar/cancelar Scrum~~ — feito na fatia 9b.
  - `docs/spec/13-modelo-de-dados.md` atualizado a pedido do Igor (09/12/2026): `org_policy`, `project_health`, `adherence_score`, `blocked_attempt`. A aba "Modelo de dados" do Claude Doc da especificação recebeu a mesma mudança.
  - Qualquer pessoa com escrita no projeto pode derrubar o índice repetindo recusas de propósito (2 pontos cada, sem teto): risco inerente à regra aprovada.
  - Correção de registro e reconhecimento de alerta não recalculam a saúde na hora; a varredura corrige em até 15 min. O índice do último dia só fica imutável quando entra o dia seguinte.
  - Sem teste do Híbrido ("pior entre os pacotes ágeis" e declaração pelo Gerente do Híbrido); limites da §8.1 ainda não são endurecíveis pela política (sem tela).
  - Atalho "Resolver": todo `SCR-*` vai para a aba Sprint; alertas sem projeto abrem só a lista.

- Fatia 1:
  - Regras transferidas: ver a tabela acima.
  - Criação de projeto pela API (`createProject` na matriz) fica para a fatia 3.
- Fatia 2:
  - ~~"Exatamente um alvo" em `time_entry`~~ — feito na fatia 3.
  - Arquivar projeto já reavalia a NUC-06 (fatia 3). Falta o mesmo para a mudança de status do projeto, que ainda não tem tela nem rota (fatias 4+).
  - ~~Fatia 9: ausência no mapa de capacidade; painel de alertas (reconhecer, dono)~~ — feito nas fatias 9a e 9b.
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
- Fatia 8b:
  - Evidência de gate com o projeto encerrado aceita só documentos que já existem: subir documento novo continua recusado no projeto encerrado.
  - Correção de registro do documento cobre só título e pasta; o vínculo não muda por correção (não havia como validar o projeto do alvo ali).
  - "Mesmo projeto" de vínculo, evidência e comprovante é checado só no serviço (no banco: FK simples e RLS por org). Sem teste de RLS entre orgs em `document` e `gate`, nem do backfill da `0021`.
  - Faltam testes de Canvas no Scrum, no Híbrido e no Simples encerrado, e de "Gerar TAP" recusado por fase; e2e de evidência de gate e de comprovante de despesa; capturas claro/escuro das telas da 8b.
  - Arquivo órfão em disco quando a transação falha depois de mover o upload (endereçado por conteúdo; sem limpeza).
- Fatia 8a:
  - A GUT aceita só risco e issue (o cartão do Quadro Operacional entra na fatia 11); aceita também impedimento, que nenhuma tela lista para pontuar.
  - `rejectChangeRequest` não confere projeto ativo (a aprovação confere); na prática o G3 já exige CR decidida antes do Encerramento.
  - O código ISS-nnn do impedimento (`createImpediment`) é gerado sem o lock do projeto usado por `nextProjectCode`; corrida teórica com a criação de issue daria 500 pelo índice único.
  - O PMO não registra impedimento (SCR-18: Scrum Team), embora registre os demais registros de governança.
  - Num risco novo já criado como "Ocorrido", a tela sugere prioridade Alta para a issue (não sabe ainda se o risco é crítico); na edição usa o `critical` do servidor.
  - Ishikawa em grade das 6 categorias (sem desenho de espinha de peixe). Notificações de issue/risco (§9.2) na fatia 10; dimensões Riscos e Issues da saúde na fatia 9.
- Fatia 7:
  - CR `cancel_deliverable` cancela também a tarefa-bloco; o escopo fica somente leitura, mas não é arquivado.
  - Sem teste de `startSprint` com PO/SM faltando (só a Planning), nem de HIB-04 com baseline v3+.
  - Na tela larga, os rótulos "Pacotes ágeis" e "Baseline e CR" quebram em duas linhas na barra de abas.
  - O dono do alerta HIB-04 é o Gerente; a notificação fica para a fatia 10.
- Fatia 6:
  - Práticas da §3.6 que ficaram para depois: DoR, quadro com colunas configuráveis e WIP, velocity, burnup e previsão P50/P85 (a previsão entra na saúde da fatia 9).
  - Encerrar ou cancelar o projeto Scrum inteiro (fatia 9); saúde de sprint (§8.1) e notificações da §9.2 (fatias 9 e 10).
  - Ação da Retro não é editada nem removida; registrar a Retro de novo acrescenta ações.
  - Horas de item continuam editáveis depois que a sprint encerra; mudar a sequência de pontos não revalida estimativas.
  - USR-06 de PO/SM testado pela desativação do usuário; arquivar a Pessoa usa a mesma função, sem teste próprio do Scrum.
  - Burndown de sprint de 1 dia vira um ponto (visto na captura do e2e).
- Fatia 5b:
  - A tabela `gate` e a evidência por documento dos gates ficam para a fatia 8, junto de FER-01/02/07 (risco ocorrido → issue, sugestão de Ishikawa, lições sugeridas em projeto novo).
  - Na EAP, as somas de horas e custo ainda incluem as tarefas canceladas (comportamento da fatia 4).
  - O diálogo "Cancelar entrega" da CR não tem e2e nem captura; o e2e cria essa CR pela API.
- Fatia 5a:
  - Perguntas ao Igor: editar horas de apontamento de tarefa já concluída muda o AC retroativamente (hoje permitido); semanas de snapshot gravadas com atraso usam o EV do dia da gravação (decisão de 05/12, reconstruir pela auditoria seria a alternativa).
  - Calendário/feriado alterado depois da baseline muda as datas planejadas no próximo recálculo do CPM (CR aprovada) e o PV corrente usa o calendário vivo, enquanto `baseline_pv` ficou gravado.
  - `forecastSchedule` sem teste unitário próprio; término real em dia não útil desloca a previsão em um dia.
  - Sem teste direto de UPDATE em `baseline` e `baseline_pv` (só `baseline_item` e `evm_snapshot`).
  - A curva S só mostra EV/AC a partir da primeira semana fechada; o selo "corrigido" não tem captura nem e2e.
  - Na aba EAP a tela não desabilita a edição com baseline (o servidor recusa com TRD-05).
  - `GET /raci` mostra como colunas os membros do projeto e quem já está no RACI.
- Fatia 4:
  - O diálogo "Trocar patrocinador ou gerente" não foi conferido por captura nem coberto por e2e. A API está testada.
  - O banco de desenvolvimento ficou com dados de teste do ui-builder (TRD-51790 e o ALF-002 promovido). Rode `pnpm db:seed` num banco recriado para voltar ao seed padrão.
  - Faltam testes diretos no banco (papel `sprezza_app`) de RLS e da falta de DELETE em `charter`, `wbs_node` e `cpm_result`. Os triggers `wbs_node_parent` e `task_wbs` também não são exercitados diretamente, porque o serviço barra antes.
  - Calendário e feriados não têm tela nem rota (só seed e banco). O plano previa recalcular o CPM dos Tradicionais ativos quando o calendário mudasse; isso fica para quando existir a rota de calendário.
  - Gates G2 em diante, baseline, CR e EVM ficam para a fatia 5. Por ora, avançar a partir do Planejamento é recusado com TRD-04.
  - Correção de registro (COR) para `charter` e `wbs_node` ainda não está em `CORRECTABLE`.
