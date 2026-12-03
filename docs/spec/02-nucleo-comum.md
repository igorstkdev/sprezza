## 2. Núcleo comum

Todos os tipos de trabalho usam o mesmo núcleo. Pessoas, permissões, alocação e auditoria existem uma vez só, e cada tipo adiciona apenas o seu ciclo de vida e as suas regras.

### 2.1 Entidades do núcleo

| Entidade | Conteúdo principal |
| --- | --- |
| Organização | Nome, política da empresa (seção 2.5), calendário de trabalho e feriados, moeda |
| Pessoa | Cadastro único: nome, e-mail, cargo, departamento, horas por semana, valor/hora vigente (rate card), ativo/inativo |
| Usuário | Login de uma Pessoa: senha com hash, perfil global, último acesso, tema |
| Projeto | Código, nome, tipo, status, patrocinador, gerente, datas, orçamento, objetivos, departamento, programa, portfólio |
| Membro do projeto | Pessoa + projeto + papel no projeto + % de alocação + período |
| Rate card | Valor/hora por cargo ou pessoa, com vigência (de/até) |
| Apontamento de horas | Pessoa, projeto, item de trabalho, data, horas, descrição |
| Ausência | Pessoa, período, motivo (férias, licença). Reduz a capacidade |
| Registro de auditoria | Entidade, id, ação, valores antes/depois, usuário, data e hora, motivo, origem (usuário ou automação) |

### 2.2 Perfis globais e papéis no projeto

- **Perfis globais:** Administrador (configuração técnica, usuários), PMO (política, portfólio, correção de registro), Gestor (cria e gerencia projetos), Colaborador (trabalha nos projetos em que é membro), Leitor (só consulta).
- **Papéis no projeto** dependem do tipo: Scrum tem Product Owner, Scrum Master e Developers. Tradicional tem Patrocinador, Gerente do projeto e Membro da equipe. Simples tem Responsável e Membro.
- A permissão efetiva é a combinação do perfil global com o papel no projeto. Exemplo: um Colaborador que é Product Owner num projeto pode reordenar o Product Backlog daquele projeto, e só dele.

### 2.3 Regras do núcleo

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| NUC-01 | Toda operação de escrita passa por verificação de permissão no servidor | Bloqueio | Chamada à API sem permissão retorna 403 e não grava |
| NUC-02 | Senhas guardadas com hash (argon2id); a API nunca devolve senha ou hash | Bloqueio | Nenhuma resposta da API contém o campo de senha |
| NUC-03 | Dados isolados por organização (Row-Level Security no PostgreSQL) | Bloqueio | Usuário da org A não lê nenhum registro da org B, nem por id direto |
| NUC-04 | Todo INSERT, UPDATE e DELETE grava auditoria com antes/depois | Automático | Alterar qualquer campo gera um registro de auditoria correspondente |
| NUC-05 | O registro de auditoria não pode ser editado nem apagado por nenhum perfil | Bloqueio | UPDATE/DELETE na tabela de auditoria falha até para o administrador |
| NUC-06 | Uma Pessoa não pode ter mais de 100% de alocação somada no mesmo período sem alerta | Alerta | Alocar 60% + 50% sobrepostos gera alerta de sobrecarga |
| NUC-07 | Custo de horas = horas apontadas × valor/hora vigente na data do apontamento | Automático | Mudar o rate card não altera o custo de horas já apontadas antes da nova vigência |
| NUC-08 | Exclusão de projeto, pessoa ou item com histórico é lógica (arquivar), nunca física | Bloqueio | Excluir registro com histórico o marca como arquivado e mantém a auditoria |

### 2.4 Correção de registro

A correção de registro existe para consertar erro de digitação sem quebrar o método.

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| COR-01 | Só o perfil PMO pode corrigir registro | Bloqueio | Gestor ou Colaborador recebem 403 |
| COR-02 | A correção altera apenas campos de dado (datas, valores, textos, responsável), nunca o campo de estado | Bloqueio | Tentar mudar estado via correção é recusado |
| COR-03 | Motivo obrigatório, com no mínimo 15 caracteres | Bloqueio | Correção sem motivo é recusada |
| COR-04 | Registros de itens baselinados mostram a marca "corrigido" com link para a auditoria | Automático | Item corrigido exibe a marca |
| COR-05 | Cada correção conta no Índice de Aderência do projeto | Automático | Índice cai após uma correção |

### 2.5 Política da empresa

O PMO define a política uma vez e todos os projetos a herdam. A política só pode **endurecer** regras, nunca afrouxar as de método. Exemplos de itens de política: apontamento de horas obrigatório, limite de score para risco crítico (padrão 15), dias sem atualização para alerta de tarefa parada (padrão 5), valor de change request que exige aprovação do patrocinador.

### 2.6 Acesso e gestão de usuários

O Administrador controla quem acessa o sistema; o PMO e os gestores controlam o que cada um faz nos projetos. Nenhum acesso existe sem usuário ativo, perfil global e, dentro do projeto, um papel.

**Tela de usuários (Administrador):**

- Criar usuário a partir de uma Pessoa, com senha provisória e troca obrigatória no primeiro acesso.
- Definir e alterar o perfil global (Administrador, PMO, Gestor, Colaborador, Leitor).
- Desativar e reativar. Desativar não apaga histórico: o usuário some das seleções e perde o acesso na hora.
- Redefinir senha e encerrar sessões ativas.
- Ver último acesso, tentativas falhas e histórico de alterações de perfil.

**Matriz de permissões por perfil global:**

| Ação | Admin | PMO | Gestor | Colaborador | Leitor |
| --- | --- | --- | --- | --- | --- |
| Gerenciar usuários e licença | Sim | Não | Não | Não | Não |
| Definir política da empresa e rate cards | Não | Sim | Não | Não | Não |
| Corrigir registro (COR) | Não | Sim | Não | Não | Não |
| Ver portfólio completo | Não | Sim | Só os seus projetos | Não | Conforme concedido |
| Criar projeto | Não | Sim | Sim | Não | Não |
| Trabalhar no projeto | Conforme papel | Conforme papel | Conforme papel | Conforme papel | Somente leitura |
| Ver auditoria | Sim | Sim | Do seu projeto | Não | Não |

O Administrador é um perfil técnico: não enxerga nem altera conteúdo de projetos por padrão. Se precisar atuar num projeto, recebe também um papel nele, como qualquer pessoa.

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| USR-01 | Sempre existe ao menos um Administrador ativo | Bloqueio | Desativar o último Admin é recusado |
| USR-02 | Usuário desativado perde o acesso imediatamente, com sessões encerradas | Automático | Token de usuário desativado retorna 401 na próxima chamada |
| USR-03 | Ninguém altera o próprio perfil global | Bloqueio | Admin tentando mudar o próprio perfil é recusado |
| USR-04 | Toda mudança de perfil, desativação e redefinição de senha é auditada | Automático | Ação gera registro com antes/depois |
| USR-05 | Usuário só vê projetos em que é membro, exceto PMO e Leitor com escopo concedido | Bloqueio | Colaborador não acessa projeto alheio nem por URL direta |
| USR-06 | Um usuário desativado não pode ocupar papel obrigatório (PO, SM, Gerente, Patrocinador) em projeto ativo; o sistema exige substituição antes | Bloqueio | Desativar o único PO de um Scrum ativo é recusado e indica o projeto |
| USR-07 | Senha mínima de 10 caracteres; bloqueio de 15 min após 5 tentativas falhas | Bloqueio | Sexta tentativa em sequência é recusada mesmo com senha certa |
