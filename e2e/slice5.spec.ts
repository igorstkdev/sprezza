// Fluxo da fatia 5a (Tradicional II): TAP aprovado → EAP completa com 2 tarefas → RACI com um "A" (TRD-03)
// → risco crítico (TRD-12) e revisão de riscos → o patrocinador aprova a baseline (G2) → Execução (TRD-04, TRD-14)
// → avanço (TRD-09) → despesa → EVM → change request aprovada pelo patrocinador (TRD-05, TRD-06) → baseline v2.
// A EAP, as tarefas e os membros são montados pela API da própria sessão; os passos-chave passam pela tela.
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia5/.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, PASSWORD, USERS } from "./env";

const CODE = "E2E-T5";
const NAME = "Projeto Tradicional II E2E";
const GESTOR_NAME = "Gustavo Gestor E2E";
const CAPTURAS = process.env.CAPTURAS === "1";

const CHARTER = {
  objective: "Implantar o novo ERP",
  justification: "Sistema atual sem suporte",
  macroScope: "Financeiro e compras",
  outOfScope: "RH",
  assumptions: "Fornecedor contratado",
  constraints: "Orçamento fechado",
  keyMilestones: [{ name: "Go-live", date: "2027-05-04" }],
  estimatedBudget: 250000,
  keyStakeholders: "Diretoria financeira",
  successCriteria: "Fechamento do mês no novo sistema",
};

const TODAY = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
/** Segunda-feira da semana de hoje: o projeto começa nela e as tarefas caem em dias úteis. */
function monday(): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() || 7) - 1));
  return d.toISOString().slice(0, 10);
}

async function login(page: Page, username: string) {
  await page.goto("/entrar");
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "Usuário", exact: true }).fill(username);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: /^Olá/ })).toBeVisible();
}

async function openProject(page: Page) {
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.getByTestId("project-panels").getByRole("link", { name: new RegExp(CODE) }).first().click();
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
}

async function apiCall(page: Page, method: "GET" | "POST" | "PATCH", url: string, data?: unknown) {
  const r = await page.request.fetch(url, { method, ...(method === "GET" ? {} : { data: data ?? {} }) });
  expect(r.ok(), `${method} ${url}: ${await r.text()}`).toBeTruthy();
  return r.json();
}

async function personId(page: Page, name: string): Promise<string> {
  const list = (await apiCall(page, "GET", "/api/persons")) as { id: string; name: string }[];
  return list.find((p) => p.name === name)!.id;
}

/** Captura nos dois temas (só com CAPTURAS=1); volta ao claro no fim. */
async function shoot(page: Page, name: string) {
  if (!CAPTURAS) return;
  const toasts = (display: string) =>
    page.evaluate((d) => document.querySelectorAll<HTMLElement>('[aria-live="polite"]').forEach((e) => (e.style.display = d)), display);
  await toasts("none");
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((th) => {
      document.documentElement.dataset.theme = th;
    }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `docs/design/capturas-fatia5/${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await toasts("");
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });
let projectId = "";
const tasks: Record<string, string> = {};

test("TRD-01 Gestor cria o Tradicional e a patrocinadora aprova o TAP; o Gestor avança para o Planejamento", async ({ page }) => {
  await login(page, USERS.gestor);
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.getByRole("button", { name: "Novo projeto" }).click();
  const create = page.getByRole("dialog", { name: "Novo projeto" });
  await create.getByText("Tradicional", { exact: true }).click();
  await create.getByLabel(/^Código/).fill(CODE);
  await create.getByLabel(/^Nome/).fill(NAME);
  await create.getByLabel(/^Patrocinador/).selectOption({ label: COLAB_NAME });
  await create.getByLabel(/^Data de início/).fill(monday());
  await create.getByRole("button", { name: "Criar projeto" }).click();
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
  projectId = page.url().split("/").pop()!;
  await apiCall(page, "PATCH", `/api/projects/${projectId}/charter`, CHARTER);

  await page.context().clearCookies();
  await login(page, USERS.colab);
  await openProject(page);
  await page.getByRole("button", { name: "Aprovar TAP" }).click();
  await expect(page.getByText(new RegExp(`Aprovado por ${COLAB_NAME}`))).toBeVisible();

  await page.context().clearCookies();
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Avançar para Planejamento" }).click();
  await expect(page.getByText("Projeto avançou de fase")).toBeVisible();
  await expect(page.getByRole("list", { name: "Fases do projeto" }).getByText("Planejamento")).toBeVisible();
});

test("TRD-02 TRD-03 a baseline mostra o que falta; TRD-04 a Execução recusa sem baseline", async ({ page }) => {
  await login(page, USERS.gestor);
  const gestor = await personId(page, GESTOR_NAME);
  const clara = await personId(page, COLAB_NAME);
  // Membros (colunas do RACI): o Gerente e a Clara.
  for (const [id, role] of [[gestor, "project_manager"], [clara, "team_member"]] as const) {
    await page.request.fetch(`/api/projects/${projectId}/members`, { method: "POST", data: { personId: id, role } });
  }
  const base = `/api/projects/${projectId}`;
  const phase = await apiCall(page, "POST", `${base}/wbs`, { kind: "phase", name: "Implantação" });
  const del = await apiCall(page, "POST", `${base}/wbs`, { kind: "deliverable", parentId: phase.id, name: "Sistema" });
  const pkg = await apiCall(page, "POST", `${base}/wbs`, {
    kind: "work_package",
    parentId: del.id,
    name: "Go-live",
    responsiblePersonId: gestor,
    acceptanceCriteria: "Operação assistida por 5 dias",
  });
  const t1 = await apiCall(page, "POST", `${base}/schedule/tasks`, {
    wbsNodeId: pkg.id, name: "Configurar o sistema", durationDays: 3, plannedHours: 24, plannedCost: 8000, responsiblePersonId: gestor,
  });
  const t2 = await apiCall(page, "POST", `${base}/schedule/tasks`, {
    wbsNodeId: pkg.id, name: "Treinar a equipe", durationDays: 4, plannedHours: 32, plannedCost: 12000, responsiblePersonId: gestor,
  });
  tasks.t1 = t1.taskId;
  tasks.t2 = t2.taskId;
  await apiCall(page, "POST", `${base}/schedule/dependencies`, { predecessorId: t1.taskId, successorId: t2.taskId, type: "fs", lagDays: 0 });

  await openProject(page);
  await tab(page, "Baseline e CR").click();
  const missing = page.getByTestId("baseline-missing");
  await expect(missing).toContainText("Riscos revisados pelo Gerente");
  await expect(missing).toContainText('exatamente um "A"');
  await expect(page.getByRole("button", { name: "Aprovar baseline" })).toHaveCount(0);
  await shoot(page, "03-baseline-pendencias");

  await page.getByRole("button", { name: "Avançar para Execução" }).click();
  await expect(page.getByText("TRD-04").first()).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: /^Baseline aprovada pelo patrocinador$/ })).toBeVisible();
});

test("TRD-03 RACI com um A por entrega; TRD-12 risco crítico exige dono e plano; Revisar riscos", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);

  // RACI: a entrega sem "A" fica em destaque; o segundo "A" é recusado.
  await tab(page, "RACI").click();
  const row = page.getByTestId("raci-row").filter({ hasText: "Sistema" });
  await expect(row).toHaveAttribute("data-gap", "true");
  await expect(row.getByText('Sem "A"')).toBeVisible();
  await shoot(page, "02-raci-pendente");
  await row.getByLabel(new RegExp(`^${GESTOR_NAME} em`)).selectOption({ label: "A" });
  await expect(row).toHaveAttribute("data-gap", "false");
  await row.getByLabel(new RegExp(`^${COLAB_NAME} em`)).selectOption({ label: "A" });
  await expect(page.getByRole("alert").getByText("TRD-03").first()).toBeVisible();
  await expect(row.getByLabel(new RegExp(`^${COLAB_NAME} em`))).toHaveValue("");
  await row.getByLabel(new RegExp(`^${COLAB_NAME} em`)).selectOption({ label: "C" });
  await expect(row.getByLabel(new RegExp(`^${COLAB_NAME} em`))).toHaveValue("c");
  await shoot(page, "02-raci");

  // Riscos: score 25 sem dono nem plano é recusado (TRD-12).
  await tab(page, "Governança").click();
  await tab(page, "Riscos").click();
  await expect(page.getByTestId("risk-review")).toContainText("ainda não foram revisados");
  await page.getByRole("button", { name: "Registrar risco" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel(/^Risco\b/).fill("Atraso do fornecedor");
  await dlg.getByLabel("Probabilidade (1 a 5)").selectOption("5");
  await dlg.getByLabel("Impacto (1 a 5)").selectOption("5");
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(dlg.getByText("TRD-12")).toBeVisible();
  await dlg.getByLabel("Dono", { exact: true }).selectOption({ label: GESTOR_NAME });
  await dlg.getByLabel("Estratégia").selectOption({ label: "Mitigar" });
  await dlg.getByLabel("Plano de resposta").fill("Segundo fornecedor homologado");
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Risco salvo")).toBeVisible();
  await expect(page.getByRole("row", { name: /Atraso do fornecedor/ }).getByText("Crítico")).toBeVisible();
  await expect(page.getByText(/Houve mudança nos riscos/)).toBeVisible();

  await page.getByRole("button", { name: "Revisar riscos" }).click();
  await expect(page.getByTestId("risk-review")).toContainText(`Última revisão: ${GESTOR_NAME}`);
  await expect(page.getByText(/Houve mudança nos riscos/)).toHaveCount(0);
  await shoot(page, "01-riscos");
});

test("TRD-02 TRD-03 o patrocinador aprova a baseline na tela (G2)", async ({ page }) => {
  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "Baseline e CR").click();
  await expect(page.getByTestId("baseline-missing")).toHaveCount(0);
  await page.getByRole("button", { name: "Aprovar baseline" }).click();
  await expect(page.getByText("Baseline aprovada", { exact: true })).toBeVisible();
  const versions = page.getByTestId("baseline-version");
  await expect(versions).toHaveCount(1);
  await expect(versions.first()).toContainText("v1");
  await expect(versions.first()).toContainText(/R\$\s*20\.000,00/);
});

test("TRD-04 TRD-14 TRD-09 Gerente avança para a Execução e lança avanço; despesa e EVM na tela", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Avançar para Execução" }).click();
  await expect(page.getByText("Projeto avançou de fase")).toBeVisible();
  await expect(page.getByRole("button", { name: "Avançar para Encerramento" })).toBeVisible();

  // G3: sem aceite da entrega, a recusa TRD-14 explica o que falta.
  await page.getByRole("button", { name: "Avançar para Encerramento" }).click();
  await expect(page.getByText("TRD-14").first()).toBeVisible();
  await expect(page.getByText("Entrega 1.1 Sistema: aceite ou cancelamento por change request")).toBeVisible();

  // Cronograma na Execução: avanço com início real hoje e 30%.
  await tab(page, "Cronograma").click();
  const grid = page.getByRole("table", { name: "Cronograma" });
  await expect(grid.getByText("Início real", { exact: true })).toBeVisible();
  await expect(page.getByTestId("baselined-notice")).toContainText("TRD-05");
  await expect(grid.getByLabel(/^Duração \(dias úteis\) /).first()).toBeDisabled();

  // TRD-09: percentual sem início real é recusado.
  await grid.getByRole("button", { name: "Lançar avanço: Configurar o sistema" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Percentual concluído (0 a 100)").fill("30");
  await dlg.getByRole("button", { name: "Lançar avanço" }).click();
  await expect(dlg.getByText("TRD-09")).toBeVisible();
  await dlg.getByLabel("Início real").fill(TODAY);
  await dlg.getByRole("button", { name: "Lançar avanço" }).click();
  await expect(page.getByText("Avanço lançado")).toBeVisible();
  const r1 = grid.getByRole("row", { name: /Configurar o sistema/ });
  await expect(r1).toContainText("30%");
  await expect(r1).toContainText(TODAY.split("-").reverse().join("/"));
  await shoot(page, "04-cronograma-execucao");

  // Atalho do aviso de baseline.
  await page.getByRole("button", { name: "Abrir Baseline e CR" }).click();
  await expect(tab(page, "Baseline e CR")).toHaveAttribute("aria-selected", "true");

  // Despesa (entra no AC).
  await tab(page, "Horas").click();
  await page.getByRole("button", { name: "Lançar despesa" }).click();
  const exp = page.getByRole("dialog");
  await exp.getByLabel("Valor (R$)").fill("250,00");
  await exp.getByLabel(/^Descrição/).fill("Licença do módulo fiscal");
  await exp.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Despesa lançada")).toBeVisible();
  await expect(page.getByRole("row", { name: /Licença do módulo fiscal/ })).toContainText(/R\$\s*250,00/);

  // EVM: cartões com a baseline v1.
  await tab(page, "EVM").click();
  await expect(page.getByText("PV · Valor planejado")).toBeVisible();
  await expect(page.getByTestId("kpi")).toHaveCount(10);
  await expect(page.getByTestId("kpi").filter({ hasText: "EV · Valor agregado" })).toContainText(/R\$\s*2\.400,00/);
  await expect(page.getByTestId("kpi").filter({ hasText: "AC · Custo real" })).toContainText(/R\$\s*250,00/);
  await expect(page.getByTestId("kpi").filter({ hasText: "CPI · Custo" })).toContainText("9,6000");
  await expect(page.getByTestId("scurve")).toBeVisible();
  await page.waitForTimeout(500);
  await shoot(page, "05-evm");
});

test("TRD-05 TRD-06 change request: impacto calculado, só o patrocinador aprova, gera a baseline v2", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);
  await tab(page, "Baseline e CR").click();
  await page.getByRole("button", { name: "Nova change request" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Título").fill("Ampliar o treinamento");
  await dlg.getByLabel("Descrição", { exact: true }).fill("Treinamento de 4 para 6 dias");
  await dlg.getByLabel("Justificativa").fill("Equipe maior que o previsto");
  await dlg.getByRole("button", { name: "Adicionar operação" }).click();
  await dlg.getByLabel("Tarefa", { exact: true }).selectOption(tasks.t2!);
  await dlg.getByLabel("Duração (dias úteis)").fill("6");
  await shoot(page, "06-cr-editor");
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Change request salva")).toBeVisible();

  const card = page.getByTestId("cr-card").first();
  await expect(card).toContainText("Rascunho");
  await expect(card).toContainText("+2 dias úteis");
  await card.getByRole("button", { name: "Submeter" }).click();
  await expect(card).toContainText("Submetida");
  await expect(card.getByTestId("cr-sponsor")).toContainText("Exige aprovação do patrocinador (TRD-06)");
  await expect(card.getByRole("button", { name: "Aprovar", exact: true })).toHaveCount(0);
  await shoot(page, "07-cr-submetida");

  await page.context().clearCookies();
  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "Baseline e CR").click();
  await page.getByTestId("cr-card").first().getByRole("button", { name: "Aprovar", exact: true }).click();
  const decide = page.getByRole("dialog");
  await decide.getByRole("button", { name: "Aprovar", exact: true }).click();
  // Sem nota o campo obrigatório impede o envio.
  await expect(decide).toBeVisible();
  await decide.getByLabel("Nota da decisão (obrigatória)").fill("Aceito o novo prazo");
  await decide.getByRole("button", { name: "Aprovar", exact: true }).click();
  await expect(page.getByText("Decisão registrada")).toBeVisible();
  await expect(page.getByTestId("cr-card").first()).toContainText("Gerou a baseline v2");
  await expect(page.getByTestId("baseline-version")).toHaveCount(2);

  // Comparação v1 × v2: a duração da tarefa mudou e o término também.
  await expect(page.getByTestId("compare-row").first()).toBeVisible();
  await expect(page.locator('[data-diff="true"]').first()).toBeVisible();
  await shoot(page, "08-baseline-cr-v2");
});
