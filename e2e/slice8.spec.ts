// Fluxo da fatia 8a (Ferramentas de gestão) num projeto Simples:
// risco → ocorrido (FER-01, pede a issue; TRD-13 recusa crítica sem prazo) → issue crítica com sugestão de
// Ishikawa (FER-02) → fechar sem ação recusado (FER-03) → análise fechada com ação → lição → decisão manual →
// projeto parecido mostra a lição em "Lições de outros projetos" (FER-07).
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia8/.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, PASSWORD, USERS } from "./env";

const CODE = "E2E-GOV";
const NAME = "Mudança de escritório E2E";
const CODE2 = "E2E-GOV2";
const NAME2 = "Reforma do andar E2E";
const GESTOR_NAME = "Gustavo Gestor E2E";
const CAPTURAS = process.env.CAPTURAS === "1";
const TODAY = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

async function login(page: Page, username: string) {
  await page.context().clearCookies();
  await page.goto("/entrar");
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "Usuário", exact: true }).fill(username);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: /^Olá/ })).toBeVisible();
}

async function apiLogin(page: Page, username: string) {
  await page.context().clearCookies();
  const r = await page.request.post("/api/auth/login", { data: { username, password: PASSWORD } });
  expect(r.ok(), await r.text()).toBeTruthy();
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

async function openProject(page: Page, code: string, name: string) {
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.getByTestId("project-panels").getByRole("link", { name: new RegExp(code) }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function shoot(page: Page, name: string) {
  if (!CAPTURAS) return;
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((th) => {
      document.documentElement.dataset.theme = th;
    }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `docs/design/capturas-fatia8/${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

test("FER-01 risco ocorrido pede os dados da issue; crítica sem prazo é recusada (TRD-13) e depois a issue nasce vinculada", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const created = await apiCall(page, "POST", "/api/projects", {
    code: CODE, name: NAME, type: "simple", department: "Facilities", tags: ["obra"],
  });
  const clara = await personId(page, COLAB_NAME);
  await apiCall(page, "POST", `/api/projects/${created.id}/members`, { personId: clara, role: "team_member" });

  await login(page, USERS.gestor);
  await openProject(page, CODE, NAME);
  await tab(page, "Governança").click();
  await tab(page, "Riscos").click();
  await page.getByRole("button", { name: "Registrar risco" }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByLabel(/^Risco/).fill("Fornecedor de móveis atrasar");
  await dlg.getByLabel("Categoria").fill("Fornecedores");
  await dlg.getByLabel("Dono").selectOption({ label: GESTOR_NAME });
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Risco salvo")).toBeVisible();

  await page.getByRole("button", { name: "Editar risco: R-001" }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("Situação").selectOption({ label: "Ocorrido" });
  await dlg.getByRole("button", { name: "Salvar" }).click();
  const occ = page.getByRole("dialog", { name: "Risco ocorrido: criar issue" });
  await expect(occ.getByLabel("Título da issue")).toHaveValue("Fornecedor de móveis atrasar");
  await occ.getByLabel("Prioridade").selectOption({ label: "Crítica" });
  await occ.getByRole("button", { name: "Marcar como ocorrido e criar issue" }).click();
  await expect(occ.getByText("TRD-13")).toBeVisible();
  await occ.getByLabel("Prazo").fill(TODAY);
  await occ.getByRole("button", { name: "Marcar como ocorrido e criar issue" }).click();
  await expect(page.getByRole("row", { name: /R-001/ })).toContainText("ISS-001");
  await shoot(page, "riscos");
});

test("FER-02 FER-03 issue crítica sugere Ishikawa; fechar sem ação é recusado; com ação, responsável e prazo fecha", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page, CODE, NAME);
  await tab(page, "Governança").click();
  await tab(page, "Issues").click();
  const row = page.getByRole("row", { name: /ISS-001/ });
  await expect(row).toContainText("Issue crítica: analisar causa raiz");
  await row.getByRole("button", { name: "Abrir Ishikawa" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByLabel("Problema")).toHaveValue("Fornecedor de móveis atrasar");
  await dlg.getByRole("button", { name: "Fechar análise" }).click();
  await expect(dlg.getByText("FER-03")).toBeVisible();
  await expect(dlg.getByText("Responsável pela ação").last()).toBeVisible();
  await shoot(page, "ishikawa-recusa");

  await dlg.getByLabel("Causa confirmada").fill("Pedido de compra feito sem dono definido");
  await dlg.getByLabel("Ação corretiva").fill("Definir o dono das compras no RACI do projeto");
  await dlg.getByLabel("Responsável pela ação").selectOption({ label: GESTOR_NAME });
  await dlg.getByLabel("Prazo da ação").fill(TODAY);
  await dlg.getByRole("button", { name: "Fechar análise" }).click();
  await expect(page.getByText("Análise fechada").first()).toBeVisible();
  await page.getByRole("button", { name: "Ver Ishikawa: ISS-001" }).click();
  await expect(page.getByRole("dialog").getByText("Fechada", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Fechar análise" })).toHaveCount(0);
  await shoot(page, "ishikawa-fechada");
});

test("Lição e decisão registradas; FER-07 projeto parecido mostra a lição em 'Lições de outros projetos'", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const list = (await apiCall(page, "GET", "/api/projects")) as { id: string; code: string }[];
  const p = list.find((x) => x.code === CODE)!;
  await apiCall(page, "POST", `/api/projects/${p.id}/lessons`, {
    situation: "Compra de móveis sem dono atrasou a mudança",
    impact: "Duas semanas de atraso",
    recommendation: "Definir o dono das compras no início",
    tags: ["compras"],
  });

  await login(page, USERS.gestor);
  await openProject(page, CODE, NAME);
  await tab(page, "Governança").click();
  await tab(page, "Decisões").click();
  await page.getByRole("button", { name: "Registrar decisão" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Título").fill("Data da mudança");
  await dlg.getByLabel(/^Decisão/).fill("Mudar no fim de semana");
  await dlg.getByLabel("Data").fill(TODAY);
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Decisão salva")).toBeVisible();
  await expect(page.getByRole("row", { name: /DEC-001/ })).toContainText("Data da mudança");
  await shoot(page, "decisoes");

  await apiCall(page, "POST", "/api/projects", { code: CODE2, name: NAME2, type: "simple", department: "facilities" });
  await openProject(page, CODE2, NAME2);
  await tab(page, "Governança").click();
  await tab(page, "Lições").click();
  await expect(page.getByText("Lições de outros projetos")).toBeVisible();
  await expect(page.getByText("Compra de móveis sem dono atrasou a mudança")).toBeVisible();
  await expect(page.getByText("Mesmo departamento").first()).toBeVisible();
  await shoot(page, "licoes-sugeridas");
});
