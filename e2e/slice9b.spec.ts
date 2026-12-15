// Fluxos da fatia 9b:
// (a) o PMO abre o Painel: as quatro perguntas aparecem nesta ordem, com o projeto atrasado, o risco crítico
//     e a pessoa sobrecarregada; o filtro de tipo esvazia as perguntas;
// (b) projeto Scrum: a previsão pede 3 sprints encerradas; o PO tenta encerrar sem lição (o servidor diz o que
//     falta) e cancela com justificativa; o projeto fica Cancelado.
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia9b/.
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

const TODAY = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const CAPTURAS = process.env.CAPTURAS === "1";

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

async function personOf(page: Page, username: string): Promise<string> {
  await apiLogin(page, username);
  return (await apiCall(page, "GET", "/api/auth/me")).user.personId;
}

async function shoot(page: Page, name: string) {
  if (!CAPTURAS) return;
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((th) => {
      document.documentElement.dataset.theme = th;
    }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `docs/design/capturas-fatia9b/${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
}

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

test("§8.3 o Painel do PMO responde as quatro perguntas, nesta ordem", async ({ page }) => {
  const colab = await personOf(page, USERS.colab);
  const gestor = await personOf(page, USERS.gestor);
  const p = await apiCall(page, "POST", "/api/projects", {
    code: "E2E-PNL", name: "Painel E2E", type: "simple", startDate: shift(-10), endDate: shift(10),
  });
  await apiCall(page, "POST", `/api/projects/${p.id}/tasks`, { name: "Entrega atrasada E2E", plannedStart: TODAY, plannedFinish: shift(20) });
  await apiCall(page, "POST", `/api/projects/${p.id}/risks`, {
    title: "Fornecedor único E2E", probability: 5, impact: 5, responsePlan: "Homologar outro", ownerPersonId: gestor, dueDate: shift(5),
  });
  await apiCall(page, "POST", `/api/projects/${p.id}/members`, { personId: colab, role: "member", allocationPct: 150 });

  await apiLogin(page, USERS.pmo);
  // 15/12/2026: as quatro perguntas (§8.3) ficaram no Relatório; o Painel virou KPIs em gráficos.
  await page.goto("/relatorio");
  await expect(page.getByRole("heading", { name: "Relatório", exact: true })).toBeVisible();
  const titles = ["Quando termina?", "Quanto vai custar?", "O que ameaça?", "Quem está sobrecarregado?"];
  const tops: number[] = [];
  for (const name of titles) {
    const h = page.getByRole("heading", { name });
    await expect(h).toBeVisible();
    tops.push((await h.boundingBox())!.y);
  }
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  await expect(page.getByRole("row", { name: /E2E-PNL/ }).first()).toBeVisible();
  await expect(page.getByText("Fornecedor único E2E")).toBeVisible();
  // O mapa mostra o total da pessoa (150% aqui + o que ela já tem em outros projetos do seed).
  const clara = page.getByRole("row", { name: /Clara Colaboradora/ });
  await expect(clara.getByRole("cell").first()).toHaveText(/^\d{3,}\s?%$/);
  await page.screenshot({ path: "test-results/slice9b-painel.png", fullPage: true });
  await shoot(page, "painel");

  await page.getByLabel("Tipo").selectOption("scrum");
  await expect(page.getByText("Fornecedor único E2E")).toHaveCount(0);
  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page.getByText("Fornecedor único E2E")).toBeVisible();
  // Painel de KPIs: os quatro grupos, com o filtro escolhido no Relatório mantido.
  await page.goto("/painel");
  await expect(page.getByRole("heading", { name: "Painel", exact: true })).toBeVisible();
  for (const g of ["Saúde e prazo", "Custo", "Entrega ágil", "Operação e equipe"]) {
    await expect(page.getByRole("heading", { name: g, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "Saúde dos projetos ativos" })).toBeVisible();
});

test("§3 o PO não encerra sem lição e cancela o projeto Scrum com justificativa; §8.5 previsão pede 3 sprints", async ({ page }) => {
  const po = await personOf(page, USERS.gestor);
  const sm = await personOf(page, USERS.colab);
  await apiLogin(page, USERS.pmo);
  const p = await apiCall(page, "POST", "/api/projects", {
    code: "E2E-SCX", name: "Scrum encerrável E2E", type: "scrum",
    productOwnerPersonId: po, scrumMasterPersonId: sm, sprintLengthDays: 14, estimation: "points",
  });

  await apiLogin(page, USERS.gestor);
  await page.goto(`/projetos/${p.id}`);
  await expect(page.getByRole("heading", { name: "Scrum encerrável E2E" })).toBeVisible();
  await page.getByRole("tab", { name: "Product Goal e DoD", exact: true }).click();
  await expect(page.getByText("Previsão a partir de 3 sprints encerradas (há 0)")).toBeVisible();
  await shoot(page, "previsao");

  await page.getByRole("button", { name: "Encerrar projeto" }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "Encerrar", exact: true }).click();
  await expect(dlg.getByText("Ao menos 1 lição aprendida")).toBeVisible();
  await page.screenshot({ path: "test-results/slice9b-encerrar-recusado.png" });
  await dlg.getByRole("button", { name: "Voltar" }).click();

  await page.getByRole("button", { name: "Cancelar projeto" }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("Motivo").fill("Patrocinador cortou o orçamento do ano");
  await dlg.getByRole("button", { name: "Cancelar projeto" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText("Cancelado").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Encerrar projeto" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/slice9b-cancelado.png" });
});
