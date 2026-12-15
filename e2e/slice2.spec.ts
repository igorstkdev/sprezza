// Fluxo da fatia 2: rate card → apontamento → custo (NUC-07) e alocação com
// aviso de sobrecarga (NUC-06). Dados em e2e/prepare-db.ts.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, PASSWORD, PROJECTS, TASK_NAMES, USERS } from "./env";

async function login(page: Page, username: string) {
  await page.goto("/entrar");
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "Usuário", exact: true }).fill(username);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: /^Olá/ })).toBeVisible();
}

async function openProject(page: Page, code: string) {
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await page.getByTestId("project-panels").getByRole("link", { name: new RegExp(code) }).first().click();
  await page.waitForLoadState("networkidle");
}

test.describe.configure({ mode: "serial" });

test("NUC-07 PMO cadastra o valor/hora, a colaboradora aponta e o PMO vê o custo", async ({ browser }) => {
  // PMO: valor/hora da pessoa.
  const pmo = await (await browser.newContext()).newPage();
  await login(pmo, USERS.pmo);
  await pmo.getByRole("link", { name: "Valor/hora" }).click();
  await pmo.getByRole("button", { name: "Nova vigência" }).click();
  const dialog = pmo.getByRole("dialog", { name: "Nova vigência" });
  await dialog.getByRole("combobox", { name: "Pessoa" }).selectOption({ label: COLAB_NAME });
  await dialog.getByLabel("Valor/hora").fill("100");
  await dialog.getByLabel("Início da vigência").fill("2026-01-01");
  await dialog.getByRole("button", { name: "Criar vigência" }).click();
  await expect(dialog).toBeHidden();
  await expect(pmo.getByRole("row", { name: new RegExp(COLAB_NAME) })).toContainText("100,00");

  // Colaboradora: aponta 8 h e não vê custo.
  const colab = await (await browser.newContext()).newPage();
  await login(colab, USERS.colab);
  await expect(colab.getByRole("link", { name: "Valor/hora" })).toHaveCount(0);
  await colab.getByRole("link", { name: "Minhas horas" }).click();
  await colab.getByRole("button", { name: "Apontar horas" }).click();
  const hours = colab.getByRole("dialog", { name: "Apontar horas" });
  await hours.getByRole("combobox", { name: "Projeto" }).selectOption({ label: `${PROJECTS.horas} · Projeto de horas` });
  await hours.getByRole("combobox", { name: "Tarefa" }).selectOption({ label: `1 · ${TASK_NAMES.horas}` });
  await hours.getByLabel(/^Data\*?$/).fill("2026-11-10");
  await hours.getByLabel(/^Horas\*?$/).fill("8");
  await hours.getByRole("button", { name: "Apontar" }).click();
  await expect(hours).toBeHidden();
  const row = colab.getByRole("row", { name: new RegExp(PROJECTS.horas) });
  await expect(row).toBeVisible();
  await expect(colab.getByText("800,00")).toHaveCount(0);

  // PMO: custo nas horas do projeto.
  await openProject(pmo, PROJECTS.horas);
  // E2E-A é Tradicional (fatia 4): as horas ficam na aba "Horas".
  await pmo.getByRole("tab", { name: "Horas" }).click();
  await expect(pmo.getByRole("heading", { name: "Horas do projeto" })).toBeVisible();
  await expect(pmo.getByRole("row", { name: new RegExp(COLAB_NAME) }).filter({ hasText: "800,00" })).toBeVisible();
});

test("NUC-06 Gestor aloca 60% em quem já tem 60% e recebe o aviso de sobrecarga", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page, PROJECTS.horas);
  // E2E-A é Tradicional (fatia 4): membros e alocação ficam na aba "Membros".
  await page.getByRole("tab", { name: "Membros" }).click();
  const row = page.getByRole("row", { name: new RegExp(COLAB_NAME) }).first();
  await row.getByRole("button", { name: "Editar" }).click();
  const dialog = page.getByRole("dialog", { name: "Editar alocação" });
  await dialog.getByLabel("Alocação (%)").fill("60");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toBeHidden();

  // Gravou (não bloqueia) e avisou.
  await expect(row).toContainText("60%");
  const warning = page.getByRole("status").filter({ hasText: "Gravado, com aviso" });
  await expect(warning).toContainText(`Sobrecarga de ${COLAB_NAME}: 120%`);

  // O selo aparece em Pessoas.
  await page.getByRole("link", { name: "Pessoas" }).click();
  await expect(page.getByRole("row", { name: new RegExp(COLAB_NAME) })).toContainText("Sobrecarga");
});
