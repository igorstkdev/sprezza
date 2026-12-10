// Fluxos da fatia 11 (Quadro Operacional, §6.2):
// (a) o Gestor cria um quadro pela tela; o Colaborador membro cria cartão e o leva
//     até "Concluído"; a aba Métricas mostra lead e cycle calculados e a vazão;
// (b) com o WIP ligado e a coluna no limite, mover recusa com o painel de bloqueio (OPS-01);
// (c) o Gestor converte um cartão em projeto Simples; o cartão fica com o link (OPS-05).
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia11/.
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

const CAPTURAS = process.env.CAPTURAS === "1";

async function shoot(page: Page, name: string, fullPage = true) {
  if (!CAPTURAS) return;
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((th) => {
      document.documentElement.dataset.theme = th;
    }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `docs/design/capturas-fatia11/${name}-${theme}.png`, fullPage });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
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

const BOARD = "Atendimento E2E";
let boardId = "";

test("§6.2 Gestor cria o quadro; o membro leva o cartão até Concluído e vê lead e cycle", async ({ page }) => {
  await apiLogin(page, USERS.colab);
  const me = await apiCall(page, "GET", "/api/auth/me");
  const colabPersonId: string = me.personId ?? me.user?.personId;

  await apiLogin(page, USERS.gestor);
  await page.goto("/quadros");
  await page.getByRole("button", { name: "Novo quadro" }).click();
  const dlg = page.getByRole("dialog", { name: "Novo quadro" });
  await dlg.getByLabel("Nome do quadro").fill(BOARD);
  await dlg.getByLabel("Setor").fill("TI");
  await dlg.getByRole("button", { name: "Novo quadro" }).click();
  await expect(page.getByRole("heading", { name: BOARD })).toBeVisible();
  boardId = page.url().split("/quadros/")[1]!;
  await apiCall(page, "POST", `/api/ops-boards/${boardId}/members`, { personId: colabPersonId, role: "member" });

  await apiLogin(page, USERS.colab);
  await page.goto(`/quadros/${boardId}`);
  await page.getByRole("button", { name: "Novo cartão" }).click();
  const card = page.getByRole("dialog", { name: "Novo cartão" });
  await card.getByLabel("Título").fill("Trocar impressora do 2º andar");
  await card.getByLabel("Solicitante").fill("Recepção");
  await card.getByLabel("Prioridade").selectOption("high");
  await card.getByLabel("Etiquetas").fill("hardware, impressora");
  await card.getByRole("button", { name: "Novo cartão" }).click();
  const tile = page.getByTestId("ops-card").filter({ hasText: "Trocar impressora" });
  await expect(page.getByRole("region", { name: "A fazer" }).getByTestId("ops-card")).toHaveCount(1);
  await shoot(page, "quadro");

  await tile.getByLabel(/Mover para/).selectOption({ label: "Em andamento" });
  await expect(page.getByRole("region", { name: "Em andamento" }).getByTestId("ops-card")).toHaveCount(1);
  await tile.getByLabel(/Mover para/).selectOption({ label: "Concluído" });
  await expect(page.getByRole("region", { name: "Concluído" }).getByTestId("ops-card")).toHaveCount(1);

  await page.getByRole("tab", { name: "Métricas" }).click();
  const metrics = page.getByTestId("ops-metrics");
  await expect(metrics.getByText("Lead time (média)")).toBeVisible();
  await expect(metrics.getByText(/P50 0 d · P85 0 d · 1 concluído/).first()).toBeVisible();
  const m = await apiCall(page, "GET", `/api/ops-boards/${boardId}/metrics`);
  expect(m.lead.count).toBe(1);
  expect(m.cycle.count).toBe(1);
  expect(m.throughput.at(-1).count).toBe(1);
  await shoot(page, "metricas");
});

test("OPS-01 coluna no limite de WIP recusa o cartão e o painel explica", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  const b = await apiCall(page, "GET", `/api/ops-boards/${boardId}`);
  const doing = b.columns.find((c: { name: string }) => c.name === "Em andamento");
  await apiCall(page, "PATCH", `/api/ops-columns/${doing.id}`, { wipLimit: 1 });
  await apiCall(page, "PATCH", `/api/ops-boards/${boardId}`, { wipEnforced: true });
  const c1 = await apiCall(page, "POST", `/api/ops-boards/${boardId}/cards`, { title: "Configurar VPN" });
  await apiCall(page, "POST", `/api/ops-boards/${boardId}/cards`, { title: "Liberar acesso ao ERP" });
  await apiCall(page, "POST", `/api/ops-cards/${c1.id}/move`, { columnId: doing.id });

  await page.goto(`/quadros/${boardId}`);
  const erp = page.getByTestId("ops-card").filter({ hasText: "Liberar acesso ao ERP" });
  await erp.getByLabel(/Mover para/).selectOption({ label: "Em andamento" });
  const blocked = page.getByRole("alert").filter({ hasText: "OPS-01" });
  await expect(blocked).toBeVisible();
  await expect(blocked).toContainText('Coluna "Em andamento": limite de 1 cartão, já tem 1');
  await expect(page.getByRole("region", { name: "A fazer" }).getByTestId("ops-card").filter({ hasText: "ERP" })).toHaveCount(1);
  await shoot(page, "wip-bloqueado");
});

test("OPS-05 Gestor converte o cartão em projeto Simples e o cartão fica com o link", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  await page.goto(`/quadros/${boardId}`);
  await page.getByRole("button", { name: "Liberar acesso ao ERP" }).click();
  const dlg = page.getByRole("dialog", { name: "Editar cartão" });
  await dlg.getByRole("button", { name: "Virar projeto" }).click();
  const conv = page.getByRole("dialog", { name: "Converter o cartão em projeto" });
  await expect(conv.getByLabel("Nome")).toHaveValue("Liberar acesso ao ERP");
  await conv.getByLabel("Código").fill("E2E-OPS");
  await shoot(page, "converter", false);
  await conv.getByRole("button", { name: "Virar projeto" }).click();
  await expect(page).toHaveURL(/\/projetos\//);
  await page.goto(`/quadros/${boardId}`);
  await expect(page.getByText("Virou o projeto E2E-OPS")).toBeVisible();
  await expect(page.getByTestId("ops-card").filter({ hasText: "ERP" }).getByLabel(/Mover para/)).toHaveCount(0);
});
