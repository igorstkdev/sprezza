## 5. Híbrido

O Híbrido é um projeto Tradicional em que um ou mais pacotes de trabalho da EAP são executados em sprints. O projeto segue todas as regras TRD; dentro do pacote ágil valem todas as regras SCR.

- O pacote ágil tem seu próprio Product Backlog, Product Owner, Scrum Master, DoD e sprints.
- Na baseline, o pacote entra com datas, custo e horas como qualquer outro pacote. O que muda é a forma de medir o avanço.
- O EVM do projeto inclui o pacote: o avanço do pacote vem dos itens Feitos ponderados pela estimativa.

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| HIB-01 | Apenas pacotes de trabalho (folhas da EAP) podem ser marcados como execução ágil, e isso é definido antes do G2 | Bloqueio | Marcar uma fase ou entrega como ágil é recusado; mudar após o G2 exige CR |
| HIB-02 | O pacote ágil precisa de PO, SM e DoD antes da primeira sprint | Bloqueio | Iniciar sprint sem PO no pacote é recusado |
| HIB-03 | Avanço do pacote = estimativa dos itens Feitos ÷ estimativa total do backlog do pacote | Automático | Concluir itens altera o % do pacote e o EV do projeto |
| HIB-04 | Sprint cuja data de término ultrapassa a data planejada do pacote gera alerta e sugere CR | Alerta | Sprint além do pacote exibe alerta com atalho para CR |
| HIB-05 | O pacote só é aceito com o backlog do pacote concluído ou com os itens restantes descartados pelo PO | Bloqueio | Aceitar pacote com item ativo é recusado |
| HIB-06 | Itens do pacote não recebem datas planejadas individuais nem entram no CPM; o pacote entra como bloco | Automático | O caminho crítico considera o pacote inteiro |
