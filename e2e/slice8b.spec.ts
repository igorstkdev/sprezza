// Fluxos da fatia 8b (Documentos, Gates, Canvas, comprovantes):
// (a) Simples: o membro sobe um documento, sobe nova versão (FER-05), o histórico mostra v2 e v1 e o
//     download de v1 devolve o conteúdo original.
// (b) Tradicional na Iniciação: o Gerente preenche o Canvas, gera o rascunho do TAP e vê os campos no TAP.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, PASSWORD, USERS } from "./env";

const CODE = "E2E-DOC";
const NAME = "Arquivo de contratos E2E";
const CODE2 = "E2E-CNV";
const NAME2 = "Projeto com Canvas E2E";
const GESTOR_NAME = "Gustavo Gestor E2E";
const TODAY = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function monday(): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() || 7) - 1));
  return d.toISOString().slice(0, 10);
}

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

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

test("FER-05 Simples: membro sobe documento e nova versão; histórico mostra v2 e v1; download de v1 devolve o original", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const created = await apiCall(page, "POST", "/api/projects", { code: CODE, name: NAME, type: "simple", department: "Jurídico" });
  const clara = await personId(page, COLAB_NAME);
  await apiCall(page, "POST", `/api/projects/${created.id}/members`, { personId: clara, role: "team_member" });

  await login(page, USERS.colab);
  await openProject(page, CODE, NAME);
  await tab(page, "Governança").click();
  await tab(page, "Documentos").click();

  await page.getByRole("button", { name: "Novo documento" }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByLabel(/^Título/).fill("Contrato de locação");
  await dlg.getByLabel("Pasta").fill("Contratos");
  await dlg.getByLabel(/^Arquivo/).setInputFiles({ name: "contrato-v1.txt", mimeType: "text/plain", buffer: Buffer.from("conteudo original v1") });
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Documento salvo")).toBeVisible();
  const row = page.getByRole("row", { name: /Contrato de locação/ });
  await expect(row).toContainText("v1");

  await page.getByRole("button", { name: "Nova versão: Contrato de locação" }).click();
  dlg = page.getByRole("dialog");
  await expect(dlg.getByText("as anteriores continuam disponíveis")).toBeVisible();
  await dlg.getByLabel(/^Arquivo/).setInputFiles({ name: "contrato-v2.txt", mimeType: "text/plain", buffer: Buffer.from("conteudo revisado v2") });
  await dlg.getByRole("button", { name: "Nova versão" }).click();
  await expect(page.getByText("Versão v2 enviada")).toBeVisible();
  await expect(page.getByRole("row", { name: /Contrato de locação/ })).toContainText("v2");

  await page.getByRole("button", { name: /Mostrar versões: Contrato de locação/ }).click();
  const history = page.getByRole("table", { name: /Histórico de versões: Contrato de locação/ });
  await expect(history.getByRole("row", { name: /v2/ })).toBeVisible();
  await expect(history.getByRole("row", { name: /v1/ })).toBeVisible();

  const href = await history.getByRole("link", { name: "Baixar Contrato de locação v1" }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.ok()).toBeTruthy();
  expect((await res.body()).toString()).toBe("conteudo original v1");
});

test("TRD-01 Tradicional na Iniciação: o Gerente preenche o Canvas, gera o rascunho do TAP e vê os campos no TAP", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const gestor = await personId(page, GESTOR_NAME);
  const clara = await personId(page, COLAB_NAME);
  const created = await apiCall(page, "POST", "/api/projects", {
    code: CODE2, name: NAME2, type: "traditional", startDate: monday(), sponsorPersonId: clara,
  });
  await page.request.fetch(`/api/projects/${created.id}/members`, { method: "POST", data: { personId: gestor, role: "project_manager" } });

  await login(page, USERS.gestor);
  await openProject(page, CODE2, NAME2);
  await tab(page, "Canvas").click();
  await page.getByLabel("Justificativas", { exact: true }).fill("Contrato atual vence em seis meses");
  await page.getByLabel("Objetivo SMART", { exact: true }).fill("Assinar novo contrato até o fim do trimestre");
  await page.getByLabel("Produto", { exact: true }).fill("Contrato revisado");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText("Canvas salvo")).toBeVisible();

  await page.getByRole("button", { name: "Gerar rascunho do TAP" }).click();
  await expect(page.getByText(/Preencheu \d+ campos? vazios? do TAP; o que já estava digitado não mudou/)).toBeVisible();

  await tab(page, "TAP").click();
  await expect(page.getByLabel("Objetivo", { exact: true })).not.toHaveValue("");
  await expect(page.getByLabel("Justificativa", { exact: true })).not.toHaveValue("");
});
