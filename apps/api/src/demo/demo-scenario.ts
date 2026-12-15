// Cenário de demonstração (pedido do Igor, 11/12/2026): um projeto de cada tipo
// numa distribuidora fictícia, para avaliar o Sprezza rapidamente.
//
// Tudo passa pela API (app.inject) com o papel certo de cada pessoa: as regras
// de método, a auditoria e os indicadores (avanço, EVM, velocity, saúde, lead
// time) valem como no uso real. Só o cadastro inicial (pessoas, usuários e
// valor/hora) e o histórico do quadro operacional são gravados direto, como
// faz o seed. As datas são relativas a hoje no fuso da organização.
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { createRateCard, createUser, type CreatedUser } from "../db/seed.js";
import { runDailySweep } from "../services/sweep-service.js";
import type { Db } from "../db/client.js";

export const DEMO_PASSWORD = "Demo-Sprezza-2026";
export const DEMO_CODE_PREFIX = "DEMO-";

type Ck = string;
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface DemoResult {
  users: { username: string; name: string; role: string }[];
  projects: { code: string; name: string; type: string }[];
  board: string;
}

interface PersonSpec {
  key: string;
  name: string;
  email: string;
  jobTitle: string;
  department: string;
  rate: number;
  user?: { username: string; role: "pmo" | "manager" | "contributor" };
}

/** Pessoas fictícias da "distribuidora": 6 com acesso, 5 só cadastradas. */
const PEOPLE: PersonSpec[] = [
  { key: "marina", name: "Marina Duarte", email: "marina.duarte@demo.sprezza", jobTitle: "Coordenadora do PMO", department: "PMO", rate: 180, user: { username: "marina.pmo", role: "pmo" } },
  { key: "rafael", name: "Rafael Costa", email: "rafael.costa@demo.sprezza", jobTitle: "Gerente de Projetos", department: "PMO", rate: 160, user: { username: "rafael.gestor", role: "manager" } },
  { key: "helena", name: "Helena Prado", email: "helena.prado@demo.sprezza", jobTitle: "Diretora Financeira", department: "Financeiro", rate: 250, user: { username: "helena.diretora", role: "contributor" } },
  { key: "lucas", name: "Lucas Almeida", email: "lucas.almeida@demo.sprezza", jobTitle: "Product Owner", department: "Comercial", rate: 140, user: { username: "lucas.po", role: "contributor" } },
  { key: "bianca", name: "Bianca Moreira", email: "bianca.moreira@demo.sprezza", jobTitle: "Scrum Master", department: "TI", rate: 130, user: { username: "bianca.sm", role: "contributor" } },
  { key: "tiago", name: "Tiago Nunes", email: "tiago.nunes@demo.sprezza", jobTitle: "Desenvolvedor", department: "TI", rate: 120, user: { username: "tiago.dev", role: "contributor" } },
  { key: "juliana", name: "Juliana Reis", email: "juliana.reis@demo.sprezza", jobTitle: "Analista de Sistemas", department: "TI", rate: 110 },
  { key: "pedro", name: "Pedro Santos", email: "pedro.santos@demo.sprezza", jobTitle: "Analista de Infraestrutura", department: "TI", rate: 110 },
  { key: "fernanda", name: "Fernanda Rocha", email: "fernanda.rocha@demo.sprezza", jobTitle: "Desenvolvedora", department: "TI", rate: 120 },
  { key: "camila", name: "Camila Ferreira", email: "camila.ferreira@demo.sprezza", jobTitle: "Analista de Marketing", department: "Marketing", rate: 95 },
  { key: "andre", name: "André Lima", email: "andre.lima@demo.sprezza", jobTitle: "Técnico de Suporte", department: "TI", rate: 80 },
];

/** Histórias do DEMO-APP (também usadas para completar uma demonstração antiga). */
const APP_ITEMS: [string, number][] = [
  ["Login do representante com o usuário da rede", 3],
  ["Catálogo de produtos com preço da tabela do cliente", 8],
  ["Carrinho e envio do pedido", 5],
  ["Consulta de limite de crédito do cliente", 5],
  ["Modo sem internet com sincronização", 8],
  ["Histórico de pedidos do cliente", 3],
  ["Aviso de produto sem estoque", 3],
  ["Desconto por volume com aprovação do gerente", 5],
  ["Assinatura do cliente na tela", 3],
  ["Relatório de vendas do dia", 2],
];

export const DEMO_USER_COUNT = PEOPLE.filter((p) => p.user).length;

export async function loadDemo(opts: {
  app: FastifyInstance;
  db: Db;
  owner: pg.Pool;
  orgId: string;
  log?: (msg: string) => void;
  /** Só para testes: carrega como a versão 1.0.0 (sem as partes de 14/12/2026). */
  skipExtras?: boolean;
}): Promise<DemoResult> {
  const { app, owner, orgId } = opts;
  const log = opts.log ?? (() => undefined);

  // ---------- utilidades ----------
  async function inOrg<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("select set_config('app.org_id', $1, true)", [orgId]);
      const r = await fn(c);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  const todayRow = await owner.query<{ d: string }>(
    "select (now() at time zone timezone)::date::text as d from organization where id = $1",
    [orgId],
  );
  const TODAY = todayRow.rows[0]!.d;
  const day = (offset: number) => {
    const d = new Date(`${TODAY}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  /** Segunda-feira da semana de hoje + `weeks` semanas. */
  const monday = (weeks: number) => {
    const dow = new Date(`${TODAY}T12:00:00Z`).getUTCDay(); // 0 = domingo
    return day(-((dow + 6) % 7) + weeks * 7);
  };

  const isWeekend = (iso: string) => [0, 6].includes(new Date(`${iso}T12:00:00Z`).getUTCDay());
  /** Dia útil `n` dias úteis depois (n < 0: antes) de `iso`. */
  const workday = (iso: string, n: number) => {
    let d = iso;
    const step = n < 0 ? -1 : 1;
    for (let k = 0; k < Math.abs(n); ) {
      d = dayFrom(d, step);
      if (!isWeekend(d)) k++;
    }
    return d;
  };
  /** Último dia útil até hoje: base das datas reais do cenário. */
  let T = TODAY;
  while (isWeekend(T)) T = dayFrom(T, -1);
  const w = (n: number) => workday(T, n);

  async function req(ck: Ck | null, method: Method, url: string, body?: unknown, expected?: number) {
    const r = await app.inject({
      method,
      url,
      headers: ck ? { cookie: ck } : {},
      ...(body === undefined ? {} : { payload: body as object }),
    });
    const ok = expected ? r.statusCode === expected : r.statusCode >= 200 && r.statusCode < 300;
    if (!ok) throw new Error(`Demonstração: ${method} ${url} → ${r.statusCode} ${r.body}`);
    return r.body ? (r.json() as Record<string, unknown> & { id?: string }) : {};
  }
  async function login(username: string): Promise<Ck> {
    const r = await app.inject({ method: "POST", url: "/api/auth/login", payload: { username, password: DEMO_PASSWORD } });
    if (r.statusCode !== 200) throw new Error(`Demonstração: login de ${username} falhou (${r.statusCode} ${r.body})`);
    return `sprezza_session=${r.cookies.find((c) => c.name === "sprezza_session")!.value}`;
  }

  /**
   * Partes da demonstração acrescentadas em 14/12/2026: datas reais das sprints do DEMO-APP,
   * o Scrum concluído DEMO-QUOTE, o portfólio com programas e as empresas do grupo.
   * Rodam na carga completa e também para completar uma demonstração carregada antes.
   */
  async function extras(
    P: Record<string, string>,
    L: { pmo: Ck; mgr: Ck; po: Ck; sm: Ck; dev: Ck },
    ref: { erp: string; app2: string; b2b: string; evt: string; board: string; s1: string; s2: string; ids: string[] },
    setColab: boolean,
  ) {
    const { pmo, mgr, po, sm, dev } = L;
    void mgr;
    const { s1, s2, ids } = ref;
    const erp = { id: ref.erp };
    const app2 = { id: ref.app2 };
    const b2b = { id: ref.b2b };
    const evt = { id: ref.evt };
    const board = { id: ref.board };
  // Burndown das sprints encerradas dia a dia: datas recuadas como no uso real, sempre a
  // partir das datas da própria sprint (numa demonstração antiga elas não são as de hoje).
  await inOrg(async (c) => {
    await c.query("set local session_replication_role = replica");
    const sp = await c.query<{ id: string; start: string; end: string }>(
      "select id, start_date::text as start, end_date::text as end from sprint where id = any($1)", [[s1, s2]]);
    const dates = new Map(sp.rows.map((r) => [r.id, r]));
    const d1 = dates.get(s1)!;
    const d2 = dates.get(s2)!;
    // Sprint 1: os 3 itens dentro da sprint; Sprint 2: 2 itens, o modo offline voltou ao backlog.
    const doneOn: [string, string][] = [
      [ids[0]!, dayFrom(d1.start, 2)], [ids[1]!, dayFrom(d1.start, 8)], [ids[2]!, dayFrom(d1.start, 12)],
      [ids[3]!, dayFrom(d2.start, 5)], [ids[5]!, dayFrom(d2.start, 9)],
    ];
    for (const [id, d] of doneOn) {
      if (id) await c.query("update backlog_item set done_at = $2::timestamptz where id = $1", [id, `${d} 16:00:00-03`]);
    }
    for (const d of [d1, d2]) {
      await c.query("update sprint_item set added_at = $2::timestamptz where sprint_id = $1", [d.id, `${d.start} 08:00:00-03`]);
      await c.query("update sprint set started_at = $2::timestamptz, closed_at = $3::timestamptz where id = $1", [d.id, `${d.start} 09:00:00-03`, `${d.end} 18:00:00-03`]);
    }
  });

  // =====================================================================
  // 4b) Scrum concluído: desenvolvimento do Quote (pedido do Igor, 14/12/2026)
  //     5 sprints de 2 semanas, burndown e velocity reais, projeto encerrado.
  // =====================================================================
  log("Scrum concluído: DEMO-QUOTE");
  const quote = await req(mgr, "POST", "/api/projects", {
    code: "DEMO-QUOTE", name: "Desenvolvimento do Quote", type: "scrum", department: "TI",
    description: "Sistema de cotação de frete: FTL, Spot, ad valorem, rastreio e plano de vigência, instalado no servidor local.",
    productOwnerPersonId: P.lucas, scrumMasterPersonId: P.bianca, developerPersonIds: [P.tiago, P.fernanda, P.juliana],
    sprintLengthDays: 14, estimation: "points", startDate: day(-100), endDate: day(-31), tags: ["cotação", "frete", "produto"],
  }, 201);
  const Q = `/api/projects/${quote.id}/scrum`;
  await req(sm, "POST", `${Q}/dod`, { criteria: ["Código revisado por outra pessoa", "Testes automatizados passando", "Aceito pelo comercial em homologação", "Manual atualizado"] }, 201);
  const qGoal = await req(po, "POST", `${Q}/product-goals`, { text: "Comercial cota um frete em menos de 2 minutos, com as regras da empresa" }, 201);
  void qGoal;
  const qDod = await req(dev, "GET", `${Q}/dod`);
  const qDodIds = ((qDod.current as { criteria: { id: string }[] }).criteria).map((c) => c.id);
  const qItems: [string, number][] = [
    ["Login com perfis e senha provisória", 5], // 0
    ["Cadastro de clientes e rotas", 8], // 1
    ["Tabela de frete por faixa de peso", 5], // 2
    ["Cotação FTL por rota", 8], // 3
    ["Condições Spot com validade", 5], // 4
    ["Ad valorem configurável por cliente", 3], // 5
    ["Exportar cotação em PDF com a marca", 5], // 6
    ["Links de rastreio da carga", 3], // 7
    ["Histórico de cotações por cliente", 5], // 8
    ["Aprovação de desconto acima da alçada", 8], // 9
    ["Plano de vigência e bloqueio no vencimento", 8], // 10
    ["Busca global", 5], // 11
    ["Painel de cotações do dia", 3], // 12
    ["Instalador local com serviço do Windows", 8], // 13
    ["Backup automático diário", 5], // 14
    ["Configurações: links úteis e condições", 5], // 15
    ["Licença por ambiente", 5], // 16
    ["Ajustes do piloto com o comercial", 3], // 17
    ["Manual do usuário", 2], // 18
  ];
  const qIds: string[] = [];
  for (const [title, estimate] of qItems) {
    const it = await req(dev, "POST", `${Q}/backlog`, { title, kind: "story", estimate, acceptanceCriteria: "Aceito pelo comercial em homologação" }, 201);
    await req(po, "POST", `${Q}/backlog/${it.id}/refine`);
    qIds.push(it.id as string);
  }
  // Cada sprint: itens, o dia (0 a 13) em que cada um ficou Feito (null = volta ao backlog) e a Retro.
  const qSprints: { start: number; goal: string; items: [number, number | null][]; feedback: string; wentWell: string; toImprove: string }[] = [
    { start: -100, goal: "Comercial entra e cadastra clientes e rotas", items: [[0, 3], [1, 8], [2, 12]],
      feedback: "Comercial pediu importar a tabela de rotas por planilha", wentWell: "Pareamento nas regras de faixa de peso", toImprove: "Massa de testes chegou tarde" },
    { start: -86, goal: "Primeira cotação FTL completa", items: [[3, 6], [4, 9], [5, 11], [6, null]],
      feedback: "Cotação FTL aprovada; PDF precisa da logo e das condições", wentWell: "Validação diária com o PO", toImprove: "PDF subestimado: quebrar histórias de layout" },
    { start: -72, goal: "Cotação pronta para enviar ao cliente", items: [[6, 4], [7, 5], [8, 9], [9, 12]],
      feedback: "Aprovação de desconto resolveu a fila do gerente", wentWell: "Nenhum item devolvido", toImprove: "Ambiente de homologação lento" },
    { start: -58, goal: "Sistema protegido pelo plano de vigência e instalável", items: [[10, 5], [11, 7], [12, 8], [13, 12]],
      feedback: "Instalador aprovado na máquina do comercial", wentWell: "Busca global elogiada no piloto", toImprove: "Documentar o passo a passo de instalação" },
    { start: -44, goal: "Piloto em produção com backup e licença", items: [[14, 3], [15, 6], [16, 9], [17, 11], [18, 13]],
      feedback: "Piloto aprovado: cotação média em 1 min 40 s", wentWell: "Entrega contínua no piloto", toImprove: "Combinar janela de atualização com o comercial" },
  ];
  const qFinish = async (id: string) => {
    await req(dev, "POST", `${Q}/backlog/${id}/status`, { status: "in_progress" });
    await req(dev, "POST", `${Q}/backlog/${id}/dod-checks`, { checked: qDodIds });
    await req(dev, "POST", `${Q}/backlog/${id}/done`);
  };
  const qHistory: { sprintId: string; start: string; end: string; done: [string, string][] }[] = [];
  for (const spec of qSprints) {
    const start = day(spec.start);
    const end = day(spec.start + 13);
    const sp = await req(dev, "POST", `${Q}/sprints`, undefined, 201);
    await req(dev, "PATCH", `${Q}/sprints/${sp.id}`, { goal: spec.goal, plan: spec.items.map(([i]) => qItems[i]![0]).join("; "), startDate: start, endDate: end });
    for (const [i] of spec.items) await req(dev, "POST", `${Q}/sprints/${sp.id}/items`, { backlogItemId: qIds[i] }, 201);
    await req(sm, "POST", `${Q}/sprints/${sp.id}/start`, { heldOn: start, durationMinutes: 120 });
    for (const d of [2, 5, 9]) await req(dev, "POST", `${Q}/sprints/${sp.id}/dailies`, { heldOn: day(spec.start + d), durationMinutes: 15 }, 201);
    const done: [string, string][] = [];
    for (const [i, d] of spec.items) {
      if (d === null) await req(dev, "POST", `${Q}/backlog/${qIds[i]}/status`, { status: "in_progress" });
      else {
        await qFinish(qIds[i]!);
        done.push([qIds[i]!, day(spec.start + d)]);
      }
    }
    await req(sm, "POST", `${Q}/sprints/${sp.id}/review/open`);
    await req(sm, "POST", `${Q}/sprints/${sp.id}/review`, {
      heldOn: end, durationMinutes: 60, presentedItemIds: done.map(([id]) => id), feedback: spec.feedback,
      backlogAdjustments: "Prioridades revisadas com o comercial",
    });
    await req(sm, "POST", `${Q}/sprints/${sp.id}/retro/open`);
    await req(sm, "POST", `${Q}/sprints/${sp.id}/retro`, {
      heldOn: end, durationMinutes: 45, wentWell: spec.wentWell, toImprove: spec.toImprove,
      actions: [{ description: spec.toImprove, ownerPersonId: P.bianca }],
    });
    await req(sm, "POST", `${Q}/sprints/${sp.id}/close`);
    qHistory.push({ sprintId: sp.id as string, start, end, done });
  }
  await req(sm, "POST", `/api/projects/${quote.id}/lessons`, {
    situation: "Histórias de layout (PDF) estimadas como simples voltaram ao backlog",
    impact: "A sprint 2 entregou 16 de 21 pontos",
    recommendation: "Quebrar histórias de layout e validar um protótipo com o PO na Planning",
    category: "Planejamento", tags: ["estimativa", "layout"],
  }, 201);
  await req(po, "POST", `/api/projects/${quote.id}/scrum/close`, { goalOutcome: "achieved" });
  // Histórico: o fluxo acabou de ser gravado "agora"; as datas são recuadas para as da
  // sprint, como no uso real (burndown e velocity passam a contar dia a dia).
  await inOrg(async (c) => {
    await c.query("set local session_replication_role = replica");
    for (const h of qHistory) {
      await c.query("update sprint set started_at = $2::timestamptz, closed_at = $3::timestamptz where id = $1", [h.sprintId, `${h.start} 09:00:00-03`, `${h.end} 18:00:00-03`]);
      await c.query("update sprint_item set added_at = $2::timestamptz where sprint_id = $1", [h.sprintId, `${h.start} 08:00:00-03`]);
      await c.query("update sprint_event set held_on = $2 where sprint_id = $1 and kind = 'planning'", [h.sprintId, h.start]);
      for (const [itemId, d] of h.done) {
        await c.query("update backlog_item set done_at = $2::timestamptz, updated_at = $2::timestamptz where id = $1", [itemId, `${d} 16:00:00-03`]);
      }
    }
    await c.query("update project set updated_at = $2::timestamptz where id = $1", [quote.id, `${day(-29)} 17:00:00-03`]);
  });

  // =====================================================================
  // 6) Portfólio, programas e empresas do grupo (pedido do Igor, 14/12/2026)
  // =====================================================================
  log("Portfólio, programas e empresas do grupo");
  const pf = await req(pmo, "POST", "/api/portfolios", { name: "Transformação digital", description: "Iniciativas que mudam como vendemos e operamos" }, 201);
  const progChannels = await req(pmo, "POST", "/api/programs", { name: "Canais digitais", portfolioId: pf.id }, 201);
  const progOps = await req(pmo, "POST", "/api/programs", { name: "Eficiência operacional", portfolioId: pf.id }, 201);
  for (const [pid, prog] of [[app2.id, progChannels.id], [b2b.id, progChannels.id], [quote.id, progChannels.id], [erp.id, progOps.id], [evt.id, progOps.id]] as [string, string][]) {
    await req(pmo, "PATCH", `/api/projects/${pid}/program`, { programId: prog });
  }
  const logo = (initials: string, color: string) =>
    `data:image/svg+xml;base64,${Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${color}"/>` +
        `<text x="32" y="41" text-anchor="middle" font-family="Arial, sans-serif" font-size="24" font-weight="700" fill="#ffffff">${initials}</text></svg>`,
    ).toString("base64")}`;
  const aurora = await req(pmo, "POST", "/api/companies", { name: "Aurora Distribuidora", shortName: "AURORA", logo: logo("AD", "#0F766E") }, 201);
  const horizonte = await req(pmo, "POST", "/api/companies", { name: "Horizonte Atacado", shortName: "HORIZONTE", logo: logo("HA", "#4F46E5") }, 201);
  const setCompanies = (pid: string, companyId: string, participantIds: string[] = []) =>
    req(pmo, "PUT", `/api/projects/${pid}/companies`, { companyId, participantIds }, 204);
  await setCompanies(erp.id as string, aurora.id as string);
  await setCompanies(app2.id as string, aurora.id as string);
  await setCompanies(evt.id as string, aurora.id as string);
  // Projeto compartilhado: a Aurora lidera, a Horizonte participa.
  await setCompanies(b2b.id as string, aurora.id as string, [horizonte.id as string]);
  await setCompanies(quote.id as string, horizonte.id as string);
  await inOrg(async (c) => {
    await c.query("update person set company_id = $1 where id = any($2)", [aurora.id, ["helena", "lucas", "camila", "andre", "pedro"].map((k) => P[k])]);
    await c.query("update person set company_id = $1 where id = any($2)", [horizonte.id, ["fernanda", "juliana"].map((k) => P[k])]);
    await c.query("update ops_board set company_id = $1 where id = $2", [aurora.id, board.id]);
    // Grupo com duas empresas: modo Colab (a marca da empresa aparece no menu). Ao completar
    // uma demonstração antiga, a escolha do ambiente fica como está.
    if (setColab) await c.query(`update organization set settings = settings || '{"mode": "colab"}'::jsonb where id = $1`, [orgId]);
  });

  }

  // ---------- conferências (o dono do banco não passa pela RLS: filtrar a org) ----------
  const existing = await inOrg((c) => c.query("select 1 from project where org_id = $1 and code like $2 limit 1", [orgId, `${DEMO_CODE_PREFIX}%`]));
  if (existing.rowCount) {
    // Demonstração carregada por uma versão anterior: completa só o que falta (sem mexer no resto).
    const codes = await inOrg((c) => c.query<{ id: string; code: string }>("select id, code from project where org_id = $1 and code like $2", [orgId, `${DEMO_CODE_PREFIX}%`]));
    const byCode = new Map(codes.rows.map((r) => [r.code, r.id]));
    if (byCode.has("DEMO-QUOTE")) throw new Error("A demonstração já foi carregada nesta organização (há projetos DEMO-).");
    for (const code of ["DEMO-ERP", "DEMO-APP", "DEMO-B2B", "DEMO-EVT"]) {
      if (!byCode.has(code)) throw new Error(`Para completar a demonstração falta o projeto ${code}.`);
    }
    log("Completando a demonstração carregada antes");
    const people = await inOrg((c) => c.query<{ id: string; email: string }>("select id, email from person where org_id = $1 and email = any($2)", [orgId, PEOPLE.map((x) => x.email)]));
    const P: Record<string, string> = {};
    for (const x of PEOPLE) {
      const row = people.rows.find((r) => r.email === x.email);
      if (!row) throw new Error(`Para completar a demonstração falta a pessoa ${x.name}.`);
      P[x.key] = row.id;
    }
    const L = { pmo: await login("marina.pmo"), mgr: await login("rafael.gestor"), po: await login("lucas.po"), sm: await login("bianca.sm"), dev: await login("tiago.dev") };
    const appId = byCode.get("DEMO-APP")!;
    const sprints = await inOrg((c) => c.query<{ id: string; number: number }>(
      "select s.id, s.number from sprint s join agile_scope a on a.id = s.agile_scope_id where a.project_id = $1 and a.wbs_node_id is null order by s.number", [appId]));
    const items = await inOrg((c) => c.query<{ id: string; title: string }>(
      "select b.id, b.title from backlog_item b join agile_scope a on a.id = b.agile_scope_id where a.project_id = $1 and a.wbs_node_id is null", [appId]));
    const boardRow = await inOrg((c) => c.query<{ id: string }>("select id from ops_board where org_id = $1 and name = 'Service Desk de TI' and archived_at is null", [orgId]));
    const s1 = sprints.rows.find((x) => x.number === 1)?.id;
    const s2 = sprints.rows.find((x) => x.number === 2)?.id;
    if (!s1 || !s2 || !boardRow.rows[0]) throw new Error("A demonstração anterior está incompleta (sprints do DEMO-APP ou quadro).");
    const ids = APP_ITEMS.map(([title]) => items.rows.find((x) => x.title === title)?.id ?? "");
    await extras(P, L, {
      erp: byCode.get("DEMO-ERP")!, app2: appId, b2b: byCode.get("DEMO-B2B")!, evt: byCode.get("DEMO-EVT")!,
      board: boardRow.rows[0].id, s1, s2, ids,
    }, false);
    log("Calculando saúde e indicadores");
    await runDailySweep(opts.db, { orgIds: [orgId] });
    return demoResult();
  }
  const taken = await inOrg((c) =>
    c.query<{ username: string }>("select username from app_user where username = any($1)", [PEOPLE.flatMap((p) => (p.user ? [p.user.username] : []))]),
  );
  if (taken.rowCount) throw new Error(`Usuários da demonstração já existem: ${taken.rows.map((r) => r.username).join(", ")}.`);
  // INS-01: os usuários da demonstração ocupam vagas da licença.
  const seats = await inOrg((c) =>
    c.query<{ max: number | null; active: number }>(
      `select (select max_active_users from license where org_id = $1) as max,
              (select count(*)::int from app_user u join person p on p.id = u.person_id
               where u.org_id = $1 and u.active and u.archived_at is null and p.archived_at is null) as active`,
      [orgId],
    ),
  );
  const { max, active } = seats.rows[0]!;
  if (max === null) throw new Error("A organização não tem licença instalada (INS-02).");
  if (active + DEMO_USER_COUNT > max) {
    throw new Error(`A licença permite ${max} usuários ativos e já há ${active}; a demonstração cria ${DEMO_USER_COUNT}.`);
  }

  // ---------- pessoas, usuários e valor/hora ----------
  log("Pessoas, usuários e valor/hora");
  const P: Record<string, string> = {};
  const users: CreatedUser[] = [];
  for (const p of PEOPLE) {
    if (p.user) {
      const u = await createUser(owner, orgId, {
        username: p.user.username, name: p.name, email: p.email, password: DEMO_PASSWORD,
        role: p.user.role, mustChangePassword: false, jobTitle: p.jobTitle,
      });
      users.push(u);
      P[p.key] = u.personId;
    } else {
      P[p.key] = await inOrg(async (c) => {
        const r = await c.query<{ id: string }>(
          "insert into person (name, email, job_title) values ($1, $2, $3) returning id",
          [p.name, p.email, p.jobTitle],
        );
        return r.rows[0]!.id;
      });
    }
    await inOrg((c) => c.query("update person set department = $2 where id = $1", [P[p.key], p.department]));
    await createRateCard(owner, orgId, { personId: P[p.key]!, hourlyRate: p.rate, validFrom: day(-365) });
  }
  const pmo = await login("marina.pmo");
  const mgr = await login("rafael.gestor");
  const sponsor = await login("helena.diretora");
  const po = await login("lucas.po");
  const sm = await login("bianca.sm");
  const dev = await login("tiago.dev");

  // =====================================================================
  // 1) Tradicional: implantação do financeiro do ERP, em Execução há 5 semanas
  // =====================================================================
  log("Tradicional: DEMO-ERP");
  const erpStart = w(-15);
  const erp = await req(mgr, "POST", "/api/projects", {
    code: "DEMO-ERP", name: "Implantação do módulo financeiro do ERP", type: "traditional",
    startDate: erpStart, sponsorPersonId: P.helena, department: "Financeiro",
    description: "Substituir as planilhas de contas a pagar e a receber pelo módulo financeiro do ERP.",
    tags: ["erp", "financeiro"],
  }, 201);
  const E = `/api/projects/${erp.id}`;
  for (const k of ["juliana", "pedro", "tiago"]) await req(mgr, "POST", `${E}/members`, { personId: P[k], role: "team_member", allocationPct: 50 }, 201);
  await req(mgr, "PATCH", `${E}/charter`, {
    objective: "Operar contas a pagar e a receber no ERP até o fim do trimestre",
    justification: "As planilhas atuais atrasam o fechamento em 4 dias e já geraram pagamentos em duplicidade",
    macroScope: "Contas a pagar, contas a receber, migração de saldos e treinamento dos usuários",
    outOfScope: "Folha de pagamento e módulo fiscal",
    assumptions: "Licenças do ERP já contratadas; equipe do financeiro disponível 4 h por semana",
    constraints: "Orçamento aprovado de R$ 60.000; go-live antes do fechamento anual",
    keyMilestones: [{ name: "Contas a pagar em produção", date: day(14) }, { name: "Go-live do financeiro", date: day(42) }],
    estimatedBudget: 60000,
    keyStakeholders: "Diretoria financeira, contas a pagar, contas a receber, TI",
    successCriteria: "Fechamento mensal em até 2 dias úteis, sem planilhas paralelas",
  });
  await req(sponsor, "POST", `${E}/charter/approve`);
  await req(mgr, "POST", `${E}/phase/advance`);

  const wbs = async (body: object) => (await req(mgr, "POST", `${E}/wbs`, body, 201)).id as string;
  const phase = await wbs({ kind: "phase", name: "Implantação" });
  const delPay = await wbs({ kind: "deliverable", parentId: phase, name: "Contas a pagar em produção" });
  const delRec = await wbs({ kind: "deliverable", parentId: phase, name: "Contas a receber em produção" });
  const pkgPay = await wbs({ kind: "work_package", parentId: delPay, name: "Configuração de contas a pagar", responsiblePersonId: P.juliana, acceptanceCriteria: "Pagamentos do mês processados no ERP e conciliados" });
  const pkgRec = await wbs({ kind: "work_package", parentId: delRec, name: "Configuração de contas a receber", responsiblePersonId: P.pedro, acceptanceCriteria: "Títulos a receber emitidos e baixados no ERP" });
  const task = async (pkg: string, name: string, durationDays: number, plannedHours: number, plannedCost: number, resp: string) =>
    (await req(mgr, "POST", `${E}/schedule/tasks`, { wbsNodeId: pkg, name, durationDays, plannedHours, plannedCost, responsiblePersonId: P[resp] }, 201)).taskId as string;
  const tLev = await task(pkgPay, "Levantar processos de contas a pagar", 5, 40, 4400, "juliana");
  const tPar = await task(pkgPay, "Parametrizar contas a pagar", 8, 64, 7040, "tiago");
  const tTst = await task(pkgPay, "Testes integrados de pagamentos", 5, 40, 4400, "juliana");
  const tRec = await task(pkgRec, "Parametrizar contas a receber", 6, 48, 5280, "pedro");
  const tMig = await task(pkgRec, "Migrar saldos em aberto", 4, 32, 3520, "pedro");
  const tTre = await task(pkgRec, "Treinar usuários do financeiro", 3, 24, 2640, "juliana");
  const dep = (a: string, b: string) => req(mgr, "POST", `${E}/schedule/dependencies`, { predecessorId: a, successorId: b, type: "fs", lagDays: 0 }, 201);
  await dep(tLev, tPar);
  await dep(tPar, tTst);
  await dep(tLev, tRec);
  await dep(tRec, tMig);
  await dep(tTst, tTre);
  await dep(tMig, tTre);
  for (const d of [delPay, delRec]) {
    await req(mgr, "POST", `${E}/raci`, { wbsNodeId: d, personId: P.helena, letter: "a" });
    await req(mgr, "POST", `${E}/raci`, { wbsNodeId: d, personId: P.juliana, letter: "r" });
    await req(mgr, "POST", `${E}/raci`, { wbsNodeId: d, personId: P.rafael, letter: "c" });
  }
  await req(mgr, "POST", `${E}/risks`, {
    title: "Banco atrasar o arquivo de retorno de cobrança", category: "Externo", probability: 4, impact: 4,
    strategy: "mitigate", responsePlan: "Validar o layout CNAB com o banco duas semanas antes da migração",
    trigger: "Banco sem resposta em 5 dias úteis", ownerPersonId: P.pedro, dueDate: day(10), scheduleImpactDays: 5,
  }, 201);
  await req(mgr, "POST", `${E}/risks`, {
    title: "Usuários resistirem a abandonar as planilhas", category: "Organizacional", probability: 3, impact: 3,
    strategy: "mitigate", responsePlan: "Treinamento prático e apoio no primeiro fechamento", ownerPersonId: P.juliana,
  }, 201);
  await req(mgr, "POST", `${E}/risks/review`);
  await req(sponsor, "POST", `${E}/baseline/approve`);
  await req(mgr, "POST", `${E}/phase/advance`);

  // Execução (dias úteis até hoje = w0): levantamento terminou 1 dia atrasado;
  // parametrizações concluídas; migração concluída hoje; testes começaram.
  // Custo real = horas apontadas (valor/hora) + consultoria do fornecedor.
  const progress = (t: string, body: object) => req(mgr, "POST", `${E}/schedule/tasks/${t}/progress`, body);
  const hours = async (t: string, from: number, to: number, h: number, description: string) => {
    for (let k = from; k <= to; k++) {
      await req(dev, "POST", "/api/time-entries", { projectId: erp.id, taskId: t, workDate: w(k), hours: h, description }, 201);
    }
  };
  await progress(tLev, { percent: 40, actualStart: w(-15) });
  await progress(tLev, { percent: 100, actualFinish: w(-10) });
  await progress(tPar, { percent: 30, actualStart: w(-9) });
  await progress(tRec, { percent: 30, actualStart: w(-9) });
  await hours(tPar, -9, -2, 6, "Parametrização de fornecedores, condições e aprovações");
  await progress(tPar, { percent: 100, actualFinish: w(-2) });
  await progress(tRec, { percent: 100, actualFinish: w(-4) });
  await progress(tMig, { percent: 20, actualStart: w(-3) });
  await hours(tMig, -3, 0, 3, "Conferência dos saldos migrados");
  await progress(tMig, { percent: 100, actualFinish: w(0) });
  await progress(tTst, { percent: 30, actualStart: w(-1) });
  await hours(tTst, -1, 0, 2, "Roteiro de testes de pagamentos");
  const expense = (spentOn: string, amount: number, category: string, description: string, wbsNodeId: string) =>
    req(mgr, "POST", `${E}/expenses`, { spentOn, amount, category, description, wbsNodeId }, 201);
  await expense(w(-12), 3200, "opex", "Consultoria do fornecedor: workshops de processos", pkgPay);
  await expense(w(-6), 5600, "opex", "Consultoria do fornecedor: parametrização de contas a receber", pkgRec);
  await expense(w(-3), 2500, "capex", "Licença adicional do conector bancário", pkgRec);
  await req(mgr, "POST", `${E}/issues`, {
    title: "Plano de contas do ERP diverge do contábil", kind: "issue", priority: "high",
    description: "37 contas sem correspondência no plano do ERP", impact: "Bloqueia os testes integrados",
    ownerPersonId: P.juliana, dueDate: day(5), category: "Dados",
  }, 201);
  await req(mgr, "POST", `${E}/decisions`, {
    title: "Manter a conciliação bancária no banco atual até o go-live", context: "O módulo de conciliação exige integração extra",
    decision: "Conciliar no banco até o go-live e migrar na fase 2", decidedOn: day(-10),
  }, 201).catch(() => undefined);

  // =====================================================================
  // 2) Scrum: app de pedidos, 2 sprints encerradas e a 3ª em andamento
  // =====================================================================
  log("Scrum: DEMO-APP");
  const app2 = await req(mgr, "POST", "/api/projects", {
    code: "DEMO-APP", name: "App de pedidos para representantes", type: "scrum", department: "Comercial",
    description: "Aplicativo para os representantes registrarem pedidos em campo, inclusive sem internet.",
    productOwnerPersonId: P.lucas, scrumMasterPersonId: P.bianca, developerPersonIds: [P.tiago, P.fernanda],
    sprintLengthDays: 14, estimation: "points", tags: ["mobile", "comercial"],
  }, 201);
  const S = `/api/projects/${app2.id}/scrum`;
  await req(sm, "POST", `${S}/dod`, { criteria: ["Código revisado por outra pessoa", "Testes automatizados passando", "Validado pelo PO em homologação"] }, 201);
  await req(po, "POST", `${S}/product-goals`, { text: "Representante fecha um pedido completo pelo app em menos de 3 minutos" }, 201);
  const items = APP_ITEMS;
  const ids: string[] = [];
  for (const [title, estimate] of items) {
    const it = await req(dev, "POST", `${S}/backlog`, { title, kind: "story", estimate, acceptanceCriteria: "Validado com dois representantes" }, 201);
    await req(po, "POST", `${S}/backlog/${it.id}/refine`);
    ids.push(it.id as string);
  }
  const dod = await req(dev, "GET", `${S}/dod`);
  const dodIds = ((dod.current as { criteria: { id: string }[] }).criteria).map((c) => c.id);
  const finish = async (base: string, id: string) => {
    await req(dev, "POST", `${base}/backlog/${id}/status`, { status: "in_progress" });
    await req(dev, "POST", `${base}/backlog/${id}/dod-checks`, { checked: dodIds });
    await req(dev, "POST", `${base}/backlog/${id}/done`);
  };
  async function sprint(base: string, start: string, end: string, goal: string, plan: string, chosen: string[]) {
    const sp = await req(dev, "POST", `${base}/sprints`, undefined, 201);
    await req(dev, "PATCH", `${base}/sprints/${sp.id}`, { goal, plan, startDate: start, endDate: end });
    for (const id of chosen) await req(dev, "POST", `${base}/sprints/${sp.id}/items`, { backlogItemId: id }, 201);
    await req(sm, "POST", `${base}/sprints/${sp.id}/start`, { heldOn: TODAY, durationMinutes: 120 });
    return sp.id as string;
  }
  async function closeSprint(base: string, sprintId: string, presented: string[], feedback: string, wentWell: string, toImprove: string) {
    await req(sm, "POST", `${base}/sprints/${sprintId}/review/open`);
    await req(sm, "POST", `${base}/sprints/${sprintId}/review`, {
      heldOn: TODAY, durationMinutes: 60, presentedItemIds: presented, feedback,
      backlogAdjustments: "Prioridades revisadas com o comercial",
    });
    await req(sm, "POST", `${base}/sprints/${sprintId}/retro/open`);
    await req(sm, "POST", `${base}/sprints/${sprintId}/retro`, {
      heldOn: TODAY, durationMinutes: 45, wentWell, toImprove,
      actions: [{ description: "Combinar critério de pronto antes da Planning", ownerPersonId: P.bianca }],
    });
    await req(sm, "POST", `${base}/sprints/${sprintId}/close`).catch(() => undefined);
  }
  // Sprint 1 (16 pontos, tudo Feito)
  const s1 = await sprint(S, day(-29), day(-16), "Representante entra no app e vê o catálogo do cliente", "Login, catálogo e carrinho", [ids[0]!, ids[1]!, ids[2]!]);
  for (const i of [0, 1, 2]) await finish(S, ids[i]!);
  await closeSprint(S, s1, [ids[0]!, ids[1]!, ids[2]!], "Representantes pediram busca por código do produto", "Pareamento no catálogo", "Ambiente de homologação instável");
  // Sprint 2 (13 pontos planejados, 10 Feitos; o modo offline volta ao backlog)
  const s2 = await sprint(S, day(-15), day(-2), "Pedido com crédito validado", "Crédito, histórico e modo offline", [ids[3]!, ids[5]!, ids[4]!]);
  for (const i of [3, 5]) await finish(S, ids[i]!);
  await req(dev, "POST", `${S}/backlog/${ids[4]}/status`, { status: "in_progress" });
  await closeSprint(S, s2, [ids[3]!, ids[5]!], "Gerentes querem ver o limite de crédito no pedido", "Validação diária com o PO", "Sincronização offline subestimada");
  // Sprint 3 em andamento
  await sprint(S, day(-1), day(12), "Representante vende sem internet", "Modo offline e aviso de estoque", [ids[4]!, ids[6]!, ids[7]!]);
  await finish(S, ids[6]!);
  await req(dev, "POST", `${S}/backlog/${ids[4]}/status`, { status: "in_progress" });

  // =====================================================================
  // 3) Híbrido: portal B2B com infraestrutura preditiva e portal ágil
  // =====================================================================
  log("Híbrido: DEMO-B2B");
  const b2b = await req(mgr, "POST", "/api/projects", {
    code: "DEMO-B2B", name: "Portal B2B para clientes", type: "hybrid", startDate: monday(-2),
    sponsorPersonId: P.helena, department: "Comercial", tags: ["portal", "clientes"],
    description: "Portal para clientes atacadistas consultarem pedidos, boletos e notas.",
  }, 201);
  const H = `/api/projects/${b2b.id}`;
  for (const k of ["pedro", "lucas", "bianca", "tiago"]) await req(mgr, "POST", `${H}/members`, { personId: P[k], role: "team_member" }, 201);
  await req(mgr, "PATCH", `${H}/charter`, {
    objective: "Clientes atacadistas consultarem pedidos, boletos e notas sem ligar para o comercial",
    justification: "40% das ligações do comercial são consultas de status",
    macroScope: "Infraestrutura em nuvem, integração com o ERP e portal web",
    outOfScope: "Pedido pelo portal (fase 2)",
    assumptions: "API de pedidos do ERP disponível",
    constraints: "Dados do cliente só no Brasil (LGPD)",
    keyMilestones: [{ name: "Portal no ar para 10 clientes piloto", date: day(60) }],
    estimatedBudget: 85000,
    keyStakeholders: "Comercial, financeiro, TI e clientes piloto",
    successCriteria: "Queda de 30% nas ligações de consulta em 3 meses",
  });
  await req(sponsor, "POST", `${H}/charter/approve`);
  await req(mgr, "POST", `${H}/phase/advance`);
  const hw = async (body: object) => (await req(mgr, "POST", `${H}/wbs`, body, 201)).id as string;
  const hPhase = await hw({ kind: "phase", name: "Portal B2B" });
  const hDel = await hw({ kind: "deliverable", parentId: hPhase, name: "Portal no ar para clientes piloto" });
  const hInfra = await hw({ kind: "work_package", parentId: hDel, name: "Infraestrutura e integração", responsiblePersonId: P.pedro, acceptanceCriteria: "Ambiente com backup e integração homologada" });
  const hPortal = await hw({ kind: "work_package", parentId: hDel, name: "Portal web (ágil)", responsiblePersonId: P.lucas, acceptanceCriteria: "Backlog do piloto entregue e aceito pelo PO" });
  const hT1 = (await req(mgr, "POST", `${H}/schedule/tasks`, { wbsNodeId: hInfra, name: "Provisionar ambiente em nuvem", durationDays: 5, plannedHours: 40, plannedCost: 4400, responsiblePersonId: P.pedro }, 201)).taskId as string;
  const hT2 = (await req(mgr, "POST", `${H}/schedule/tasks`, { wbsNodeId: hInfra, name: "Integrar pedidos e boletos do ERP", durationDays: 8, plannedHours: 64, plannedCost: 7680, responsiblePersonId: P.tiago }, 201)).taskId as string;
  await req(mgr, "POST", `${H}/schedule/dependencies`, { predecessorId: hT1, successorId: hT2, type: "fs", lagDays: 0 }, 201);
  const mode = await req(mgr, "POST", `${H}/wbs/${hPortal}/execution-mode`, { mode: "agile", durationDays: 30, plannedHours: 360, plannedCost: 43200 });
  await req(mgr, "POST", `${H}/schedule/dependencies`, { predecessorId: hT1, successorId: mode.blockTaskId, type: "fs", lagDays: 0 }, 201);
  await req(mgr, "POST", `${H}/packages/${hPortal}/team`, { productOwnerPersonId: P.lucas, scrumMasterPersonId: P.bianca, developerPersonIds: [P.tiago] });
  const HP = `${H}/packages/${hPortal}/scrum`;
  await req(sm, "POST", `${HP}/dod`, { criteria: ["Código revisado", "Testes passando", "Acessível por teclado"] }, 201);
  await req(mgr, "POST", `${H}/raci`, { wbsNodeId: hDel, personId: P.helena, letter: "a" });
  await req(mgr, "POST", `${H}/raci`, { wbsNodeId: hDel, personId: P.lucas, letter: "r" });
  await req(mgr, "POST", `${H}/risks/review`);
  await req(sponsor, "POST", `${H}/baseline/approve`);
  await req(mgr, "POST", `${H}/phase/advance`);
  const hSched = await req(mgr, "GET", `${H}/schedule`);
  const h1Start = (hSched.tasks as { id: string; plannedStart: string }[]).find((t) => t.id === hT1)!.plannedStart;
  await req(mgr, "POST", `${H}/schedule/tasks/${hT1}/progress`, { percent: 100, actualStart: h1Start, actualFinish: workday(h1Start, 4) });
  if (workday(h1Start, 5) <= T) {
    await req(mgr, "POST", `${H}/schedule/tasks/${hT2}/progress`, { percent: 40, actualStart: workday(h1Start, 5) });
    for (let d = workday(h1Start, 5); d <= T; d = workday(d, 1)) {
      await req(dev, "POST", "/api/time-entries", { projectId: b2b.id, taskId: hT2, workDate: d, hours: 4, description: "API de pedidos e boletos" }, 201);
    }
  }
  const pItems: string[] = [];
  for (const [title, estimate] of [["Login do cliente com CNPJ", 3], ["Lista de pedidos com status", 5], ["Segunda via de boleto", 3], ["Download de nota fiscal", 2]] as [string, number][]) {
    const it = await req(dev, "POST", `${HP}/backlog`, { title, kind: "story", estimate }, 201);
    await req(po, "POST", `${HP}/backlog/${it.id}/refine`);
    pItems.push(it.id as string);
  }
  const hDod = await req(dev, "GET", `${HP}/dod`);
  const hDodIds = ((hDod.current as { criteria: { id: string }[] }).criteria).map((c) => c.id);
  const hs = await req(dev, "POST", `${HP}/sprints`, undefined, 201);
  await req(dev, "PATCH", `${HP}/sprints/${hs.id}`, { goal: "Cliente piloto acompanha seus pedidos", plan: "Login e lista de pedidos", startDate: day(-3), endDate: day(10) });
  for (const id of pItems.slice(0, 3)) await req(dev, "POST", `${HP}/sprints/${hs.id}/items`, { backlogItemId: id }, 201);
  await req(sm, "POST", `${HP}/sprints/${hs.id}/start`, { heldOn: TODAY, durationMinutes: 90 });
  await req(dev, "POST", `${HP}/backlog/${pItems[0]}/status`, { status: "in_progress" });
  await req(dev, "POST", `${HP}/backlog/${pItems[0]}/dod-checks`, { checked: hDodIds });
  await req(dev, "POST", `${HP}/backlog/${pItems[0]}/done`);

  // =====================================================================
  // 4) Simples: convenção anual de vendas
  // =====================================================================
  log("Simples: DEMO-EVT");
  const evt = await req(mgr, "POST", "/api/projects", {
    code: "DEMO-EVT", name: "Convenção anual de vendas", type: "simple", responsiblePersonId: P.camila,
    department: "Marketing", startDate: day(-20), endDate: day(35), tags: ["evento"],
    description: "Encontro de 2 dias com 120 representantes e gerentes regionais.",
  }, 201);
  const V = `/api/projects/${evt.id}`;
  for (const k of ["camila", "rafael"]) await req(mgr, "POST", `${V}/members`, { personId: P[k], role: "team_member" }, 201).catch(() => undefined);
  const statuses = (await req(mgr, "GET", "/api/simple-statuses")) as unknown as { id: string; category: string }[];
  const st = (cat: string) => statuses.find((s) => s.category === cat)!.id;
  const simpleTask = async (name: string, groupName: string, resp: string, start: number, finishOff: number, status: string, pct: number | null, preds: string[] = []) =>
    ((await req(mgr, "POST", `${V}/tasks`, {
      name, groupName, responsiblePersonId: P[resp], plannedStart: day(start), plannedFinish: day(finishOff),
      simpleStatusId: st(status), percentComplete: pct, predecessorIds: preds,
    }, 201)).task as { id: string }).id;
  const v1 = await simpleTask("Definir data e local", "Planejamento", "camila", -20, -15, "completed", 100);
  const v2 = await simpleTask("Aprovar orçamento com a diretoria", "Planejamento", "rafael", -14, -10, "completed", 100, [v1]);
  const v3 = await simpleTask("Contratar hotel e buffet", "Logística", "camila", -9, 3, "in_progress", 70, [v2]);
  await simpleTask("Reservar passagens dos representantes", "Logística", "camila", -2, 10, "in_progress", 30, [v2]);
  await simpleTask("Enviar convites", "Comunicação", "camila", -6, -2, "in_progress", 50, [v2]);
  await simpleTask("Montar apresentações das regionais", "Conteúdo", "rafael", 5, 25, "not_started", 0, [v3]);
  await simpleTask("Contratar palestrante convidado", "Conteúdo", "camila", 0, 12, "not_started", 0);
  await simpleTask("Pesquisa de satisfação", "Pós-evento", "camila", 36, 40, "not_started", 0);

  // =====================================================================
  // 5) Quadro Operacional: service desk de TI, com histórico de 6 semanas
  // =====================================================================
  log("Quadro Operacional: Service Desk de TI");
  const board = await req(mgr, "POST", "/api/ops-boards", { name: "Service Desk de TI", department: "TI", wipEnforced: false }, 201);
  const B = `/api/ops-boards/${board.id}`;
  for (const k of ["andre", "tiago", "pedro"]) await req(mgr, "POST", `${B}/members`, { personId: P[k], role: "member" }, 201);
  const cols = (await req(mgr, "GET", B)).columns as { id: string; name: string; isDone: boolean }[];
  const todo = cols[0]!.id;
  const doing = cols.find((c) => !c.isDone && c.id !== todo)!.id;
  const done = cols.find((c) => c.isDone)!.id;
  const waiting = (await req(mgr, "POST", `${B}/columns`, { name: "Aguardando usuário", wipLimit: null, isDone: false }, 201)).id as string;
  await req(mgr, "POST", `${B}/columns/order`, { columnIds: [todo, doing, waiting, done] });
  await req(mgr, "PATCH", `/api/ops-columns/${doing}`, { wipLimit: 4 });
  type CardSpec = { title: string; requester: string; owner: string; priority: string; tags: string[]; created: number; started?: number; waited?: number; finished?: number };
  const cards: CardSpec[] = [
    { title: "Notebook do comercial não liga", requester: "Comercial", owner: "andre", priority: "high", tags: ["hardware"], created: -40, started: -40, finished: -37 },
    { title: "Criar acesso ao ERP para novo analista", requester: "Financeiro", owner: "andre", priority: "medium", tags: ["acesso"], created: -35, started: -34, finished: -34 },
    { title: "Impressora fiscal da expedição falhando", requester: "Logística", owner: "pedro", priority: "critical", tags: ["hardware", "expedição"], created: -30, started: -30, finished: -29 },
    { title: "VPN cai em home office", requester: "Comercial", owner: "pedro", priority: "high", tags: ["rede"], created: -25, started: -23, waited: -20, finished: -15 },
    { title: "Relatório de vendas lento", requester: "Diretoria", owner: "tiago", priority: "medium", tags: ["sistema"], created: -21, started: -14, finished: -6 },
    { title: "Trocar toner do RH", requester: "RH", owner: "andre", priority: "low", tags: ["suprimentos"], created: -12, started: -11, finished: -11 },
    { title: "E-mail do gerente regional sem sincronizar", requester: "Comercial", owner: "andre", priority: "high", tags: ["e-mail"], created: -6, started: -5 },
    { title: "Permissão de pasta da contabilidade", requester: "Contabilidade", owner: "pedro", priority: "medium", tags: ["acesso"], created: -4, started: -3, waited: -2 },
    { title: "Instalar leitor de código de barras no estoque", requester: "Logística", owner: "andre", priority: "medium", tags: ["hardware"], created: -2, started: -1 },
    { title: "Atualizar antivírus das estações da loja", requester: "TI", owner: "pedro", priority: "low", tags: ["segurança"], created: -1 },
    { title: "Novo ramal para a recepção", requester: "Administrativo", owner: "andre", priority: "low", tags: ["telefonia"], created: 0 },
  ];
  const timeline: { cardId: string; spec: CardSpec }[] = [];
  for (const c of cards) {
    const card = await req(mgr, "POST", `${B}/cards`, { title: c.title, requester: c.requester, ownerPersonId: P[c.owner], priority: c.priority, tags: c.tags }, 201);
    const cid = card.id as string;
    if (c.started !== undefined) await req(mgr, "POST", `/api/ops-cards/${cid}/move`, { columnId: doing });
    if (c.waited !== undefined) await req(mgr, "POST", `/api/ops-cards/${cid}/move`, { columnId: waiting });
    if (c.waited !== undefined && c.finished !== undefined) await req(mgr, "POST", `/api/ops-cards/${cid}/move`, { columnId: doing });
    if (c.finished !== undefined) await req(mgr, "POST", `/api/ops-cards/${cid}/move`, { columnId: done });
    timeline.push({ cardId: cid, spec: c });
  }
  // Histórico: os movimentos acabaram de ser gravados "agora"; para a demonstração
  // ter lead e cycle time realistas, as datas são recuadas como seria no uso real.
  await inOrg(async (c) => {
    await c.query("set local session_replication_role = replica");
    for (const { cardId, spec } of timeline) {
      const ts = (off: number, hour: number) => `${day(off)} ${String(hour).padStart(2, "0")}:00:00-03`;
      await c.query("update ops_card set created_at = $2::timestamptz, updated_at = $2::timestamptz where id = $1", [cardId, ts(spec.created, 9)]);
      const moves = await c.query<{ id: string; to_column_id: string }>(
        "select id, to_column_id from ops_card_move where card_id = $1 order by moved_at, id",
        [cardId],
      );
      const stamps = [ts(spec.created, 9)];
      if (spec.started !== undefined) stamps.push(ts(spec.started, 11));
      if (spec.waited !== undefined) stamps.push(ts(spec.waited, 15));
      if (spec.waited !== undefined && spec.finished !== undefined) stamps.push(ts(spec.finished, 10));
      if (spec.finished !== undefined) stamps.push(ts(spec.finished, 17));
      for (const [i, m] of moves.rows.entries()) {
        await c.query("update ops_card_move set moved_at = $2::timestamptz where id = $1", [m.id, stamps[Math.min(i, stamps.length - 1)]]);
      }
    }
  });

  if (!opts.skipExtras) await extras(P, { pmo, mgr, po, sm, dev }, {
    erp: erp.id as string, app2: app2.id as string, b2b: b2b.id as string, evt: evt.id as string,
    board: board.id as string, s1, s2, ids,
  }, true);

  // Saúde, aderência e avisos do dia, como a varredura faria.
  log("Calculando saúde e indicadores");
  await runDailySweep(opts.db, { orgIds: [orgId] });
  return demoResult();
}

function demoResult(): DemoResult {
  return {
    users: PEOPLE.filter((p) => p.user).map((p) => ({ username: p.user!.username, name: p.name, role: p.jobTitle })),
    projects: [
      { code: "DEMO-ERP", name: "Implantação do módulo financeiro do ERP", type: "Tradicional" },
      { code: "DEMO-APP", name: "App de pedidos para representantes", type: "Scrum" },
      { code: "DEMO-B2B", name: "Portal B2B para clientes", type: "Híbrido" },
      { code: "DEMO-EVT", name: "Convenção anual de vendas", type: "Simples" },
      { code: "DEMO-QUOTE", name: "Desenvolvimento do Quote", type: "Scrum (concluído)" },
    ],
    board: "Service Desk de TI",
  };
}

function dayFrom(iso: string, offset: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
