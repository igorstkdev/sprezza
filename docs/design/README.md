# Sprezza

> **Identidade v2 (14/12/2026, pedido do Igor).** A direção "Executivo sóbrio" foi substituída pela identidade da logo nova (`docs/design/logo/`): menu lateral no marinho `#161A36`, esmeralda `#10B981` como cor da marca (barras de avanço, item ativo), `accent` esmeralda escuro para ação e foco, uma cor por tipo de trabalho (`type-simple`, `type-traditional`, `type-hybrid`, `type-scrum`, `type-ops`) e a barra em pílula da logo como linha do tempo dos painéis de projeto. Tema por ícones (sol, lua, monitor). Onde este texto contradiz `tokens.json` v2, vale o `tokens.json`. As regras abaixo continuam valendo no resto (bloqueio explica o que falta, tom de voz, movimento).

Calmo por padrão, informativo quando precisa. Este é o sistema de design do Sprezza, software de gestão de projetos para PMOs com foco em governança e previsibilidade. Direção visual: **Executivo sóbrio**. Os tokens daqui são obrigatórios: nenhuma cor, fonte, raio ou espaçamento fora deles.

Referência visual: prancheta "1 · Executivo sóbrio" do canvas de direções. Regras funcionais: *Sprezza — Especificação Funcional v1*, seção 10.

## Princípios

1. **Uma resposta por tela.** Cada tela responde a uma pergunta principal (quando termina, quanto custa, o que ameaça, quem está sobrecarregado). O resto fica um clique abaixo.
2. **Cor é significado.** `good`, `warn` e `critical` só para status. `accent` só para a ação principal, o item ativo e o foco. Um único acento no produto.
3. **Superfície por camadas, não por sombra.** `surface` sobre `bg`, com borda `border` de 1 px. `shadow-float` só em menu suspenso, modal e toast.
4. **Grade primeiro.** Telas de trabalho são grades editáveis; Gantt, Kanban e calendário são visões dos mesmos dados.
5. **Dois modos de densidade.** Leitura sempre confortável. Trabalho com Confortável/Compacto.
6. **Bloqueio explica o que falta.** Toda recusa aparece no painel de bloqueio (`critical-soft` + `critical`) com a lista do que falta e um atalho para resolver.

## Tom de voz

Português do Brasil, frases curtas, verbo no início das ações ("Registrar avanço", "Solicitar mudança"). Indicadores dizem o que significam: "6% abaixo do planejado", não só "0,94". Mensagens de bloqueio dizem o que falta, nunca "Erro".

## Tipografia

- **Geist** (Google Fonts) para todo o texto, pesos 400, 500 e 600.
- **Geist Mono** para números em indicadores e tabelas (`kpi`, `table-number`), com algarismos tabulares.
- Hierarquia por peso e tamanho, não por cor. Títulos em `text`; metadados em `text-muted`.
- Proibido: Inter, Roboto, Arial, títulos em caixa alta, mais de três pesos.

## Cor

- Página: `bg`. Cartões e tabelas: `surface` com `border`. Menu lateral: `surface-sidebar`.
- Texto: `text` e `text-muted`; ambos passam 4,5:1 sobre `bg` e `surface` nos dois temas.
- Pílulas de status: fundo `*-soft`, texto na cor cheia (`warn` sobre `warn-soft`).
- Gráficos: planejado em `chart-planned` tracejado, agregado em `accent`, custo real em `chart-cost`.
- Temas: Claro, Escuro e Sistema (segue `prefers-color-scheme`). O escuro usa camadas (`bg` < `surface` < `surface-muted`), nunca preto puro.

## Espaço e forma

Base de 4 px (`space-1` … `space-12`). Raios: `radius-sm` (chips), `radius-md` (botões, campos), `radius-lg` (cartões, modais), `radius-pill` (status). Bordas sempre de 1 px.

## Movimento

| Uso | Duração | Curva |
| --- | --- | --- |
| Hover, foco, toggle | 150 ms | ease-out |
| Mudança de estado, cartão entrando em coluna | 200 ms | cubic-bezier(0.2, 0, 0, 1) |
| Painel lateral, modal | 250 ms | cubic-bezier(0.2, 0, 0, 1) |
| Gráfico na primeira carga | 400 ms | ease-out |

Com `prefers-reduced-motion`, toda transição vira troca instantânea. Nada de animação que atrase o trabalho.

## Iconografia

Lucide, traço de 1,5 px, tamanhos 16 e 20 px, na cor do texto ao lado. Ícone nunca substitui rótulo em ação principal. Sem emoji.

## Componentes previstos

**Com prévia neste sistema (namespace `Sprezza`):** Button, StatusPill, KpiCard, Stepper, TextField, JustificationDialog, BlockedPanel, Toast, DataGrid, ThemeSwitch. Os estilos estão em `components/bundle.css` e usam só os tokens.

**Ainda a desenhar, construídos direto no produto a partir destes tokens:** seleção, data e combobox de pessoa (Radix), Gantt com dependências, caminho crítico e baseline, quadro Kanban, gráficos (curva S, burndown, burnup) e menu lateral.

## Proibido

Gradientes decorativos, emoji, cartão com borda colorida lateral, sombra pesada, mais de um acento, cor de status usada como decoração.
