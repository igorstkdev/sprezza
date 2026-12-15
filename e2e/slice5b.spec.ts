// Fluxo da fatia 5b (Tradicional II, encerramento): Execução com duas entregas → G3 recusado (TRD-14)
// → entrega 2 cancelada por CR → tarefas concluídas → a patrocinadora registra o aceite na EAP (TRD-10)
// → Encerramento → issue crítica sem prazo recusada (TRD-13) → encerrar sem lição recusado (TRD-15)
// → lição, risco e issue encerrados, termo aprovado pela patrocinadora → projeto Encerrado.
// O plano e a Execução são montados pela API da própria sessão; os passos-chave passam pela tela.
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia5b/.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, PASSWORD, USERS } from "./env";

const CODE = "E2E-FIM";
const NAME = "Projeto Encerramento E2E";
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
function monday(): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() || 7) - 1));
  return d.toISOString().slice(0, 10);
}

async function login(page: Page, username: string) {
  // A preparação loga pela API: sem limpar, /entrar redireciona para a sessão aberta.
  await page.context().clearCookies();
  await page.goto("/entrar");
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "Usuário", exact: true }).fill(username);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: /^Olá/ })).toBeVisible();
}

/** Troca de usuário só pela API (passos de preparação). */
async function apiLogin(page: Page, username: string) {
  await page.context().clearCookies();
  const r = await page.request.post("/api/auth/login", { data: { username, password: PASSWORD } });
  expect(r.ok(), await r.text()).toBeTruthy();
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
    await page.screenshot({ path: `docs/design/capturas-fatia5b/${name}-${theme}.png`, fullPage: true });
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
const ids: Record<string, string> = {};

test("TRD-14 preparo pela API até a Execução com duas entregas; o G3 recusa e lista as entregas", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const gestor = await personId(page, GESTOR_NAME);
  const clara = await personId(page, COLAB_NAME);
  const created = await apiCall(page, "POST", "/api/projects", {
    code: CODE, name: NAME, type: "traditional", startDate: monday(), sponsorPersonId: clara,
  });
  projectId = created.id;
  const base = `/api/projects/${projectId}`;
  await apiCall(page, "PATCH", `${base}/charter`, CHARTER);
  await apiLogin(page, USERS.colab);
  await apiCall(page, "POST", `${base}/charter/approve`);
  await apiLogin(page, USERS.gestor);
  await apiCall(page, "POST", `${base}/phase/advance`);
  await page.request.fetch(`${base}/members`, { method: "POST", data: { personId: gestor, role: "project_manager" } });
  await page.request.fetch(`${base}/members`, { method: "POST", data: { personId: clara, role: "team_member" } });

  const phase = await apiCall(page, "POST", `${base}/wbs`, { kind: "phase", name: "Implantação" });
  const d1 = await apiCall(page, "POST", `${base}/wbs`, { kind: "deliverable", parentId: phase.id, name: "Sistema" });
  const d2 = await apiCall(page, "POST", `${base}/wbs`, { kind: "deliverable", parentId: phase.id, name: "Treinamento" });
  ids.d2 = d2.id;
  const p1 = await apiCall(page, "POST", `${base}/wbs`, {
    kind: "work_package", parentId: d1.id, name: "Go-live", responsiblePersonId: gestor, acceptanceCriteria: "Operação assistida",
  });
  const p2 = await apiCall(page, "POST", `${base}/wbs`, {
    kind: "work_package", parentId: d2.id, name: "Turmas", responsiblePersonId: gestor, acceptanceCriteria: "Lista de presença",
  });
  const t1 = await apiCall(page, "POST", `${base}/schedule/tasks`, {
    wbsNodeId: p1.id, name: "Configurar o sistema", durationDays: 2, plannedHours: 16, plannedCost: 4000, responsiblePersonId: gestor,
  });
  await apiCall(page, "POST", `${base}/schedule/tasks`, {
    wbsNodeId: p2.id, name: "Dar as turmas", durationDays: 2, plannedHours: 16, plannedCost: 2000, responsiblePersonId: gestor,
  });
  ids.t1 = t1.taskId;
  await apiCall(page, "POST", `${base}/raci`, { wbsNodeId: d1.id, personId: clara, letter: "a" });
  await apiCall(page, "POST", `${base}/raci`, { wbsNodeId: d2.id, personId: gestor, letter: "a" });
  await apiCall(page, "POST", `${base}/risks`, { title: "Atraso do fornecedor", probability: 2, impact: 2 });
  await apiCall(page, "POST", `${base}/risks/review`);
  await apiLogin(page, USERS.colab);
  await apiCall(page, "POST", `${base}/baseline/approve`);
  await apiLogin(page, USERS.gestor);
  await apiCall(page, "POST", `${base}/phase/advance`);

  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Avançar para Encerramento" }).click();
  await expect(page.getByText("TRD-14").first()).toBeVisible();
  await expect(page.getByText("Entrega 1.1 Sistema: aceite ou cancelamento por change request")).toBeVisible();
  await expect(page.getByText("Entrega 1.2 Treinamento: aceite ou cancelamento por change request")).toBeVisible();
  await shoot(page, "01-g3-pendente");
});

test("TRD-14 TRD-10 a CR cancela uma entrega; com as tarefas concluídas a patrocinadora registra o aceite na EAP", async ({ page }) => {
  const base = `/api/projects/${projectId}`;
  await apiLogin(page, USERS.gestor);
  const cr = await apiCall(page, "POST", `${base}/change-requests`, {
    title: "Cancelar o treinamento", description: "O cliente fará o treinamento", justification: "Mudança de contrato",
    operations: [{ op: "cancel_deliverable", wbsNodeId: ids.d2 }],
  });
  await apiCall(page, "POST", `${base}/change-requests/${cr.id}/submit`);
  await apiLogin(page, USERS.colab);
  await apiCall(page, "POST", `${base}/change-requests/${cr.id}/approve`, { note: "De acordo" });

  // TRD-10: com a tarefa aberta, o aceite é recusado e a tarefa aparece no BlockedPanel.
  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "EAP").click();
  await expect(page.getByText("Cancelada pela CR-001")).toBeVisible();
  await page.getByRole("button", { name: "Registrar aceite" }).click();
  await expect(page.getByText("TRD-10").first()).toBeVisible();
  await expect(page.getByText(/Configurar o sistema: Não iniciada/)).toBeVisible();

  await apiLogin(page, USERS.gestor);
  await apiCall(page, "POST", `${base}/schedule/tasks/${ids.t1}/progress`, { actualStart: TODAY, percent: 100, actualFinish: TODAY });

  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "EAP").click();
  await page.getByRole("button", { name: "Registrar aceite" }).click();
  await expect(page.getByText(new RegExp(`Aceita por ${COLAB_NAME}`))).toBeVisible();
  await expect(page.getByText("Concluído", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Registrar aceite" })).toHaveCount(0);
  await shoot(page, "02-eap-aceite");
});

test("TRD-14 TRD-13 Encerramento abre; issue crítica sem prazo é recusada na tela", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Avançar para Encerramento" }).click();
  await expect(page.getByText("Projeto avançou de fase")).toBeVisible();
  await expect(page.getByRole("button", { name: "Encerrar projeto" })).toBeVisible();

  await tab(page, "Governança").click();
  await tab(page, "Issues").click();
  await page.getByRole("button", { name: "Registrar issue" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel(/^Título/).fill("Ambiente de produção instável");
  await dlg.getByLabel("Prioridade").selectOption({ label: "Crítica" });
  await dlg.getByLabel("Responsável").selectOption({ label: GESTOR_NAME });
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(dlg.getByText("TRD-13")).toBeVisible();
  await expect(dlg.getByText("Prazo", { exact: true }).last()).toBeVisible();
  await dlg.getByLabel("Prazo").fill(TODAY);
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Issue salva")).toBeVisible();
  await expect(page.getByRole("row", { name: /Ambiente de produção instável/ })).toContainText("ISS-001");
  await shoot(page, "03-issues");
});

test("TRD-15 encerrar sem lição é recusado; lição, riscos e issues encerrados e termo aprovado encerram o projeto", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Encerrar projeto" }).click();
  await expect(page.getByText("TRD-15").first()).toBeVisible();
  await expect(page.getByText("Ao menos uma lição aprendida").first()).toBeVisible();

  // Lição pela tela.
  await tab(page, "Governança").click();
  await tab(page, "Lições").click();
  await page.getByRole("button", { name: "Registrar lição" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel(/^Situação/).fill("Fornecedor atrasou a entrega do ambiente");
  await dlg.getByLabel(/^Impacto/).fill("Uma semana de atraso");
  await dlg.getByLabel(/^Recomendação/).fill("Prever multa contratual");
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Lição salva")).toBeVisible();
  await expect(page.getByRole("row", { name: /Fornecedor atrasou/ })).toContainText("LIC-001");
  await shoot(page, "04-licoes");

  // Risco e issue encerrados pela API.
  const base = `/api/projects/${projectId}`;
  const { risks } = (await apiCall(page, "GET", `${base}/risks`)) as { risks: { id: string }[] };
  await apiCall(page, "PATCH", `${base}/risks/${risks[0]!.id}`, { status: "transferred", transferredTo: "Operação de TI" });
  const issues = (await apiCall(page, "GET", `${base}/issues`)) as { id: string }[];
  await apiCall(page, "PATCH", `${base}/issues/${issues[0]!.id}`, { status: "closed", resolution: "Servidor substituído" });

  // Termo: o Gerente redige.
  await tab(page, "Encerramento").click();
  await expect(page.getByText("Termo de encerramento aprovado pelo patrocinador")).toBeVisible();
  await page.getByLabel("Resumo do projeto").fill("ERP implantado na matriz");
  await page.getByLabel("Resultados × objetivos").fill("Objetivos atingidos; treinamento ficou com o cliente");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByText("Termo salvo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Aprovar termo" })).toHaveCount(0);
  await shoot(page, "05-encerramento-rascunho");

  // A patrocinadora aprova.
  await page.context().clearCookies();
  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "Encerramento").click();
  await page.getByRole("button", { name: "Aprovar termo" }).click();
  await expect(page.getByText(new RegExp(`Aprovado por ${COLAB_NAME}`))).toBeVisible();
  await expect(page.getByText("Tudo pronto para encerrar")).toBeVisible();

  // O Gerente encerra (G4).
  await page.context().clearCookies();
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Encerrar projeto" }).click();
  await expect(page.getByText("Projeto avançou de fase")).toBeVisible();
  await expect(page.getByRole("button", { name: "Encerrar projeto" })).toHaveCount(0);
  const p = await apiCall(page, "GET", `/api/projects/${projectId}`);
  expect(p).toMatchObject({ status: "closed", phase: "closed" });
  await tab(page, "Encerramento").click();
  await shoot(page, "06-encerrado");
});
