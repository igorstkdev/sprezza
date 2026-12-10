# Modelo de dados

Modelo lógico do Sprezza em PostgreSQL, derivado das seções 2 a 9 da especificação. Nomes de tabelas e colunas em inglês (padrão do código); descrições em português.

## Convenções e decisões

### Decisões aprovadas por Igor (03/12/2026)

| Tema | Decisão | Efeito no modelo |
| --- | --- | --- |
| Moeda | Somente real (BRL) | Valores em `numeric(14,2)`; sem coluna de moeda nem câmbio |
| Feriados | Somente nacionais | `holiday` sem escopo regional; carga anual pelo sistema; o PMO pode incluir datas avulsas (ex.: ponto facultativo) |
| Campos personalizados | Sim | `custom_field_def` + coluna `custom_fields jsonb` nas entidades que aceitam |
| Anexos | No servidor do cliente, até 50 MB por arquivo | Arquivo em disco, metadados em `document_version` |
| Hierarquia | Portfólio → Programa → Projeto | `portfolio`, `program`; projeto pode existir sem programa |
| Densidade | Compacto como padrão nas telas de trabalho (suposição, confirmar) | `app_user.density` com padrão `compact` |

### Regras gerais de modelagem

1. **Chave primária** `id uuid` (v7, ordenável no tempo) em todas as tabelas, exceto `audit_log` (`bigint` sequencial).
2. **Colunas padrão** em toda tabela de negócio: `org_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `archived_at` (exclusão lógica, NUC-08). Elas não são repetidas nas tabelas abaixo.
3. **Row-Level Security** em toda tabela com `org_id` (NUC-03). A conexão define `app.org_id` e `app.user_id` por requisição.
4. **Auditoria** por trigger genérico em toda tabela de negócio, gravando antes/depois em `audit_log` (NUC-04).
5. **Estados como `enum` do PostgreSQL**; transições validadas na camada de serviço, nunca por UPDATE direto.
6. **Datas** de negócio em `date`; instantes em `timestamptz` (fuso da organização para exibição).
7. **Ordenação manual** (backlog, colunas, EAP) por `rank text` em LexoRank, para reordenar sem reescrever a lista.
8. **Campos calculados** (CPM, EVM, saúde) ficam em tabelas próprias de resultado, nunca misturados com o que o usuário digita.

### Campos personalizados

- O PMO define campos por tipo de entidade: `project`, `task`, `backlog_item`, `ops_card`, `risk`, `issue`.
- Tipos: texto, texto longo, número, moeda, data, seleção, seleção múltipla, pessoa, sim/não.
- O valor fica em `custom_fields jsonb` na própria entidade, com chave = `custom_field_def.key`. O servidor valida tipo e obrigatoriedade; índice GIN para filtro.
- Um campo pode ser obrigatório só para um tipo de projeto (ex.: "Cliente" obrigatório em projetos Tradicionais).
- Campo personalizado nunca substitui campo de método: não dá para criar "Sprint Goal 2" ou "Status alternativo".

## Núcleo

| Tabela | Colunas principais | Restrições e regras |
| --- | --- | --- |
| `organization` | name, timezone, settings jsonb | Uma por instalação local; o modelo aceita várias (nuvem no futuro) |
| `org_policy` | org\_id (PK), critical\_risk\_score int = 15, stale\_task\_days int = 5, cr\_sponsor\_threshold numeric, hours\_mandatory bool, wip\_enforced bool, adherence\_weights jsonb | Só endurece regras (política §2.5); só PMO altera. `adherence_weights`: pontos por ocorrência (correction, ignoredAlert, staleTask, timeboxOverrun, repeatedBlock; padrão 5, 3, 2, 3, 2), inteiros de 0 a 100 |
| `work_calendar` | org\_id (PK), workdays smallint\[\] = {1,2,3,4,5}, hours\_per\_day numeric = 8 | Base dos dias úteis do CPM |
| `holiday` | date, name, source enum(national, manual) | Único (org\_id, date) |
| `person` | name, email, job\_title, department, hours\_per\_week numeric = 40, active bool | Email único por org; cadastro único de pessoas (§2.1) |
| `app_user` | person\_id, username, password\_hash, global\_role enum(admin, pmo, manager, contributor, viewer), must\_change\_password, failed\_attempts, locked\_until, last\_login\_at, active, theme enum(light, dark, system), density enum(comfortable, compact) = compact | person\_id e username únicos; senha argon2id (NUC-02, USR-07); nunca exposta pela API |
| `user_session` | user\_id, token\_hash, ip, user\_agent, created\_at, expires\_at, revoked\_at | Revogadas em massa ao desativar usuário (USR-02) |
| `viewer_scope` | user\_id, portfolio\_id null, program\_id null, project\_id null | Escopo concedido ao perfil Leitor (USR-05) |
| `rate_card` | person\_id null, job\_title null, hourly\_rate numeric(10,2), valid\_from date, valid\_to date null | Exatamente um entre person\_id e job\_title; vigências sem sobreposição (exclusion constraint); pessoa tem prioridade sobre cargo |
| `absence` | person\_id, start\_date, end\_date, reason enum(vacation, leave, other) | Reduz capacidade no cálculo de alocação |
| `custom_field_def` | entity\_type enum, key, label, field\_type enum, options jsonb, required bool, required\_for\_project\_type enum null, order | Único (org\_id, entity\_type, key); key imutável após criado |
| `audit_log` | id bigint, org\_id, entity\_type, entity\_id, action enum(insert, update, delete, state\_change, method\_action, correction), before jsonb, after jsonb, reason text, actor\_user\_id, actor\_automation\_id, ip, occurred\_at | Sem UPDATE/DELETE para nenhum papel do banco (NUC-05); índice (entity\_type, entity\_id, occurred\_at); particionado por mês |

**Correção de registro (COR-01 a 05):** não tem tabela própria. É um UPDATE feito pelo serviço de correção, que recusa colunas de estado e grava `audit_log` com `action = correction` e `reason` obrigatório.

## Portfólio, projetos, horas e despesas

| Tabela | Colunas principais | Restrições e regras |
| --- | --- | --- |
| `portfolio` | name, owner\_person\_id, description |  |
| `program` | portfolio\_id, name, manager\_person\_id |  |
| `project` | program\_id null, code, name, type enum(scrum, traditional, hybrid, simple), status enum(active, closed, cancelled), phase enum(initiation, planning, execution, closing, closed) null, sponsor\_person\_id, manager\_person\_id, department, start\_date, end\_date, budget\_total numeric(14,2), description, objectives, tags text\[\], custom\_fields jsonb, promoted\_from\_simple\_at | code único por org; `phase` só em traditional e hybrid; `type` muda apenas de simple para traditional (§6.1) |
| `project_health` | project\_id (PK), overall, schedule, cost, sprint, risks, issues enum(green, amber, red, n\_a), declared enum null, declared\_reason, declared\_by, declared\_at null, computed\_at | Calculado (§8.1); o declarado não substitui o calculado, os dois são exibidos. Só a mudança da declaração é auditada (declarar e retirar pedem justificativa ≥ 15); congelado em projeto encerrado ou cancelado |
| `project_member` | project\_id, person\_id, role enum(sponsor, project\_manager, team\_member, product\_owner, scrum\_master, developer, responsible, member, viewer), allocation\_pct numeric, start\_date, end\_date | Único (project\_id, person\_id, role); PO e SM validados por SCR-01 / HIB-02 |
| `time_entry` | project\_id, person\_id, task\_id null, backlog\_item\_id null, ops\_card\_id null, work\_date, hours numeric(5,2), description, hourly\_rate\_applied numeric(10,2), cost numeric(14,2) | Exatamente um alvo; taxa congelada na data (NUC-07); só membro do projeto e item em andamento (TRD-18) |
| `expense` | project\_id, wbs\_node\_id null, spent\_on date, amount numeric(14,2), category enum(capex, opex), description, document\_id null | Entra no AC do EVM |

## Tradicional (e tarefas do Simples)

| Tabela | Colunas principais | Restrições e regras |
| --- | --- | --- |
| `charter` | project\_id (PK), objective, justification, macro\_scope, out\_of\_scope, assumptions, constraints, key\_milestones jsonb, estimated\_budget, success\_criteria, approved\_by, approved\_at | Completo e aprovado = gate G1 (TRD-01) |
| `gate` | project\_id, gate enum(g1, g2, g3, g4), status enum(pending, approved), approved\_by, approved\_at, evidence\_document\_ids uuid\[\] | Único (project\_id, gate); só avança |
| `wbs_node` | project\_id, parent\_id null, kind enum(phase, deliverable, work\_package), code, name, rank, responsible\_person\_id, acceptance\_criteria, dictionary text, planned\_hours, planned\_cost, execution\_mode enum(predictive, agile) = predictive, accepted\_by, accepted\_at | `execution_mode = agile` só em work\_package e só em projeto hybrid (HIB-01) |
| `task` | project\_id, wbs\_node\_id null, group\_name null, code, name, kind enum(task, milestone), status enum(not\_started, in\_progress, completed, cancelled), responsible\_person\_id, duration\_days numeric, planned\_start, planned\_finish, actual\_start, actual\_finish, percent\_complete numeric(5,2), planned\_hours, planned\_cost, rework\_of\_task\_id null, rank, custom\_fields jsonb | Tradicional: wbs\_node\_id obrigatório e do tipo work\_package. Simples: wbs\_node\_id nulo, usa group\_name. TRD-09 e TRD-11 no serviço |
| `task_dependency` | predecessor\_id, successor\_id, type enum(fs, ss, ff, sf), lag\_days int = 0 | Único (predecessor, successor); ciclo recusado (TRD-08); no Simples só fs sem lag |
| `cpm_result` | task\_id (PK), early\_start, early\_finish, late\_start, late\_finish, total\_float, is\_critical, computed\_at | Somente o serviço de CPM escreve (TRD-07) |
| `baseline` | project\_id, version int, approved\_by, approved\_at, change\_request\_id null | Único (project\_id, version); v1 no G2 |
| `baseline_item` | baseline\_id, task\_id null, wbs\_node\_id null, planned\_start, planned\_finish, planned\_hours, planned\_cost, snapshot jsonb | Imutável após aprovação |
| `baseline_pv` | baseline\_id, period\_start date (semana), pv\_cumulative numeric(14,2) | Curva S planejada; base do PV |
| `change_request` | project\_id, code, title, description, justification, requested\_by, impact\_days, impact\_cost, alternatives, status enum(draft, submitted, approved, rejected), decided\_by, decided\_at, decision\_note, proposed\_changes jsonb | Aprovada gera nova `baseline` e um `decision` (FER-04); limite da política exige patrocinador (TRD-06) |
| `evm_snapshot` | project\_id, week\_start date, baseline\_version, bac, pv, ev, ac, sv, cv, spi, cpi, eac\_cpi, eac\_additive, eac\_composite, etc, vac, tcpi, forecast\_finish | Único (project\_id, week\_start); imutável (TRD-16) |
| `closure_term` | project\_id (PK), summary, results\_vs\_objectives, approved\_by, approved\_at | Parte do gate G4 (TRD-15) |

## Ágil (Scrum e pacote ágil do Híbrido)

O `agile_scope` é a peça que une Scrum e Híbrido: um projeto Scrum tem um escopo ágil; um projeto Híbrido tem um escopo por pacote ágil. Todas as regras SCR valem por escopo.

| Tabela | Colunas principais | Restrições e regras |
| --- | --- | --- |
| `agile_scope` | project\_id, wbs\_node\_id null, product\_owner\_id, scrum\_master\_id, sprint\_length\_days, practices jsonb (estimation, dor, wip, metrics) | Scrum: wbs\_node\_id nulo, um por projeto. Híbrido: um por work\_package ágil |
| `definition_of_done` | agile\_scope\_id, version int, criteria jsonb \[{id, text}\], active\_from | Uma versão vigente; sem DoD não há Planning (SCR-02) |
| `definition_of_ready` | agile\_scope\_id, version int, criteria jsonb | Só quando a prática DoR está ligada |
| `product_goal` | agile\_scope\_id, text, status enum(active, achieved, abandoned), closed\_at | Índice único parcial: um `active` por escopo (SCR-21) |
| `backlog_item` | agile\_scope\_id, parent\_id null, kind enum(epic, feature, story, bug, spike, tech\_debt), title, description, acceptance\_criteria, rank, estimate numeric null, status enum(new, refined, todo, in\_progress, done, discarded), sprint\_id null, dod\_checks jsonb, dor\_checks jsonb, done\_at, defect\_of\_item\_id null, custom\_fields jsonb | `done` exige todos os critérios da DoD vigente (SCR-10) e é final (SCR-19); só o PO altera `rank` (SCR-09) |
| `sprint` | agile\_scope\_id, number int, goal text, plan text, start\_date, end\_date, state enum(planning, active, review, retro, closed, cancelled), cancelled\_by, cancel\_reason | Índice único parcial: um `active` por escopo (SCR-04); goal e end\_date imutáveis após `active` (SCR-05, 06) |
| `sprint_item` | sprint\_id, backlog\_item\_id, added\_at, added\_mid\_sprint bool, renegotiated\_by\_po\_id null, outcome enum(done, returned) null | Histórico de cada item em cada sprint (SCR-15); item no meio da sprint exige PO (SCR-08) |
| `sprint_event` | sprint\_id, kind enum(planning, daily, review, retro), held\_on, duration\_minutes, notes, data jsonb | Review: itens apresentados, feedback, ajustes. Retro: o que funcionou, o que melhorar. Sequência validada (SCR-12 a 16) |
| `retro_action` | sprint\_id, description, owner\_person\_id, backlog\_item\_id null, status enum(open, done) | Retro exige ao menos uma (SCR-14); alerta se nenhuma entrar na sprint seguinte (SCR-17) |

Impedimentos são registros de `issue` com `kind = impediment` e `sprint_id` preenchido (seção seguinte).

## Ferramentas de gestão e Quadro Operacional

| Tabela | Colunas principais | Restrições e regras |
| --- | --- | --- |
| `risk` | project\_id, code, title, description, category, probability smallint 1–5, impact smallint 1–5, score (gerada = p × i), strategy enum(avoid, mitigate, transfer, accept, exploit), response\_plan, trigger, owner\_person\_id, due\_date, cost\_impact, schedule\_impact\_days, residual\_probability, residual\_impact, status enum(identified, analyzing, planned, monitoring, occurred, closed), custom\_fields jsonb | Score ≥ política exige dono e plano (TRD-12); `occurred` cria issue (FER-01) |
| `issue` | project\_id, code, kind enum(issue, impediment), title, description, priority enum(low, medium, high, critical), status enum(open, in\_progress, resolved, closed), owner\_person\_id, due\_date, impact, resolution, risk\_id null, task\_id null, backlog\_item\_id null, sprint\_id null, category, custom\_fields jsonb | Crítica exige dono e prazo (TRD-13) |
| `decision` | project\_id, code, title, context, options jsonb, decision, rationale, decided\_by, decided\_on, impact, change\_request\_id null, gate\_id null | Gerada pela CR (FER-04) |
| `document` | project\_id, folder, title, current\_version int, linked\_type, linked\_id | Um documento, várias versões |
| `document_version` | document\_id, version int, file\_path, file\_name, size\_bytes (≤ 50 MB), mime\_type, sha256, uploaded\_by, uploaded\_at | Nunca sobrescreve (FER-05) |
| `lesson_learned` | project\_id, code, situation, impact, recommendation, category, phase, tags text\[\], source\_type, source\_id | Sugeridas em projeto novo por tags, tipo e departamento (FER-07) |
| `stakeholder` | project\_id, person\_id null, external\_name null, organization, interest smallint, influence smallint, engagement\_strategy | Pessoa interna ou externa, nunca ambos vazios |
| `raci_assignment` | project\_id, wbs\_node\_id (deliverable), person\_id, letter enum(r, a, c, i) | Índice único parcial: um `a` por entrega (TRD-03); só pessoas cadastradas (FER-06) |
| `ishikawa` | project\_id, issue\_id, problem, causes jsonb \[{category 6M, text, whys\[\]}\], confirmed\_cause, action\_task\_id null, action\_owner\_id, action\_due\_date, status enum(open, closed) | Fecha só com ação, dono e prazo (FER-03) |
| `gut_score` | entity\_type, entity\_id, gravity, urgency, trend smallint 1–5, score (gerada) | Para issue, risco ou cartão |
| `project_canvas` | project\_id (PK), blocks jsonb | Gera rascunho do `charter` |
| `ops_board` | name, department, wip\_enforced bool | Quadro Operacional, sem datas de projeto |
| `ops_column` | board\_id, name, rank, wip\_limit int null, is\_done bool |  |
| `ops_card` | board\_id, column\_id, title, requester, owner\_person\_id, priority, due\_date, tags text\[\], custom\_fields jsonb, converted\_project\_id null | WIP bloqueante quando ligado |
| `ops_card_move` | card\_id, from\_column\_id, to\_column\_id, moved\_at, moved\_by | Base de lead time e cycle time |

## Alertas, notificações, automações, aderência e licença

| Tabela | Colunas principais | Restrições e regras |
| --- | --- | --- |
| `alert` | project\_id null, rule\_code (ex.: TRD-17), severity enum(warning, critical), title, entity\_type, entity\_id, owner\_person\_id, opened\_at, acknowledged\_by, acknowledged\_at, resolved\_at | Reconhecer não fecha; só resolve quando a condição some (§8.2). Único aberto por (rule\_code, entity\_id) |
| `notification` | user\_id, kind, payload jsonb, channel enum(in\_app, email), created\_at, sent\_at, read\_at |  |
| `notification_pref` | user\_id, kind, channel, enabled | Aprovações pendentes não podem ser desligadas (AUT-05) |
| `automation` | project\_id null, name, layer smallint (2 ou 3), trigger jsonb, actions jsonb, created\_by, active | Camada 3 em projeto com método só aceita ações sem mudança de estado (AUT-02) |
| `automation_run` | automation\_id, chain\_id uuid, depth smallint, status enum(ok, refused, loop\_stopped, error), started\_at, finished\_at, detail | depth ≤ 3 (AUT-04) |
| `adherence_score` | project\_id, score\_date, score numeric(5,2) 0–100, breakdown jsonb, computed\_at | Janela de 30 dias (§8.4); uma linha por dia (único por projeto e data); resultado de cálculo, sem colunas padrão; o dia já sucedido por outro é imutável e nada é apagado |
| `blocked_attempt` | project\_id, user\_id, rule\_code, occurred\_at | Alimenta o Índice de Aderência (tentativas repetidas na mesma regra, da 3ª em diante por usuário e projeto). Registro só de inclusão: recusa 422 com código de regra em rota de projeto |
| `license` | org\_id (PK), max\_active\_users int, valid\_until date, signature text | Validada localmente na inicialização e ao ativar usuário |

### Próximo passo do modelo

Transformar estas tabelas em migrações Drizzle na fatia 1 (núcleo) e nas fatias seguintes, cada uma junto das regras que usa. Os enums e códigos de regra ficam em `packages/shared`, compartilhados entre API e front-end.
