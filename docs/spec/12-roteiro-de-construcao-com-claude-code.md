## 12. Roteiro de construção com Claude Code

O Claude Code implementa esta especificação em fatias verticais. Uma fatia só termina quando todos os testes das regras dela passam. O Opus planeja e escreve as regras de negócio; tarefas mecânicas vão para modelos mais baratos via subagentes.

### 12.1 Ordem das fatias

| # | Fatia | Regras cobertas | Pronta quando |
| --- | --- | --- | --- |
| 1 | Fundação: monorepo, banco, migrações, RLS, login, perfis, auditoria, tokens de design, layout base | NUC-01 a 08, COR-01 a 05 | Login funciona, org B não vê org A, toda escrita audita |
| 2 | Pessoas, rate card, alocação, apontamento de horas | NUC-06, NUC-07 | Custo de horas respeita vigência; sobrecarga alerta |
| 3 | Projeto Simples: grade, Gantt, importação de planilha | SIM-01 a 05 | Planilha importada vira projeto com Gantt |
| 4 | Tradicional I: TAP, EAP, dicionário, cronograma, CPM | TRD-01, 07, 08 | Caminho crítico correto em projeto de teste conhecido |
| 5 | Tradicional II: baseline, CR, avanço, EVM, snapshots, encerramento | TRD-02 a 06, 09 a 18 | EVM confere com planilha de referência |
| 6 | Scrum: papéis, backlog, DoD, sprint, eventos em sequência | SCR-01 a 21 | Fluxo completo de 2 sprints passa sem atalho possível |
| 7 | Híbrido | HIB-01 a 06 | Pacote ágil alimenta o EV do projeto |
| 8 | Ferramentas de gestão e vínculos | FER-01 a 07 | Risco ocorrido → issue → Ishikawa → ação → lição |
| 9 | Saúde, alertas, painel do PMO, Índice de Aderência | Seção 8 | Painel responde as quatro perguntas |
| 10 | Notificações e automações da v1 | AUT-01 a 05 | Notificações da seção 9.2 chegam |
| 11 | Quadro Operacional | Seção 6.2 | Lead time e cycle time calculados |
| 12 | Instalador, backup, atualização, licença | Seção 11.2 | Instalação limpa numa máquina Windows nova |

### 12.2 Como cada fatia é feita

1. Nova sessão (`/clear`). O Claude Code lê o `CLAUDE.md` e **apenas** o arquivo da especificação daquela fatia.
2. Modo de planejamento: o Opus propõe o plano da fatia; você aprova.
3. Primeiro os testes das regras (com o código da regra no nome do teste), depois o código.
4. Subagente de testes roda a suíte e devolve só as falhas.
5. Subagente revisor confere o código contra a especificação da fatia.
6. Commit da fatia e atualização do `docs/progresso.md`. Fim da sessão.

### 12.3 Economia de contexto

- **Especificação fatiada no repositório:** exportar este documento para `docs/spec/` com um arquivo por seção (`03-scrum.md`, `04-tradicional.md`…). Cada sessão carrega só o que precisa.
- **`CLAUDE.md` curto** (até \~150 linhas): princípios da seção 1, stack, comandos, estrutura de pastas, convenções e o mapa de onde está cada coisa. Detalhe fica nos arquivos de `docs/spec/`.
- **`/clear` entre fatias**, nunca uma sessão única para o projeto todo. O estado passa de uma sessão para outra pelo `docs/progresso.md` e pelo histórico do git.
- **`/compact` no meio de uma fatia longa**, com foco: por exemplo, `/compact manter decisões da fatia 5 e testes pendentes`.
- **Saídas verbosas em subagentes:** rodar testes, ler logs e fazer buscas amplas consome muito contexto. Cada subagente roda na própria janela e devolve só um resumo ([documentação](https://code.claude.com/docs/en/sub-agents)).

### 12.4 Delegação para modelos mais baratos

Subagentes ficam em `.claude/agents/`, versionados no projeto. O campo `model` aceita os aliases `sonnet`, `opus`, `haiku` ou o ID completo do modelo.

| Subagente | Modelo | Para quê |
| --- | --- | --- |
| `test-runner` | haiku | Rodar testes e lint; devolver só falhas com arquivo e linha |
| `explorer` | haiku | Localizar arquivos, símbolos e usos no código |
| `migration-writer` | sonnet | Escrever migrações e seeds a partir do modelo de dados aprovado |
| `ui-builder` | sonnet | Montar telas com os componentes e tokens já existentes (com a skill frontend-design) |
| `spec-reviewer` | sonnet | Conferir uma fatia contra a especificação e listar regras sem teste |
| Sessão principal | opus | Planejar fatias, regras de negócio, máquinas de estado, CPM, EVM, segurança |

Exemplo de arquivo `.claude/agents/test-runner.md`:

```markdown
---
name: test-runner
description: Roda a suíte de testes e o lint. Use após qualquer mudança de código.
tools: Bash, Read, Grep
model: haiku
---

Rode `pnpm test` e `pnpm lint`. Devolva apenas as falhas: código da regra
(ex.: SCR-07), arquivo, linha e a mensagem. Se tudo passar, responda "OK".
Não tente corrigir nada.
```

Regra para o `CLAUDE.md`: "Delegue a `test-runner` toda execução de testes e a `explorer` toda busca ampla. Nunca cole saída completa de testes no contexto principal."

### 12.5 Pendências antes da fatia 1

- [x] Design System completo do Executivo sóbrio (tokens nos dois temas, componentes da seção 10.5) e telas-chave nos dois temas.
- [x] Modelo de dados detalhado (tabelas, campos, tipos, índices) a partir das seções 2 a 8.
- [x] Revisão desta especificação pelo Igor, seção a seção.
- [x] Planilha de referência de EVM e um projeto de teste de CPM com resultado conhecido.
