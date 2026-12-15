// Fluxo da fatia 3: projeto Simples → importar planilha → grade e Gantt → SIM-02 (empurra) e SIM-01 (recusa).
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

const CODE = "E2E-S3";
const NAME = "Projeto Simples E2E";
const CSV = [
  "Tarefa;Início;Término;Depois de",
  "Levantar requisitos;2027-03-01;2027-03-05;",
  "Desenhar solução;2027-03-08;2027-03-12;Levantar requisitos",
  "Construir;2027-03-15;2027-03-19;Desenhar solução",
].join("\n");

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
  await page.getByTestId("project-panels").getByRole("link", { name: new RegExp(code) }).first().click();
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test("SIM-02 Gestor cria projeto Simples, importa, vê grade e Gantt e o término empurra a seguinte", async ({ page }) => {
  await login(page, USERS.gestor);
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.getByRole("button", { name: "Novo projeto" }).click();
  const create = page.getByRole("dialog", { name: "Novo projeto" });
  await expect(create.getByLabel("Responsável")).toHaveCount(0); // só o PMO informa
  await create.getByLabel(/^Código/).fill(CODE);
  await create.getByLabel(/^Nome/).fill(NAME);
  await create.getByRole("button", { name: "Criar projeto" }).click();
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
  await expect(page.getByText("Nenhuma tarefa ainda")).toBeVisible();

  // Importar o CSV colado, em 3 passos.
  await page.getByRole("button", { name: "Importar planilha" }).click();
  const imp = page.getByRole("dialog", { name: "Importar planilha" });
  await imp.getByLabel(/Cole as células/).fill(CSV);
  await imp.getByRole("button", { name: "Ler planilha" }).click();
  await expect(imp.getByText("Passo 2 de 3")).toBeVisible();
  await imp.getByRole("button", { name: "Continuar" }).click();
  await expect(imp.getByText("Passo 3 de 3")).toBeVisible();
  await expect(imp.getByRole("cell", { name: "Construir" })).toBeVisible();
  await imp.getByRole("button", { name: "Importar 3 tarefas" }).click();
  await expect(imp).toBeHidden();

  // Grade.
  const grid = page.getByRole("table", { name: "Tarefas do projeto" });
  await expect(grid.getByLabel("Tarefa 1", { exact: true })).toHaveValue("Levantar requisitos");
  await expect(grid.getByLabel("Tarefa 2", { exact: true })).toHaveValue("Desenhar solução");
  await expect(grid.getByLabel("Tarefa 3", { exact: true })).toHaveValue("Construir");
  await expect(grid.getByLabel("Início 2", { exact: true })).toHaveValue("2027-03-08");
  await expect(grid.getByLabel("Depois de 3", { exact: true })).toContainText("2");

  // Gantt: 3 barras e 2 setas de dependência.
  await page.getByRole("tab", { name: "Gantt" }).click();
  await expect(page.getByTestId("gantt-bar")).toHaveCount(3);
  await expect(page.getByTestId("gantt-dep")).toHaveCount(2);
  await page.getByRole("tab", { name: "Grade" }).click();

  // Término da primeira para depois do início da segunda: a segunda é empurrada (SIM-02).
  await grid.getByLabel("Término 1", { exact: true }).fill("2027-03-12");
  await grid.getByLabel("Término 1", { exact: true }).press("Enter");
  const aviso = page.getByRole("status").filter({ hasText: "SIM-02" });
  await expect(aviso).toContainText("Desenhar solução");
  await expect(grid.getByLabel("Início 2", { exact: true })).not.toHaveValue("2027-03-08");
  await expect(grid.getByLabel("Início 2", { exact: true })).not.toHaveValue("");
});

test("SIM-01 término antes do início mostra o painel de bloqueio", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page, CODE);
  const grid = page.getByRole("table", { name: "Tarefas do projeto" });
  await expect(grid.getByLabel("Tarefa 1", { exact: true })).toBeVisible();
  await grid.getByLabel("Término 1", { exact: true }).fill("2027-02-01");
  await grid.getByLabel("Término 1", { exact: true }).press("Enter");
  const blocked = page.getByRole("alert");
  await expect(blocked).toContainText("Regra SIM-01");
  // O campo volta ao valor gravado.
  await expect(grid.getByLabel("Término 1", { exact: true })).not.toHaveValue("2027-02-01");
});
