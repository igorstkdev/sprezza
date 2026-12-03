# Como começar o Sprezza no Claude Code

1. Crie a pasta do projeto e copie para dentro todo o conteúdo deste pacote (inclusive a pasta oculta `.claude`).
2. No documento "Sprezza — Especificação Funcional v1", exporte em Markdown as abas:
   - "Modelo de dados" → salve como `docs/spec/13-modelo-de-dados.md`
   - "Gabaritos de teste" → salve como `docs/spec/14-gabaritos-de-teste.md`
3. No terminal, dentro da pasta: `git init` e depois `claude`.
4. Instale a skill de design no projeto:
   `npx skills add anthropics/skills --skill frontend-design --agent claude-code`
5. Primeira mensagem para o Claude Code:
   > Leia o CLAUDE.md e o docs/progresso.md. Vamos iniciar a fatia 1 (Fundação). Leia docs/spec/01, 02, 11 e 12 e o 13-modelo-de-dados (seções Convenções e Núcleo). Entre em modo de planejamento e me proponha o plano da fatia antes de escrever código.
6. Ao fim de cada fatia: confira o `docs/progresso.md`, faça o commit e use `/clear` antes da próxima.
