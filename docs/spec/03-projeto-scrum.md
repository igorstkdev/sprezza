## 3. Projeto Scrum

O projeto Scrum segue o Scrum Guide 2020 à risca. O que o Guide define é bloqueio. O que é prática de mercado (story points, velocity, burndown, DoR) é opcional e vem identificado como tal.

### 3.1 Papéis

- **Product Owner:** exatamente uma pessoa. Dono do Product Goal e da ordem do Product Backlog. Único que pode cancelar a sprint.
- **Scrum Master:** uma pessoa. Facilita os eventos e trata impedimentos.
- **Developers:** donos do Sprint Backlog e do plano da sprint.
- O Scrum Team costuma ter até 10 pessoas. Acima disso, o sistema alerta.

### 3.2 Artefatos e compromissos

| Artefato | Compromisso | Regra-chave |
| --- | --- | --- |
| Product Backlog | Product Goal | Um Product Goal ativo por vez; precisa ser alcançado ou abandonado antes do próximo |
| Sprint Backlog | Sprint Goal | O Sprint Goal é definido na Planning e não muda durante a sprint |
| Incremento | Definition of Done | Item só é Feito se cumprir toda a DoD; o que não é Feito não é apresentado na Review e volta ao Product Backlog |

### 3.3 Sequência obrigatória da sprint

1. **Planning** (até 8 h para sprint de 1 mês): registra Sprint Goal, itens selecionados e plano. Sem isso, a sprint não inicia.
2. **Sprint em andamento**, com **Dailies** (15 min, Developers): registro opcional de progresso e registro de impedimentos.
3. **Review** (até 4 h): registra os itens Feitos apresentados, o feedback das partes interessadas e os ajustes no Product Backlog. Sem isso, a Retro não abre.
4. **Retro** (até 3 h): registra o que funcionou, o que melhorar e pelo menos uma ação de melhoria com responsável. Sem isso, a sprint não encerra.
5. **Encerramento:** automático após a Retro. Itens não Feitos voltam ao Product Backlog e a próxima Planning é liberada.

### 3.4 Estados

| Sprint | Próximo estado permitido | Quem |
| --- | --- | --- |
| Em planejamento | Em andamento | Scrum Team, após cumprir SCR-03 |
| Em andamento | Em Review (na data de término) ou Cancelada | Scrum Master / Product Owner (cancelar) |
| Em Review | Em Retro | Scrum Master, após SCR-12 |
| Em Retro | Encerrada | Scrum Master, após SCR-14 |
| Cancelada / Encerrada | — (estado final) | — |

| Item do Product Backlog | Próximo estado permitido |
| --- | --- |
| Novo | Refinado, Descartado |
| Refinado | Na sprint (só na Planning), Descartado |
| Na sprint: A fazer / Em andamento | Feito (só com DoD completa), Em andamento, A fazer |
| Feito | — (estado final; reabrir não existe: defeito vira novo item) |

### 3.5 Regras

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| SCR-01 | Projeto Scrum só é criado com Product Owner e Scrum Master definidos, uma pessoa em cada papel | Bloqueio | Criar sem PO ou com dois POs é recusado |
| SCR-02 | Projeto precisa de uma DoD vigente antes da primeira Planning | Bloqueio | Abrir Planning sem DoD é recusado |
| SCR-03 | Sprint só inicia com Sprint Goal, ao menos 1 item e plano registrados | Bloqueio | Iniciar sem Sprint Goal é recusado |
| SCR-04 | Uma sprint ativa por Scrum Team | Bloqueio | Iniciar segunda sprint simultânea é recusado |
| SCR-05 | Duração de até 1 mês; a data de término da sprint ativa não muda | Bloqueio | Editar término da sprint ativa é recusado |
| SCR-06 | O Sprint Goal não é editado após o início da sprint | Bloqueio | Edição é recusada |
| SCR-07 | Só o Product Owner cancela a sprint, com motivo; itens não Feitos voltam ao Product Backlog | Ação do método | Scrum Master tentando cancelar recebe 403 |
| SCR-08 | Item entra na sprint durante a execução só com registro de renegociação feito pelo Product Owner | Ação do método | Developer adicionando item sem o PO é recusado |
| SCR-09 | Só o Product Owner reordena o Product Backlog e define o Product Goal | Bloqueio | Outro papel recebe 403 |
| SCR-10 | Item só vira Feito com todos os critérios da DoD marcados | Bloqueio | Marcar Feito com critério pendente é recusado |
| SCR-11 | Na Review só aparecem itens Feitos | Bloqueio | Item não Feito não pode ser incluído como apresentado |
| SCR-12 | Retro só abre com Review registrada (itens, feedback, ajustes) | Bloqueio | Abrir Retro sem Review é recusado |
| SCR-13 | Review não abre antes da data de término da sprint, exceto em cancelamento | Bloqueio | Abrir Review antecipada é recusado |
| SCR-14 | Sprint só encerra com Retro registrada e ao menos 1 ação de melhoria com responsável | Bloqueio | Encerrar sem ação é recusado |
| SCR-15 | No encerramento, itens não Feitos voltam ao Product Backlog, mantendo histórico da sprint em que estiveram | Automático | Item não Feito aparece no Product Backlog com marca de retorno |
| SCR-16 | Próxima Planning só abre após o encerramento da sprint anterior | Bloqueio | Abrir Planning com sprint em Retro é recusado |
| SCR-17 | Ações da Retro aparecem para a Planning seguinte; se nenhuma entrar no Sprint Backlog, alerta | Alerta | Planning sem ação de melhoria exibe alerta |
| SCR-18 | Impedimento registrado fica visível até ser resolvido e é listado na Review | Automático | Impedimento aberto aparece no painel da sprint e na Review |
| SCR-19 | Feito é estado final; defeito encontrado depois vira novo item vinculado | Bloqueio | Reabrir item Feito é recusado |
| SCR-20 | Timeboxes dos eventos são registrados; ultrapassar gera alerta | Alerta | Retro registrada com 4 h numa sprint de 1 mês gera alerta |
| SCR-21 | Um Product Goal ativo por vez | Bloqueio | Criar segundo Product Goal ativo é recusado |

### 3.6 Práticas de mercado (opcionais, ligadas por projeto)

- **Estimativa:** story points (sequência configurável) ou horas.
- **Definition of Ready:** quando ligada, vira bloqueio para entrar na Planning.
- **Métricas:** velocity, burndown, burnup e previsão de entrega por velocity (faixas P50 e P85).
- **Quadro da sprint** com colunas configuráveis e limite de WIP. Quando o WIP está ligado, é bloqueio.
- **Hierarquia do backlog:** épico, feature, história, bug, spike, débito técnico.
