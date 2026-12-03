## 11. Requisitos não funcionais

O Sprezza é uma aplicação web instalada num servidor da rede do cliente, acessada pelo navegador, no mesmo modelo do Quote. O mesmo código deve poder rodar hospedado na nuvem no futuro, sem reescrita.

### 11.1 Arquitetura

- **Back-end:** Node.js + TypeScript (Fastify), com camada de serviço onde moram todas as regras e máquinas de estado. Tipos compartilhados com o front-end num pacote comum.
- **Banco:** PostgreSQL 16 ou superior. Migrações versionadas (Drizzle). Row-Level Security por organização. Auditoria por trigger genérico.
- **Estrutura:** monorepo com `apps/api`, `apps/web` e `packages/shared` (tipos, validações com Zod, códigos de regra).
- **Multiorganização desde o início:** toda tabela tem `org_id`, mesmo que a instalação local tenha uma org só. É isso que permite a versão hospedada depois.

### 11.2 Instalação e operação

- **Instalador para Windows** que instala PostgreSQL e API como serviços, com assistente: porta, pasta de dados, usuário administrador inicial (troca de senha obrigatória no primeiro acesso).
- **Backup automático** diário com `pg_dump`, retenção configurável (padrão 30 dias) e restauração pela tela de administração.
- **Atualização** por pacote novo que aplica as migrações e faz backup antes.
- **Licença** por organização e número de usuários ativos, validada localmente.

### 11.3 Segurança

- Senhas com argon2id; sessão por token httpOnly; bloqueio após 5 tentativas falhas por 15 minutos.
- HTTPS na rede local com certificado gerado na instalação.
- Nenhuma regra de negócio ou permissão apenas no front-end (NUC-01).
- Logs de acesso e de erro separados da auditoria funcional.

### 11.4 Importação e exportação

- Importar tarefas de .xlsx e .csv com mapeamento de colunas (projeto Simples e EAP do Tradicional).
- Exportar grades para .xlsx; status report, TAP, termo de encerramento e relatório de EVM para PDF.

### 11.5 Desempenho e compatibilidade

- Telas principais abrem em até 1 segundo com 50 projetos ativos e 5.000 tarefas na rede local.
- Recálculo de CPM em até 500 ms para projeto de 1.000 tarefas.
- Navegadores: Chrome, Edge e Firefox atuais. Layout utilizável a partir de 1280 px; consulta em celular para painel e minhas tarefas.
- Idioma inicial: português do Brasil, com textos centralizados para tradução futura.
