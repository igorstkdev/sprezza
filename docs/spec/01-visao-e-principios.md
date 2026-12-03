## 1. Visão e princípios

O Sprezza disputa espaço com a planilha, não com o Jira. Para ganhar, ele precisa ser mais fácil de alimentar que a planilha e entregar o que ela não consegue: previsões calculadas, governança e rastro de auditoria.

### 1.1 Público e proposta

- **Cliente-alvo:** PMO de média empresa, com projetos de vários setores (BIDs logísticos, tecnologia, educação, atacado e varejo, automação).
- **Proposta:** governança e previsibilidade. O sistema responde quatro perguntas: quando termina, quanto vai custar, o que ameaça o projeto e quem está sobrecarregado.

### 1.2 Tipos de trabalho

| Tipo | Para quê | Rigor |
| --- | --- | --- |
| Scrum | Produto complexo, escopo emergente | Scrum Guide 2020 seguido à risca |
| Tradicional | Trabalho sequencial, escopo definido | Ciclo preditivo do Sprezza, baseado no PMBOK |
| Híbrido | Tradicional com pacotes da EAP executados em sprints | Regras do Tradicional + regras do Scrum dentro do pacote |
| Simples | Projeto pequeno: tarefas, responsáveis, prazos, Gantt | Flexível, configurável pelo PMO |
| Quadro Operacional | Demanda contínua de um setor, sem início e fim | Fluxo Kanban, fora dos indicadores de projeto |

### 1.3 Princípios que valem para todo o produto

1. **Método à risca.** No Scrum, no Tradicional e no Híbrido, as regras do método são bloqueios. Ninguém desbloqueia, nem o PMO, nem o administrador. Quem quer flexibilidade escolhe o tipo Simples.
2. **Ações do método não são exceções.** O que o próprio método prevê (cancelar sprint pelo PO, change request, renegociar escopo da sprint com o PO) é uma ação disponível só ao papel que o método define, e sempre registrada.
3. **Corrigir registro não é desviar do processo.** A correção de registro altera um dado errado (data, valor, responsável), nunca avança nem retrocede um estado. Exige motivo e fica auditada (seção 2).
4. **O operador digita pouco, o sistema calcula muito.** Avanço, custo, prazo previsto, caminho crítico e saúde são calculados. Nenhum indicador é digitado.
5. **Toda regra mora no servidor.** O front-end só exibe e coleta dados. Uma regra que existe só na tela não existe.
6. **Toda regra tem número e teste.** Cada regra deste documento tem um código (ex.: `SCR-07`) e vira pelo menos um teste automatizado com o mesmo código.
7. **A política da empresa só endurece.** O PMO pode tornar obrigatório algo opcional (ex.: horas por tarefa), mas não pode afrouxar uma regra de método.

### 1.4 Níveis de aplicação

| Nível | Comportamento |
| --- | --- |
| Bloqueio | A operação é recusada pelo servidor, com mensagem que diz o que falta |
| Ação do método | Permitida só ao papel definido, exige motivo quando o método pede, e é auditada |
| Automático | O sistema executa sozinho, como parte do método (ex.: devolver itens não Feitos ao backlog) |
| Alerta | Permite, sinaliza e conta no Índice de Aderência. Usado só para o que o sistema não consegue controlar (ex.: duração real de uma reunião) |
