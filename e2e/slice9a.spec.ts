// Fluxos da fatia 9a (saúde, alertas):
// (a) o Responsável do Simples declara a saúde com justificativa, vê a calculada e a declarada lado a lado
//     e retira a declaração, também com justificativa;
// (b) o dono reconhece um alerta de tarefa vencida (SIM-03); ele continua entre os abertos até a tarefa
//     ser concluída, e então vai para os resolvidos.
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

const CODE = "E2E-SAU";
const NAME = "Saúde e alertas E2E";
const REASON = "Fornecedor confirmou a entrega amanhã";
const TODAY = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function shift(days: number): string {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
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

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

let projectId = "";
let taskId = "";

test("§8 Responsável declara a saúde com justificativa; calculada e declarada aparecem juntas", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const p = await apiCall(page, "POST", "/api/projects", { code: CODE, name: NAME, type: "simple" });
  projectId = p.id;
  await page.goto(`/projetos/${projectId}`);
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
  await expect(page.getByText("Calculada", { exact: true })).toBeVisible();
  await expect(page.getByText("Sem declaração")).toBeVisible();

  await page.getByRole("button", { name: "Declarar saúde" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nível").selectOption("amber");
  await dlg.getByLabel("Justificativa").fill(REASON);
  await dlg.getByRole("button", { name: "Declarar", exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText(REASON)).toBeVisible();
  await expect(page.getByText("Declarada", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/slice9a-saude.png" });

  // Retirar também pede justificativa (decisão do Igor, 09/12/2026).
  await page.getByRole("button", { name: "Retirar declaração" }).click();
  const wd = page.getByRole("dialog");
  await wd.getByLabel("Justificativa").fill("Entrega confirmada pelo fornecedor");
  await wd.getByRole("button", { name: "Retirar declaração" }).click();
  await expect(wd).toBeHidden();
  await expect(page.getByText("Sem declaração")).toBeVisible();
});

test("§8.2 dono reconhece o alerta; ele continua aberto até a tarefa ser concluída", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const y = shift(-1);
  const t = await apiCall(page, "POST", `/api/projects/${projectId}/tasks`, { name: "Contratar mudança E2E", plannedStart: y, plannedFinish: y });
  taskId = t.task.id;

  await page.goto("/alertas");
  const row = page.getByRole("row", { name: /Contratar mudança E2E/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Reconhecer" }).click();
  await expect(row.getByText(/Reconhecido por/)).toBeVisible();
  await expect(row.getByRole("button", { name: "Reconhecer" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/slice9a-alertas.png" });

  const statuses = (await apiCall(page, "GET", "/api/simple-statuses")) as { id: string; category: string }[];
  await apiCall(page, "PATCH", `/api/projects/${projectId}/tasks/${taskId}`, {
    simpleStatusId: statuses.find((s) => s.category === "completed")!.id,
  });
  await page.reload();
  await expect(page.getByRole("row", { name: /Contratar mudança E2E/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "Resolvidos" }).click();
  await expect(page.getByRole("row", { name: /Contratar mudança E2E/ })).toBeVisible();
});
