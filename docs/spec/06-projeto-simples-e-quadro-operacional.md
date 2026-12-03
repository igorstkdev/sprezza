## 6. Projeto Simples e Quadro Operacional

O Simples é a porta de entrada do produto: substitui a planilha de tarefas, responsáveis e prazos e gera o Gantt sozinho. O Quadro Operacional atende a demanda contínua de um setor, que não é projeto.

### 6.1 Projeto Simples

- **Tela principal:** grade editável estilo planilha (digitar, colar do Excel, arrastar para reordenar). Gantt, Kanban e calendário são outras visões dos mesmos dados.
- **Campos da tarefa:** nome, responsável, início, término, status, % (opcional), dependência simples ("depois de"), grupo/fase, observação.
- **Importação:** colar ou subir uma planilha (.xlsx ou .csv), mapear as colunas e criar o projeto.
- **Status configuráveis** pelo PMO; padrão: Não iniciada, Em andamento, Concluída, Cancelada.
- **Ferramentas de gestão** disponíveis e todas opcionais (seção 7).
- **Promoção:** um projeto Simples pode virar Tradicional. As tarefas viram pacotes ou tarefas da EAP e o projeto entra na Iniciação com o TAP pré-preenchido. O caminho inverso não existe.

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| SIM-01 | Término não pode ser anterior ao início | Bloqueio | Salvar com término antes do início é recusado |
| SIM-02 | Tarefa com dependência é empurrada quando a antecessora atrasa | Automático | Atrasar A move B ("depois de A") |
| SIM-03 | Tarefa vencida e não concluída gera alerta ao responsável e ao gestor | Alerta | Tarefa com término ontem gera alerta |
| SIM-04 | O projeto entra no portfólio com saúde calculada por prazo (sem EVM) | Automático | Projeto Simples aparece no painel do PMO |
| SIM-05 | Promoção para Tradicional preserva histórico e auditoria | Automático | Após promover, a auditoria anterior continua acessível |

### 6.2 Quadro Operacional

- Quadro Kanban por setor, sem data de fim e sem baseline. Fica fora dos indicadores de projeto.
- **Colunas** configuráveis, com limite de WIP opcional (quando ligado, é bloqueio).
- **Cartão:** título, solicitante, responsável, prioridade (pode usar matriz GUT), prazo, etiquetas.
- **Métricas:** lead time, cycle time, vazão semanal e idade dos cartões em andamento.
- Um cartão pode virar projeto (Simples ou Tradicional) quando a demanda cresce.
