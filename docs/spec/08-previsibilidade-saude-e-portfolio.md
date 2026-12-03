## 8. Previsibilidade, saúde e portfólio

A saúde do projeto é calculada, não escolhida. O gerente pode sobrescrever com justificativa, e o sistema mostra as duas: a calculada e a declarada.

### 8.1 Saúde calculada

Cada dimensão recebe verde, âmbar ou vermelho. A saúde geral é a pior das dimensões. Os limites abaixo são o padrão, e a política da empresa pode endurecê-los.

| Dimensão | Verde | Âmbar | Vermelho | Tipos |
| --- | --- | --- | --- | --- |
| Prazo | SPI ≥ 0,95 e término previsto ≤ baseline | SPI 0,90–0,95 ou até 10% de atraso previsto | SPI < 0,90 ou atraso previsto > 10% | Tradicional, Híbrido |
| Custo | CPI ≥ 0,95 | CPI 0,90–0,95 | CPI < 0,90 | Tradicional, Híbrido |
| Sprint | Previsão de cumprir o Sprint Goal | Itens em risco no Sprint Goal | Sprint Goal inviável ou impedimento crítico aberto há mais de 2 dias | Scrum, Híbrido |
| Riscos | Nenhum risco crítico aberto | 1 risco crítico com plano em dia | Risco crítico sem plano ou com ação vencida | Todos |
| Issues | Nenhuma issue crítica | Issue crítica no prazo | Issue crítica vencida | Todos |
| Prazo simples | Nenhuma tarefa vencida | Até 10% das tarefas vencidas | Mais de 10% vencidas | Simples |

### 8.2 Alertas

- Alertas são registros: título, severidade, origem, dono, data, reconhecido por, resolvido em.
- Um alerta reconhecido não some: continua visível até a condição deixar de existir.
- Todo alerta tem um atalho para a ação que resolve o problema (abrir CR, atualizar risco, tratar impedimento).

### 8.3 Painel do PMO

Responde quatro perguntas, nesta ordem:

1. **Quando termina?** Término previsto × baseline por projeto, ordenado pelo maior desvio.
2. **Quanto vai custar?** EAC × BAC do portfólio e por projeto.
3. **O que ameaça?** Riscos e issues críticos de todos os projetos, com dono e prazo.
4. **Quem está sobrecarregado?** Mapa de alocação das pessoas por semana, acima de 100% em destaque.

Filtros: portfólio, programa, departamento, tipo, gerente, saúde.

### 8.4 Índice de Aderência ao Processo

Mede quanto o projeto segue o método sem precisar de fiscalização. Vai de 0 a 100%, calculado nos últimos 30 dias.

- **Reduz o índice:** correções de registro, alertas ignorados por mais de 5 dias, tarefas paradas, timeboxes estourados, tentativas bloqueadas repetidas na mesma regra.
- **Aparece em:** cabeçalho do projeto, painel do PMO e ranking por gerente.
- Os pesos de cada item ficam em configuração do PMO, com padrão definido na implementação.

### 8.5 Previsão

- **Tradicional:** término previsto pelo CPM com dados reais; EAC por três fórmulas (BAC/CPI, AC + (BAC − EV) e AC + (BAC − EV)/(CPI × SPI)), mostrando a faixa.
- **Scrum:** previsão de entrega do Product Goal por velocity, com faixas P50 e P85, quando a prática de estimativa estiver ligada.
- **Versão futura:** simulação Monte Carlo de prazo e custo.
