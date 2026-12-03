## 4. Projeto Tradicional

O Tradicional segue o ciclo preditivo do Sprezza, fundamentado no PMBOK (8ª edição). Como o PMBOK não é prescritivo, o ciclo abaixo é a definição oficial do produto e é seguido à risca.

### 4.1 Ciclo e gates

1. **Iniciação.** Entrada: projeto criado. Saída (gate G1): TAP aprovado pelo patrocinador.
2. **Planejamento.** Saída (gate G2): baseline aprovada pelo patrocinador. Exige EAP completa, cronograma, orçamento, riscos revisados e RACI das entregas.
3. **Execução e controle.** Apontamento de horas, avanço, EVM e mudanças só por change request. Saída (gate G3): todas as entregas aceitas ou canceladas formalmente.
4. **Encerramento.** Saída (gate G4): lições aprendidas registradas, riscos e issues fechados ou transferidos, termo de encerramento aprovado.

Gates só avançam. Voltar de fase não existe: um replanejamento grande é uma change request que gera nova versão de baseline.

### 4.2 TAP (Termo de Abertura)

Campos obrigatórios: objetivo, justificativa, patrocinador, gerente, escopo macro, fora de escopo, premissas, restrições, marcos principais, orçamento estimado, partes interessadas principais, critérios de sucesso.

### 4.3 EAP e cronograma

- A EAP é uma árvore: Fase → Entrega → Pacote de trabalho. Tarefas só existem dentro de um pacote de trabalho (folha da EAP).
- Cada pacote tem dicionário: descrição, responsável, critério de aceite, custo e horas planejadas.
- Dependências entre tarefas e marcos: TI (término-início), II, TT e IT, com defasagem (lag) positiva ou negativa, em dias úteis do calendário da organização.
- O caminho crítico é calculado no servidor (método CPM: passagem de ida, de volta e folga total) a cada mudança de data, duração ou dependência.

### 4.4 Baseline e change request

- A baseline é uma fotografia versionada do escopo, das datas e do custo de cada tarefa e pacote. A v1 nasce no gate G2.
- Depois do G2, nada da baseline muda diretamente. Toda mudança de escopo, prazo ou custo planejado passa por change request (CR).
- A CR registra: descrição, justificativa, solicitante, impacto calculado em prazo (pelo CPM) e custo, alternativas, decisão, aprovador e data. Aprovada, gera nova versão de baseline; a anterior fica preservada para comparação.

### 4.5 Avanço e EVM

O avanço físico é ponderado pelo valor planejado de cada tarefa, nunca uma média simples. As fórmulas, calculadas por período e guardadas em snapshot semanal:

```latex
EV = \sum (PV_{tarefa} \cdot \%concluído) \qquad SPI = EV / PV \qquad CPI = EV / AC
```

```latex
EAC = BAC / CPI \qquad ETC = EAC - AC \qquad VAC = BAC - EAC \qquad TCPI = (BAC - EV) / (BAC - AC)
```

- PV vem da distribuição no tempo da baseline vigente (curva S planejada), não de uma reta.
- AC = custo das horas apontadas (NUC-07) + despesas lançadas.
- O snapshot semanal é imutável; a curva S histórica é desenhada a partir dele.
- O término previsto vem do CPM com as datas reais e o avanço atual.

### 4.6 Regras

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| TRD-01 | Planejamento só abre com TAP completo e aprovado pelo patrocinador | Bloqueio | Avançar sem TAP aprovado é recusado |
| TRD-02 | Baseline só aprova com todo pacote tendo responsável, datas, custo, horas e critério de aceite | Bloqueio | Aprovar com pacote incompleto é recusado e lista os pacotes |
| TRD-03 | Baseline só aprova com riscos revisados e RACI com exatamente um "A" por entrega | Bloqueio | Entrega sem "A" ou com dois bloqueia a aprovação |
| TRD-04 | Execução só abre com baseline aprovada | Bloqueio | Apontar avanço em tarefa antes do G2 é recusado |
| TRD-05 | Após o G2, escopo, datas planejadas e custo planejado só mudam por CR aprovada | Bloqueio | Editar data planejada direto é recusado |
| TRD-06 | CR acima do valor definido na política exige aprovação do patrocinador | Bloqueio | Gerente aprovando CR acima do limite recebe 403 |
| TRD-07 | Datas respeitam dependências; o caminho crítico é recalculado a cada mudança | Automático | Atrasar tarefa crítica empurra sucessoras e o término previsto |
| TRD-08 | Dependência circular é recusada | Bloqueio | Criar A→B→A é recusado |
| TRD-09 | Avanço > 0% exige início real; 100% exige término real | Bloqueio | Lançar 30% sem início real é recusado |
| TRD-10 | Pacote só é concluído com todas as tarefas concluídas e aceite da entrega registrado | Bloqueio | Concluir pacote com tarefa aberta é recusado |
| TRD-11 | Tarefa concluída não reabre; retrabalho vira nova tarefa vinculada | Bloqueio | Reabrir tarefa concluída é recusado |
| TRD-12 | Risco com score ≥ limite da política precisa de dono e plano de resposta | Bloqueio | Salvar risco 4×4 sem plano é recusado |
| TRD-13 | Issue crítica precisa de responsável e prazo | Bloqueio | Salvar issue crítica sem prazo é recusado |
| TRD-14 | Encerramento só abre com todas as entregas aceitas ou canceladas por CR | Bloqueio | Avançar com entrega pendente é recusado |
| TRD-15 | Projeto só encerra com lições aprendidas, riscos/issues fechados ou transferidos e termo aprovado | Bloqueio | Encerrar sem lição registrada é recusado |
| TRD-16 | Snapshot de EVM gerado toda semana e imutável | Automático | Snapshot existe para cada semana de execução e não aceita edição |
| TRD-17 | Tarefa em andamento sem atualização há mais dias que o limite da política | Alerta | Tarefa parada há 6 dias com limite 5 gera alerta |
| TRD-18 | Horas só podem ser apontadas em tarefa em andamento e por membro do projeto | Bloqueio | Apontar em tarefa não iniciada é recusado |
