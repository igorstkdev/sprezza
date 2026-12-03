## 9. Automações

Automação trabalha em volta do método, nunca no lugar dele. Ela avisa, lembra, cria, preenche e calcula. Ela não decide, não aprova e não avança um estado que o método atribui a um papel.

### 9.1 Camadas

| Camada | O que é | Configurável | Versão |
| --- | --- | --- | --- |
| 1. Automações do método | As regras "Automático" deste documento (SCR-15, TRD-07, FER-01…) | Não | v1 |
| 2. Notificações e lembretes | Avisos por e-mail e dentro do sistema, com antecedência e destinatário | Sim, por projeto e por usuário | v1 |
| 3. Automações personalizadas | "Quando X, faça Y" | Sim | v2 |

### 9.2 Notificações da v1

- Tarefa ou item atribuído a mim; prazo em X dias; tarefa vencida.
- Fim da sprint em 2 dias com itens do Sprint Goal em risco.
- Review aguardando registro na data de término da sprint.
- CR aguardando minha aprovação; gate aguardando aprovação do patrocinador.
- Risco que virou crítico; issue crítica vencida.
- Status report semanal do projeto para o patrocinador (gerado a partir dos indicadores, sem texto inventado).

### 9.3 Regras

| Código | Regra | Nível | Teste |
| --- | --- | --- | --- |
| AUT-01 | Toda automação executa sob o mesmo motor de regras e permissões do usuário que a configurou | Bloqueio | Automação que tenta abrir Retro sem Review é recusada |
| AUT-02 | Na camada 3, Scrum, Tradicional e Híbrido só aceitam ações que não mudam estado do método (notificar, criar tarefa, atribuir, etiquetar) | Bloqueio | Configurar "mover para Feito" num projeto Scrum é recusado |
| AUT-03 | Toda ação de automação grava auditoria com origem "automação X, configurada por Fulano" | Automático | Registro de auditoria identifica a automação |
| AUT-04 | Cadeia de automações limitada a 3 níveis; ciclo detectado é interrompido e gera alerta ao PMO | Bloqueio | A dispara B que dispara A: a segunda execução de A não acontece |
| AUT-05 | Usuário pode silenciar notificações não críticas, mas não as de aprovação pendente | Bloqueio | Opção de silenciar aprovações não aparece |
