## 7. Ferramentas de gestão

Nenhuma ferramenta é uma tela solta: cada uma nasce de algo no projeto e gera algo. O diferencial do Sprezza está nesses vínculos, que a planilha não tem.

### 7.1 Registros de governança (todos os tipos)

| Ferramenta | Campos principais | Nasce de | Gera / alimenta |
| --- | --- | --- | --- |
| Riscos | Categoria, probabilidade 1–5, impacto 1–5, score, estratégia (evitar, mitigar, transferir, aceitar, explorar), plano, gatilho, dono, impacto em custo e prazo, score residual | Planejamento, Retro, qualquer membro | Risco ocorrido vira issue; exposição entra na saúde |
| Issues e impedimentos | Tipo, prioridade, responsável, prazo, impacto, resolução, vínculo (tarefa, item, risco) | Risco ocorrido, Daily, tarefa bloqueada | Ishikawa, CR, lição aprendida |
| Decisões | Contexto, opções consideradas, decisão, justificativa, quem decidiu, data, impacto | CR, gate, Review | Histórico do "por que fizemos assim" |
| Documentos | Arquivo, versão, pasta, vínculo (entrega, gate, decisão, risco), autor | Entregas, gates | Evidência dos gates; nova versão não apaga a anterior |
| Lições aprendidas | Situação, impacto, recomendação, categoria, fase, etiquetas | Retro, issue resolvida, encerramento | Base da empresa, sugerida ao abrir projeto com etiquetas parecidas |
| Partes interessadas | Pessoa ou externo, interesse, influência, estratégia de engajamento | TAP | RACI, aprovações |

### 7.2 Ferramentas do Tradicional

| Ferramenta | Papel no método |
| --- | --- |
| TAP | Gate G1 |
| EAP + dicionário | Escopo e base da baseline |
| RACI | Linhas = entregas da EAP; colunas = pessoas cadastradas; exatamente um "A" por entrega (TRD-03) |
| Change request | Único caminho para mudar a baseline (TRD-05) |
| Termo de aceite e de encerramento | Gates G3 e G4 |

### 7.3 Ferramentas de análise (qualquer tipo, sob demanda)

| Ferramenta | Uso | Resultado |
| --- | --- | --- |
| Ishikawa + 5 Porquês | Causa raiz de uma issue (6M: método, máquina, mão de obra, material, medida, meio ambiente) | Causa confirmada vira ação com responsável e prazo |
| Matriz GUT | Priorizar issues, riscos ou cartões do Quadro Operacional | Ordem por Gravidade × Urgência × Tendência |
| Project Model Canvas | Concepção rápida antes do TAP ou no Simples | Gera o rascunho do TAP |

### 7.4 Regras de vínculo

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| FER-01 | Marcar risco como ocorrido cria uma issue vinculada | Automático | Risco ocorrido gera issue com link para o risco |
| FER-02 | Issue crítica ou repetida (mesma categoria 3 vezes no projeto) sugere Ishikawa | Alerta | Terceira issue da mesma categoria exibe sugestão |
| FER-03 | Causa confirmada no Ishikawa só é fechada com ação, responsável e prazo | Bloqueio | Fechar análise sem ação é recusado |
| FER-04 | CR aprovada ou rejeitada gera registro de Decisão automaticamente | Automático | Aprovar CR cria decisão vinculada |
| FER-05 | Documento nunca é sobrescrito: nova versão mantém as anteriores | Bloqueio | Subir nova versão preserva a anterior para download |
| FER-06 | RACI só usa pessoas cadastradas, nunca nomes em texto | Bloqueio | Campo não aceita texto livre |
| FER-07 | Ao criar projeto, o sistema sugere lições de projetos com mesmo tipo, departamento ou etiquetas | Automático | Projeto novo mostra lições relacionadas |
