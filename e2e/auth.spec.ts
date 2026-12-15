// Fluxos de regressão da fatia 1 (login, bloqueio, gestão de usuários).
// Padrão da skill webapp-testing: esperar a rede assentar, localizar pelo que
// está na tela (papéis e rótulos acessíveis), depois agir.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { FREE_PERSON, PASSWORD, TEMP_PASSWORD, USERS } from "./env";

async function login(page: Page, username: string, password: string) {
  await page.goto("/entrar");
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "Usuário", exact: true }).fill(username);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
}

async function newPage(browser: Browser) {
  const ctx = await browser.newContext();
  return ctx.newPage();
}

test("USR-07 / §2.6 login com senha provisória exige a troca antes do acesso", async ({ page }) => {
  await login(page, USERS.novo, TEMP_PASSWORD);

  await expect(page).toHaveURL(/\/trocar-senha$/);
  await expect(page.getByRole("heading", { name: "Defina sua senha" })).toBeVisible();

  // Sem trocar, nenhuma outra tela abre.
  await page.goto("/pessoas");
  await expect(page).toHaveURL(/\/trocar-senha$/);

  // Senha curta é recusada pelo servidor (USR-07).
  await page.getByRole("textbox", { name: "Senha provisória", exact: true }).fill(TEMP_PASSWORD);
  await page.getByRole("textbox", { name: "Nova senha", exact: true }).fill("curta");
  await page.getByRole("textbox", { name: "Repita a nova senha", exact: true }).fill("curta");
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(page.getByRole("alert")).toContainText("Senha com no mínimo 10 caracteres");

  await page.getByRole("textbox", { name: "Nova senha", exact: true }).fill(PASSWORD);
  await page.getByRole("textbox", { name: "Repita a nova senha", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Salvar senha" }).click();

  await expect(page.getByRole("heading", { name: "Olá, Nelson." })).toBeVisible();
  await page.getByRole("link", { name: "Pessoas" }).click();
  await expect(page.getByRole("heading", { name: "Pessoas" })).toBeVisible();

  // A sessão continua depois de recarregar.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Pessoas" })).toBeVisible();
});

test("USR-07 cinco tentativas erradas bloqueiam por 15 minutos; a sexta é recusada mesmo com a senha certa", async ({ page }) => {
  for (let i = 1; i <= 4; i++) {
    await login(page, USERS.bloqueio, `errada-${i}-000000`);
    await expect(page.getByRole("alert")).toContainText("Usuário ou senha inválidos.");
  }

  await login(page, USERS.bloqueio, "errada-5-000000");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Acesso bloqueado por 15 minutos após 5 tentativas sem sucesso.");
  await expect(alert).toContainText("Aguardar até");
  await expect(alert).toContainText("Regra USR-07");

  await login(page, USERS.bloqueio, PASSWORD);
  await expect(page.getByRole("alert")).toContainText("Acesso bloqueado por 15 minutos");
  await expect(page).toHaveURL(/\/entrar$/);
});

test("USR-02 / USR-04 admin cria, desativa e reativa usuário; o desativado perde a sessão na hora", async ({ page, browser }) => {
  await login(page, USERS.admin, PASSWORD);
  await expect(page.getByRole("heading", { name: /^Olá/ })).toBeVisible();
  await page.getByRole("link", { name: "Usuários" }).click();
  await page.waitForLoadState("networkidle");

  // Criar
  await page.getByRole("button", { name: "Novo usuário" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo usuário" });
  await dialog.getByRole("combobox", { name: "Pessoa" }).selectOption({ label: FREE_PERSON });
  await dialog.getByRole("textbox", { name: "Usuário", exact: true }).fill(USERS.criado);
  await dialog.getByRole("combobox", { name: "Perfil" }).selectOption({ label: "Colaborador" });
  await dialog.getByRole("textbox", { name: "Senha provisória", exact: true }).fill(TEMP_PASSWORD);
  await dialog.getByRole("button", { name: "Criar usuário" }).click();
  await expect(dialog).toBeHidden();

  const row = page.getByRole("row", { name: new RegExp(USERS.criado.replace(".", "\\.")) });
  await expect(row).toContainText(FREE_PERSON);
  await expect(row).toContainText("Senha provisória");

  // O novo usuário entra em outro navegador: tem sessão (na tela de troca de senha).
  const other = await newPage(browser);
  await login(other, USERS.criado, TEMP_PASSWORD);
  await expect(other).toHaveURL(/\/trocar-senha$/);

  // Desativar: perde a sessão na hora (USR-02).
  await row.getByRole("button", { name: "Desativar" }).click();
  await expect(row).toContainText("Desativado");
  await other.reload();
  await expect(other.getByRole("heading", { name: "Entrar no Sprezza" })).toBeVisible();
  await login(other, USERS.criado, TEMP_PASSWORD);
  await expect(other.getByRole("alert")).toContainText("Usuário ou senha inválidos.");

  // Reativar: volta a entrar.
  await row.getByRole("button", { name: "Reativar" }).click();
  await expect(row.getByRole("button", { name: "Desativar" })).toBeVisible();
  await expect(row).toContainText("Senha provisória");
  await login(other, USERS.criado, TEMP_PASSWORD);
  await expect(other).toHaveURL(/\/trocar-senha$/);

  // As três ações ficam no histórico (USR-04).
  await row.getByRole("button", { name: "Histórico" }).click();
  const history = page.getByRole("dialog", { name: "Histórico" });
  await expect(history).toContainText("Usuário criado");
  await expect(history).toContainText("Desativado");
  await expect(history).toContainText("Reativado");

  await other.context().close();
});

test("Sair encerra a sessão e abre a tela de entrada (pedido do Igor, 14/12/2026)", async ({ browser }) => {
  const page = await newPage(browser);
  await login(page, USERS.colab, PASSWORD);
  await expect(page.getByRole("heading", { name: /^Olá/ })).toBeVisible();
  await page.getByRole("button", { name: /^Menu da conta/ }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
  // A sessão terminou de verdade: voltar ao início leva de novo à entrada.
  await page.goto("/");
  await expect(page).toHaveURL(/\/entrar$/);
});
