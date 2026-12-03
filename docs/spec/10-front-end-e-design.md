## 10. Front-end e design

A direção visual escolhida é **Executivo sóbrio**: calmo por padrão, informativo quando precisa. A referência visual é a prancheta 1 do [canvas de direções visuais](https://claude.ai/artifact/HdD4StMzHjPcpSw7TXJZcp). Os tokens abaixo são obrigatórios: nenhuma cor, fonte ou raio fora deles.

Os tokens oficiais, nos dois temas, ficam no [Design System Sprezza](https://claude.ai/artifact/U2xQvjDsciG4nDhfXk7dem). Se houver diferença entre esta seção e o Design System, vale o Design System.

### 10.1 Princípios de interface

1. **Uma resposta por tela.** Cada tela responde a uma pergunta principal; o resto fica um clique abaixo.
2. **Grade primeiro.** Telas de trabalho (tarefas, backlog) são grades editáveis estilo planilha. Gantt, Kanban e calendário são visões dos mesmos dados.
3. **Densidade em dois modos.** Telas de leitura sempre confortáveis; telas de trabalho com seletor Confortável/Compacto.
4. **Cor é significado.** Verde, âmbar e vermelho só para status. O acento só para ação principal e item ativo.
5. **Bloqueio explica o que falta.** Toda recusa do servidor aparece como mensagem clara com a lista do que falta e atalho para resolver. Nunca um erro genérico.
6. **Proibido:** gradientes decorativos, emoji, cartão com borda colorida lateral, sombra pesada, fonte Inter/Roboto/Arial, mais de um acento.

### 10.2 Tokens de cor

| Token | Claro | Escuro |
| --- | --- | --- |
| bg | #F6F7F9 | #0E1116 |
| surface | #FFFFFF | #151A21 |
| surface-sidebar | #FBFBFC | #11151B |
| surface-muted | #EEF1F4 | #1B212A |
| border | #E4E7EC | #262D38 |
| text | #0E1726 | #E6E9EE |
| text-muted | #5B6475 | #98A2B3 |
| accent | #0F5C6E | #4FB3C8 |
| accent-hover | #0A4352 | #73C6D7 |
| accent-soft | #E9EFF1 | #16323A |
| on-accent | #FFFFFF | #0B1418 |
| good / good-soft | #1F7A4D / #E7F4EC | #4CC38A / #14291F |
| warn / warn-soft | #8A4A06 / #FDF1E3 | #F0A54A / #2E2210 |
| critical / critical-soft | #B42318 / #FDECEA | #F26D63 / #33181A |

Todo par texto/fundo precisa de contraste mínimo 4,5:1 (WCAG AA). Temas: Claro, Escuro e Sistema (segue `prefers-color-scheme`). Tokens implementados como variáveis CSS.

### 10.3 Tipografia, espaço e forma

- **Fontes:** Geist (400, 500, 600) para texto; Geist Mono para números em indicadores e tabelas (algarismos tabulares).
- **Escala (px):** 12 legenda · 13 rótulo · 14 corpo · 15 título de cartão · 18 subtítulo · 22 título de seção · 28 título de página · 26 número de indicador.
- **Espaçamento:** base 4 px; usar 4, 8, 12, 16, 20, 24, 32, 40, 48.
- **Raios:** 6 px (chip, etiqueta) · 9 px (botão, campo) · 12 px (cartão, modal) · 999 px (pílula de status).
- **Bordas:** 1 px; sombra só em elementos flutuantes (menu, modal, toast).

### 10.4 Movimento

| Uso | Duração | Curva |
| --- | --- | --- |
| Hover, foco, toggle | 150 ms | ease-out |
| Mudança de estado, card entrando em coluna | 200 ms | cubic-bezier(0.2, 0, 0, 1) |
| Painel lateral, modal | 250 ms | cubic-bezier(0.2, 0, 0, 1) |
| Gráfico desenhando na primeira carga | 400 ms | ease-out |

Nada de animação que atrase o trabalho. Com `prefers-reduced-motion`, todas as transições viram troca instantânea.

### 10.5 Componentes obrigatórios

Botão (primário, secundário, fantasma, perigo) · campo, seleção, data, combobox de pessoa · pílula de status · cartão de indicador · stepper de fases e de eventos da sprint · grade editável (confortável/compacta) · Gantt com dependências, caminho crítico e baseline sobreposta · quadro Kanban · gráficos (curva S, burndown, burnup) · **modal de justificativa** (motivo obrigatório, usado em correção, cancelamento, CR) · **painel de bloqueio** (lista do que falta) · toast · menu lateral · seletor de tema.

### 10.6 Stack

React + TypeScript + Vite · Tailwind CSS com os tokens acima · Radix UI (via shadcn/ui, totalmente re-estilizado) · Motion para animações · TanStack Table e TanStack Query · Recharts para gráficos · Gantt próprio em SVG (os cálculos de CPM vêm do servidor) · ícones Lucide.

### 10.7 Skills para o Claude Code

- **frontend-design** (oficial da Anthropic): orientação de design que evita a estética genérica de IA. Instalar no projeto com `npx skills add anthropics/skills --skill frontend-design --agent claude-code` ([fonte](https://claudeskills.info/skill/frontend-design/)).
- **webapp-testing** (repositório anthropics/skills): para o Claude Code abrir as telas com Playwright e conferir o resultado. Confirmar o nome no repositório antes de instalar.
- Os tokens desta seção têm prioridade sobre qualquer sugestão da skill.
