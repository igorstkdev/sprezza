# Sprezza

Software de gestão de projetos para PMOs de médias empresas, com foco em **governança e previsibilidade**. Tipos de trabalho: Scrum (Scrum Guide 2020 à risca), Tradicional (ciclo preditivo baseado no PMBOK), Híbrido, Simples e Quadro Operacional. Instalação local (servidor na rede do cliente, acesso pelo navegador). Idioma do produto: português do Brasil.

## Fonte de verdade

- Especificação: `docs/spec/` — um arquivo por seção. Índice em `docs/spec/README.md`.
- Modelo de dados: `docs/spec/13-modelo-de-dados.md`.
- Gabaritos de teste (resposta conhecida): `docs/spec/fixtures/*.json` e `docs/spec/14-gabaritos-de-teste.md`.
- Design: `docs/design/` (`tokens.json`, `README.md`, `componentes-referencia.css`).
- Progresso: `docs/progresso.md` — leia no início de toda sessão e atualize no fim.

**Nunca invente regra.** Se a especificação não cobre um caso, pare e pergunte ao Igor. Não "preencha a lacuna" com a solução mais simples.

## Princípios inegociáveis

1. **Método à risca.** No Scrum, Tradicional e Híbrido, regra de método é bloqueio no servidor. Ninguém desbloqueia — nem PMO, nem admin. Flexibilidade só no tipo Simples.
2. **Ação do método ≠ exceção.** Cancelar sprint (só PO), change request, renegociar escopo da sprint com o PO: ações disponíveis só ao papel definido, sempre auditadas.
3. **Correção de registro** (só PMO) altera dados, nunca estado. Motivo obrigatório ≥ 15 caracteres. Auditada.
4. **Indicador nunca é digitado.** Avanço, custo, CPM, EVM e saúde são calculados no servidor.
5. **Toda regra mora no servidor.** O front-end só exibe e coleta. Permissão checada em toda escrita.
6. **Toda regra tem código e teste.** Códigos: `NUC`, `COR`, `USR`, `SCR`, `TRD`, `HIB`, `SIM`, `FER`, `AUT`, `OPS`, `INS`, `GRP` (empresas do grupo), `CFG` (configuração do ambiente). O nome do teste começa pelo código: `test("SCR-12 Retro não abre sem Review", ...)`.
7. **Recusa explica o que falta.** Erro de regra retorna `{ code: "SCR-12", message, missing: string[] }` e a UI mostra o `BlockedPanel`.

## Stack

- Monorepo pnpm: `apps/api` (Node.js + TypeScript + Fastify), `apps/web` (React + TypeScript + Vite), `packages/shared` (tipos, enums, schemas Zod, códigos de regra).
- Banco: PostgreSQL 16+, migrações Drizzle, Row-Level Security por `org_id`, auditoria por trigger genérico em `audit_log` (append-only).
- Web: Tailwind com os tokens de `docs/design/tokens.json` como variáveis CSS · Radix (via shadcn/ui, **totalmente re-estilizado**) · Motion · TanStack Table e Query · Recharts · Gantt próprio em SVG · ícones Lucide.
- Testes: Vitest (unidade e regra), testes de API contra Postgres real (Testcontainers ou banco de teste local), Playwright para fluxos.

## Comandos

Rodar no PowerShell (no Git Bash o `pnpm.cmd` não é encontrado). Docker Desktop aberto.

- `pnpm install`
- `pnpm db:up` — Postgres 16 em Docker (`localhost:55432`; a 5433 é de um Postgres nativo da máquina)
- `pnpm db:migrate` · `pnpm db:seed` — seed local: usuários `admin`, `pmo`, `gestor`, `colab`, `leitor` (org Alfa) e `admin.beta`, `pmo.beta`; senha de teste em `apps/api/src/db/seed-cli.ts`
- `pnpm dev` — API (`:3401`; a 3333 é de outro app) + web (`:5173`, proxy `/api`)
- `pnpm test` — todos os testes (sobe Postgres via Testcontainers) · `pnpm test -- SCR` — só o arquivo `SCR.rules.test.ts`
- `pnpm test:e2e` — fluxos no navegador (Playwright com o Edge instalado); recria o banco `sprezza_e2e`, sobe API `:3402` e web `:5174`
- `pnpm lint` · `pnpm typecheck`
- `pnpm db:generate` — nova migração Drizzle a partir de `apps/api/src/db/schema.ts`; RLS, triggers e grants vão em migração `--custom`
- `pnpm --filter @sprezza/web tokens` — regenera os CSS de tokens a partir de `docs/design/tokens.json`
- `pnpm build` — web (vite) e API (esbuild, `apps/api/dist`) · `pnpm build:installer` — `installer/out/Sprezza-Setup-<versão>.exe` (Inno Setup 7 e dependências em `A:\Ferramentas`; ver `installer/build.ps1`)
- Licença: `pnpm exec tsx scripts/license/sign.ts --key <privada.pem> --org-name ... --max-users N --valid-until AAAA-MM-DD`. Dev e testes usam a chave de `apps/api/dev-license/` (o pacote de produção não aceita). Testes de backup usam o PostgreSQL 16 em `PG_BIN_DIR` (padrão `A:\Ferramentas\sprezza-installer-deps\pg16\pgsql\bin`)

## Convenções de código

- Tabelas e colunas em inglês, `snake_case`; textos de interface em português, centralizados em `apps/web/src/i18n/pt-BR.ts`.
- Colunas padrão em toda tabela de negócio: `id uuid v7`, `org_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `archived_at`. Exclusão é lógica.
- Estado muda **só** por função de serviço de transição (`sprintService.startReview(...)`), nunca por UPDATE genérico.
- Valores em BRL `numeric(14,2)`; cálculo em precisão total, arredondar só na exibição.
- Datas de negócio em `date`; instantes em `timestamptz`.
- Campos personalizados em `custom_fields jsonb`, validados no servidor contra `custom_field_def`.

## Design — regras para qualquer tela

- Identidade v2 (pedido do Igor, 14/12/2026): logo em `docs/design/logo/` e `apps/web/public/brand/`. Use só os tokens de `docs/design/tokens.json` (v2); nenhuma cor, fonte ou raio fora deles. O Tailwind só conhece as cores dos tokens: `text-white` não existe, use `on-ink`/`on-selected`.
- Menu lateral marinho (`surface-sidebar`), esmeralda da marca (`brand`) em barras e marcador ativo, `accent` para ação e foco. Cada tipo de trabalho tem a sua cor (`type-*`, via `components/brand.tsx`). Verde/âmbar/vermelho só para status.
- Fontes Geist (texto e títulos, até 700) e Geist Mono (números). Proibido Inter, Roboto, Arial.
- Projetos aparecem como painéis (`ProjectPanel`) com a barra em pílula da logo como linha do tempo; telas de detalhe têm `BackButton`.
- Sem gradientes decorativos, emoji, cartão com borda colorida lateral. Sombra só `shadow-float` (flutuantes) e `shadow-lift` (painel sob o ponteiro).
- Temas claro, escuro e sistema (menu suspenso no cabeçalho). Densidade Compacta padrão nas telas de trabalho.
- Perfil global `owner` (Proprietário) tem tudo: no servidor use `isPmo`/`isAdmin`/`pmoOn` (`lib/auth-context.ts`, `project-service.ts`), nunca `role === "pmo"`. PMO de empresa (`companyScope`) só exerce poder de PMO nos projetos que vê.
- Telas de administração do ambiente são abas de `SettingsShell` (Configurações); dentro dela o `PageHeader` vira h2.
- Movimento: 150 ms (hover), 200 ms (estado), 250 ms (painel/modal), curva `cubic-bezier(0.2,0,0,1)`; respeitar `prefers-reduced-motion`.
- Usar a skill `frontend-design` em trabalho de interface; os tokens acima vencem qualquer sugestão dela.

## Como trabalhar (uma fatia por sessão)

1. Ler `docs/progresso.md` e **apenas** os arquivos de `docs/spec/` da fatia atual (tabela em `12-roteiro-de-construcao-com-claude-code.md`).
2. Entrar em modo de planejamento, propor o plano da fatia e esperar aprovação do Igor.
3. Escrever primeiro os testes das regras da fatia (com o código no nome), depois o código.
4. Delegar execução de testes ao `test-runner`; corrigir até passar.
5. Pedir ao `spec-reviewer` a conferência da fatia contra a especificação.
6. Commit da fatia; atualizar `docs/progresso.md` (o que foi feito, regras cobertas, pendências, decisões tomadas com o Igor).
7. Encerrar. A próxima fatia começa em sessão nova (`/clear`).

## Economia de contexto e delegação

- **Sempre** delegue: execução de testes/lint → `test-runner`; buscas amplas no código → `explorer`. Nunca cole saída completa de testes ou logs no contexto principal.
- Migrações e seeds a partir do modelo aprovado → `migration-writer`.
- Telas a partir de componentes e tokens existentes → `ui-builder`.
- Regras de negócio, máquinas de estado, CPM, EVM, permissões e segurança ficam na sessão principal (Opus).
- Leia arquivos por partes quando grandes; não reabra o que já está no contexto.
- Em fatia longa, use `/compact` com foco: `/compact manter plano da fatia N, decisões e testes pendentes`.

## Nunca

- Regra de negócio ou permissão só no front-end.
- Senha em texto, ou campo de senha/hash em qualquer resposta da API.
- `UPDATE`/`DELETE` em `audit_log`, `evm_snapshot` ou `baseline_item` aprovada.
- Indicador calculado gravado a partir de valor digitado pelo usuário.
- Média simples de percentuais para EV (ver gabarito G3).
- Mudar `docs/spec/` sem pedido explícito do Igor.
