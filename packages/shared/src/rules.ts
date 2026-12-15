// Catálogo dos códigos de regra. Fonte: docs/spec/02-nucleo-comum.md.
// Toda recusa de regra devolve RuleErrorBody com um destes códigos.

export const RULES = {
  "NUC-01": "Toda escrita passa por verificação de permissão no servidor",
  "NUC-02": "Senha guardada com argon2id; a API nunca devolve senha ou hash",
  "NUC-03": "Dados isolados por organização (Row-Level Security)",
  "NUC-04": "Todo INSERT, UPDATE e DELETE grava auditoria com antes/depois",
  "NUC-05": "O registro de auditoria não pode ser editado nem apagado",
  "NUC-06": "Alocação acima de 100% no mesmo período gera alerta",
  "NUC-07": "Custo de horas usa o valor/hora vigente na data do apontamento",
  "NUC-08": "Exclusão de registro com histórico é lógica (arquivar)",
  "COR-01": "Só o PMO pode corrigir registro",
  "COR-02": "A correção altera dados, nunca o estado",
  "COR-03": "Correção exige motivo com no mínimo 15 caracteres",
  "COR-04": "Item baselinado corrigido mostra a marca \"corrigido\"",
  "COR-05": "Cada correção conta no Índice de Aderência",
  "USR-01": "Sempre existe ao menos um Administrador ativo",
  "USR-02": "Usuário desativado perde o acesso na hora",
  "USR-03": "Ninguém altera o próprio perfil global",
  "USR-04": "Mudança de perfil, desativação e redefinição de senha são auditadas",
  "USR-05": "Usuário só vê projetos em que é membro, salvo PMO e Leitor com escopo",
  "USR-06": "Usuário desativado não ocupa papel obrigatório em projeto ativo",
  "USR-07": "Senha mínima de 10 caracteres; bloqueio de 15 min após 5 falhas",
  // Pedido do Igor (14/12/2026): perfil Proprietário e perfil do próprio usuário.
  "USR-08": "Só um Proprietário concede ou retira o perfil Proprietário; o Proprietário conta como Administrador na USR-01",
  "USR-09": "O usuário edita o próprio perfil (foto, telefone, e-mail, apresentação, página inicial); foto PNG, JPG ou WEBP até 256 KB",
  "SIM-01": "Término não pode ser anterior ao início",
  "SIM-02": "Tarefa com dependência é empurrada quando a antecessora atrasa",
  "SIM-03": "Tarefa vencida e não concluída gera alerta ao responsável e ao gestor",
  "SIM-04": "Projeto Simples entra no portfólio com saúde calculada por prazo",
  "SIM-05": "Promoção para Tradicional preserva histórico e auditoria",
  "TRD-01": "Planejamento só abre com TAP completo e aprovado pelo patrocinador",
  "TRD-02": "Baseline só aprova com todo pacote tendo responsável, datas, custo, horas e critério de aceite",
  "TRD-03": "Baseline só aprova com riscos revisados e RACI com exatamente um \"A\" por entrega",
  "TRD-04": "Execução só abre com baseline aprovada",
  "TRD-05": "Após o G2, escopo, datas planejadas e custo planejado só mudam por CR aprovada",
  "TRD-06": "CR acima do valor definido na política exige aprovação do patrocinador",
  "TRD-07": "Datas respeitam dependências; o caminho crítico é recalculado a cada mudança",
  "TRD-08": "Dependência circular é recusada",
  "TRD-09": "Avanço > 0% exige início real; 100% exige término real",
  "TRD-10": "Pacote só é concluído com todas as tarefas concluídas e aceite da entrega registrado",
  "TRD-11": "Tarefa concluída não reabre; retrabalho vira nova tarefa vinculada",
  "TRD-12": "Risco com score ≥ limite da política precisa de dono e plano de resposta",
  "TRD-13": "Issue crítica precisa de responsável e prazo",
  "TRD-14": "Encerramento só abre com todas as entregas aceitas ou canceladas por CR",
  "TRD-15": "Projeto só encerra com lições aprendidas, riscos/issues fechados ou transferidos e termo aprovado",
  "TRD-16": "Snapshot de EVM gerado toda semana e imutável",
  "TRD-17": "Tarefa em andamento sem atualização há mais dias que o limite da política",
  "TRD-18": "Horas só podem ser apontadas em tarefa em andamento e por membro do projeto",
  "SCR-01": "Projeto Scrum só é criado com Product Owner e Scrum Master definidos, uma pessoa em cada papel",
  "SCR-02": "Projeto precisa de uma DoD vigente antes da primeira Planning",
  "SCR-03": "Sprint só inicia com Sprint Goal, ao menos 1 item e plano registrados",
  "SCR-04": "Uma sprint ativa por Scrum Team",
  "SCR-05": "Duração de até 1 mês; a data de término da sprint ativa não muda",
  "SCR-06": "O Sprint Goal não é editado após o início da sprint",
  "SCR-07": "Só o Product Owner cancela a sprint, com motivo; itens não Feitos voltam ao Product Backlog",
  "SCR-08": "Item entra na sprint durante a execução só com renegociação registrada pelo Product Owner",
  "SCR-09": "Só o Product Owner reordena o Product Backlog e define o Product Goal",
  "SCR-10": "Item só vira Feito com todos os critérios da DoD marcados",
  "SCR-11": "Na Review só aparecem itens Feitos",
  "SCR-12": "Retro só abre com Review registrada (itens, feedback, ajustes)",
  "SCR-13": "Review não abre antes da data de término da sprint",
  "SCR-14": "Sprint só encerra com Retro registrada e ao menos 1 ação de melhoria com responsável",
  "SCR-15": "No encerramento, itens não Feitos voltam ao Product Backlog, mantendo o histórico da sprint",
  "SCR-16": "Próxima Planning só abre após o encerramento da sprint anterior",
  "SCR-17": "Ações da Retro aparecem para a Planning seguinte; se nenhuma entrar no Sprint Backlog, alerta",
  "SCR-18": "Impedimento registrado fica visível até ser resolvido e é listado na Review",
  "SCR-19": "Feito é estado final; defeito encontrado depois vira novo item vinculado",
  "SCR-20": "Timeboxes dos eventos são registrados; ultrapassar gera alerta",
  "SCR-21": "Um Product Goal ativo por vez",
  "HIB-01": "Apenas pacotes de trabalho podem ser de execução ágil, definido antes do G2 (depois, só por change request)",
  "HIB-02": "O pacote ágil precisa de PO, SM e DoD antes da primeira sprint",
  "HIB-03": "Avanço do pacote ágil = estimativa dos itens Feitos ÷ estimativa total do backlog do pacote",
  "HIB-04": "Sprint que termina depois da data planejada do pacote gera alerta e sugere change request",
  "HIB-05": "O pacote ágil só é aceito com o backlog concluído ou com os itens restantes descartados pelo PO",
  "HIB-06": "Itens do pacote ágil não têm datas nem entram no CPM; o pacote entra como bloco",
  "FER-01": "Marcar risco como ocorrido cria uma issue vinculada",
  "FER-02": "Issue crítica ou repetida (mesma categoria 3 vezes no projeto) sugere Ishikawa",
  "FER-03": "Causa confirmada no Ishikawa só é fechada com ação, responsável e prazo",
  "FER-04": "CR aprovada ou rejeitada gera registro de Decisão automaticamente",
  "FER-05": "Documento nunca é sobrescrito: nova versão mantém as anteriores",
  "FER-06": "RACI só usa pessoas cadastradas, nunca nomes em texto",
  "FER-07": "Ao criar projeto, o sistema sugere lições de projetos com mesmo tipo, departamento ou etiquetas",
  "AUT-01": "Toda automação executa sob o mesmo motor de regras e permissões do usuário que a configurou",
  "AUT-02": "Em Scrum, Tradicional e Híbrido a automação só aceita ações que não mudam estado do método",
  "AUT-03": "Toda ação de automação grava auditoria com a automação e quem a configurou",
  "AUT-04": "Cadeia de automações limitada a 3 níveis; ciclo é interrompido e gera alerta ao PMO",
  "AUT-05": "Notificação de aprovação pendente não pode ser silenciada",
  // Fatia 11: Quadro Operacional (§6.2). Família nova aprovada pelo Igor (10/12/2026).
  "OPS-01": "Com WIP ligado, coluna no limite não recebe cartão",
  "OPS-02": "Política com WIP ligado vale para todos os quadros; o quadro não desliga",
  "OPS-03": "Lead time, cycle time, vazão e idade são calculados pelo servidor a partir dos movimentos",
  "OPS-04": "Quadro tem coluna de conclusão e coluna de trabalho; coluna com cartão não é arquivada",
  "OPS-05": "Cartão convertido em projeto fica somente leitura e sai das métricas",
  "OPS-06": "Quadro Operacional fica fora dos indicadores de projeto",
  "OPS-07": "Quadro só é visto e alterado conforme o papel no quadro",
  "OPS-08": "Quadro vinculado a projeto: só quem configura o quadro e vê o projeto vincula; o vínculo não muda as regras do quadro",
  // Fatia 12: instalação e operação (§11.2). Família nova aprovada pelo Igor (10/12/2026).
  "INS-01": "Usuários ativos não passam do limite da licença: criar ou reativar usuário acima dele é recusado",
  "INS-02": "Sem licença válida (ausente ou vencida), o sistema fica somente leitura",
  "INS-03": "Licença só é aceita com assinatura válida do fornecedor e para a própria organização",
  "INS-04": "Só o Administrador gerencia licença, backup e restauração",
  "INS-05": "Restauração e atualização fazem backup antes; backup de versão mais nova é recusado",
  "INS-06": "Backup automático diário com retenção configurável, mantendo sempre o mais recente",
  // Pedido do Igor (14/12/2026): grupo com várias empresas (estrutura aprovada: empresas dentro do grupo).
  "GRP-01": "PMO de empresa só vê e gerencia projetos e quadros em que a empresa dele é líder ou participante",
  "GRP-02": "Só o PMO do grupo (ou o Proprietário) cadastra empresas e define a empresa líder e as participantes de um projeto",
  "GRP-03": "PMO de empresa cria projetos e quadros só na própria empresa",
  "GRP-04": "Política, valores/hora, status do Simples e portfólios valem para o grupo: só o PMO do grupo altera",
  "GRP-05": "Empresa com projeto ou quadro ativo não é arquivada",
  // Pedido do Igor (14/12/2026): configurações do ambiente.
  "CFG-01": "Só o Administrador ou o Proprietário altera a configuração do ambiente (modo, nome e logo)",
  "CFG-02": "Logo da organização ou da empresa: PNG, JPG, WEBP ou SVG até 512 KB",
} as const;

export type RuleCode = keyof typeof RULES;

/** Corpo de erro padrão de regra: { code, message, missing }. */
export interface RuleErrorBody {
  code: RuleCode | "AUTH" | "VALIDATION" | "NOT_FOUND";
  message: string;
  missing: string[];
}

export const PASSWORD_MIN_LENGTH = 10;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;
export const SESSION_HOURS = 12;
export const CORRECTION_REASON_MIN = 15;

// ---------- Fatia 9a: saúde declarada (§8) e Índice de Aderência (§8.4) ----------

/** Justificativa da saúde declarada: mesmo mínimo da correção (decisão do Igor, 09/12/2026). */
export const HEALTH_REASON_MIN = 15;

/** Itens que reduzem o Índice de Aderência (§8.4). */
export const ADHERENCE_ITEMS = ["correction", "ignoredAlert", "staleTask", "timeboxOverrun", "repeatedBlock"] as const;
export type AdherenceItem = (typeof ADHERENCE_ITEMS)[number];
export type AdherenceWeights = Record<AdherenceItem, number>;

/** Pesos padrão: pontos descontados de 100 por ocorrência (decisão do Igor, 09/12/2026). */
export const ADHERENCE_DEFAULT_WEIGHTS: AdherenceWeights = {
  correction: 5,
  ignoredAlert: 3,
  staleTask: 2,
  timeboxOverrun: 3,
  repeatedBlock: 2,
};

export const ADHERENCE_ITEM_LABELS: Record<AdherenceItem, string> = {
  correction: "Correções de registro",
  ignoredAlert: "Alertas sem reconhecer há mais de 5 dias",
  staleTask: "Tarefas paradas",
  timeboxOverrun: "Timeboxes estourados",
  repeatedBlock: "Tentativas bloqueadas repetidas",
};

/** Janela do índice, em dias (§8.4). */
export const ADHERENCE_WINDOW_DAYS = 30;
/** Alerta "ignorado": aberto e sem reconhecer por mais destes dias (§8.4). */
export const ADHERENCE_IGNORED_ALERT_DAYS = 5;
/** Tentativa bloqueada conta a partir da 3ª na mesma regra, mesmo usuário e projeto. */
export const ADHERENCE_REPEATED_BLOCK_FROM = 3;

// ---------- Fatia 9b: painel do PMO (§8.3), previsão Scrum (§8.5) e encerramento do Scrum ----------

/** Previsão por velocity: últimas até 6 sprints encerradas, mínimo 3 (decisão do Igor, 09/12/2026). */
export const VELOCITY_WINDOW = 6;
export const VELOCITY_MIN_SPRINTS = 3;
/** Mapa de capacidade: semanas a partir da atual. */
export const CAPACITY_WEEKS = 12;
/** Cancelar projeto Scrum: motivo com o mesmo mínimo da correção (decisão do Igor, 09/12/2026). */
export const PROJECT_CANCEL_REASON_MIN = 15;
