# Gabaritos de teste

Casos com resposta conhecida. O código do CPM e do EVM só é aceito quando reproduz exatamente estes números. Os valores foram calculados por script e conferidos à mão. Na fatia correspondente, estes casos entram como testes automatizados.

## G1 — Caminho crítico (CPM)

Projeto de 9 atividades com os quatro tipos de dependência mais usados (TI, II com defasagem, TT com defasagem). Durações em dias úteis. O dia 0 é o primeiro dia útil do projeto.

**Entrada**

| Atividade | Nome | Duração (dias) | Predecessoras |
| --- | --- | --- | --- |
| A | Levantamento de requisitos | 3 | — |
| B | Desenho da solução | 4 | A (TI) |
| C | Contratação de fornecedor | 2 | A (TI) |
| D | Configuração do sistema | 5 | B (TI) |
| E | Preparação de infraestrutura | 3 | C (TI) |
| F | Integração | 2 | D (TI), E (TI) |
| G | Treinamento da equipe | 4 | D (II + 2 dias) |
| H | Homologação | 2 | F (TI), G (TT + 1 dia) |
| M | Go-live (marco) | 0 | H (TI) |

**Resultado esperado** (início e término como índice de dia; término exclusivo)

| Atividade | Início cedo | Término cedo | Início tarde | Término tarde | Folga total | Crítica |
| --- | --- | --- | --- | --- | --- | --- |
| A | 0 | 3 | 0 | 3 | 0 | Sim |
| B | 3 | 7 | 3 | 7 | 0 | Sim |
| C | 3 | 5 | 7 | 9 | 4 | Não |
| D | 7 | 12 | 7 | 12 | 0 | Sim |
| E | 5 | 8 | 9 | 12 | 4 | Não |
| F | 12 | 14 | 12 | 14 | 0 | Sim |
| G | 9 | 13 | 11 | 15 | 2 | Não |
| H | 14 | 16 | 14 | 16 | 0 | Sim |
| M | 16 | 16 | 16 | 16 | 0 | Sim |

Duração do projeto: **16 dias úteis**. Caminho crítico: **A → B → D → F → H → M**.

**Variação G1.1 (recálculo):** aumentar B de 4 para 6 dias. Esperado: projeto com 18 dias; C e E com folga 6; G com folga 2; caminho crítico inalterado.

**Variação G1.2 (ciclo):** acrescentar H → A (TI). Esperado: recusa pela regra TRD-08, sem gravar nada.

## G2 — Calendário

O mesmo projeto G1, com início em 12/04/2027 (segunda-feira), semana de segunda a sexta e o feriado nacional de 21/04/2027 (Tiradentes, quarta-feira).

| Atividade | Início | Término |
| --- | --- | --- |
| A | 12/04/2027 | 14/04/2027 |
| B | 15/04/2027 | 20/04/2027 |
| C | 15/04/2027 | 16/04/2027 |
| D | 22/04/2027 | 28/04/2027 |
| E | 19/04/2027 | 22/04/2027 |
| F | 29/04/2027 | 30/04/2027 |
| G | 26/04/2027 | 29/04/2027 |
| H | 03/05/2027 | 04/05/2027 |

Pontos que o teste confere: B pula o fim de semana; D pula o feriado de 21/04; H termina em 04/05/2027.

## G3 — Valor agregado (EVM)

Projeto com orçamento (BAC) de R$ 100.000, quatro tarefas, 8 semanas. Status medido no fim da semana 4.

**Plano (valor planejado por semana)**

| Tarefa | Orçamento | Semanas | Por semana |
| --- | --- | --- | --- |
| T1 | R$ 20.000 | 1 e 2 | R$ 10.000 |
| T2 | R$ 30.000 | 2 a 4 | R$ 10.000 |
| T3 | R$ 30.000 | 4 a 6 | R$ 10.000 |
| T4 | R$ 20.000 | 7 e 8 | R$ 10.000 |

PV acumulado esperado (semanas 1 a 8): 10.000 · 30.000 · 40.000 · 60.000 · 70.000 · 80.000 · 90.000 · 100.000.

**Status no fim da semana 4:** T1 100%, T2 80%, T3 10%, T4 0%. Custo real acumulado (AC): R$ 52.000.

**Resultado esperado**

| Indicador | Valor |
| --- | --- |
| PV | R$ 60.000,00 |
| EV | R$ 47.000,00 |
| AC | R$ 52.000,00 |
| SV | −R$ 13.000,00 |
| CV | −R$ 5.000,00 |
| SPI | 0,7833 |
| CPI | 0,9038 |
| EAC (BAC/CPI) | R$ 110.638,30 |
| EAC (AC + BAC − EV) | R$ 105.000,00 |
| EAC (AC + (BAC − EV)/(CPI × SPI)) | R$ 126.857,40 |
| ETC (com EAC por CPI) | R$ 58.638,30 |
| VAC (com EAC por CPI) | −R$ 10.638,30 |
| TCPI | 1,1042 |

**Armadilha que o teste pega:** a média simples dos percentuais dá 47,5% e EV de R$ 47.500. Esse é o erro do PMO Master. O valor correto, ponderado pelo orçamento de cada tarefa, é R$ 47.000.

**Arredondamento:** índices com 4 casas decimais; valores em reais com 2 casas, arredondados só na exibição. Os cálculos usam precisão total.

## G4 — Saúde calculada

Com os resultados de G3 e os limites padrão da seção 8.1: prazo **vermelho** (SPI 0,78 < 0,90), custo **âmbar** (CPI 0,90 entre 0,90 e 0,95). Saúde geral: **vermelho**.
