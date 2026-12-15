// Fluxo da fatia 6 (Scrum): o PMO cria o projeto sem PO → SCR-01 → com PO, SM e Developer.
// O SM abre a Planning sem DoD → SCR-02, publica a DoD e cria itens; o PO define o Product Goal, refina e
// reordena; a Planning inicia sem plano → SCR-03 e depois com tudo; o SM tenta cancelar → SCR-07; o item sem DoD
// → SCR-10; Daily acima do timebox → aviso SCR-20; impedimento; Review → Retro → encerramento (item não Feito volta).
// Tudo passa pela tela. Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia6/.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, FREE_PERSON, PASSWORD, USERS } from "./env";

const CODE = "E2E-SCR";
const NAME = "Projeto Scrum E2E";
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

async function openProject(page: Page) {
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.getByTestId("project-panels").getByRole("link", { name: new RegExp(CODE) }).first().click();
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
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
    await page.screenshot({ path: `docs/design/capturas-fatia6/${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await toasts("");
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

test("SCR-01 o PMO cria o Scrum sem PO e é recusado; com PO, SM e Developer o projeto nasce", async ({ page }) => {
  await login(page, USERS.pmo);
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.getByRole("button", { name: "Novo projeto" }).click();
  const create = dialog(page);
  await create.getByText("Scrum", { exact: true }).click();
  await create.getByLabel(/^Código/).fill(CODE);
  await create.getByLabel(/^Nome/).fill(NAME);
  await create.getByRole("button", { name: "Criar projeto" }).click();
  await expect(create.getByText("SCR-01").first()).toBeVisible();
  await shoot(page, "01-criacao-recusada");

  await create.getByLabel(/^Product Owner/).selectOption({ label: COLAB_NAME });
  await create.getByLabel(/^Scrum Master/).selectOption({ label: GESTOR_NAME });
  await create.getByLabel(FREE_PERSON).check();
  await expect(create.getByLabel("Duração da sprint (dias)")).toHaveValue("14");
  await create.getByRole("button", { name: "Criar projeto" }).click();
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
  await expect(page.getByText(`Product Owner`).first()).toBeVisible();
  await expect(page.getByText("1 Developer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Trocar PO ou SM" })).toBeVisible();
  for (const name of ["Sprint", "Product Backlog", "Product Goal e DoD", "Impedimentos", "Membros", "Horas"]) {
    await expect(tab(page, name)).toBeVisible();
  }
});

test("SCR-02 sem DoD a Planning não abre; o SM publica a DoD e cria itens", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Abrir Planning" }).click();
  await expect(page.getByText("SCR-02").first()).toBeVisible();

  await tab(page, "Product Goal e DoD").click();
  await page.getByLabel("Critérios").fill("Testes passando\nCódigo revisado");
  await page.getByRole("button", { name: "Publicar nova versão" }).click();
  await expect(page.getByText("Definition of Done publicada")).toBeVisible();
  await expect(page.getByTestId("dod-version")).toHaveText("Versão vigente: 1");

  await tab(page, "Product Backlog").click();
  for (const [title, points] of [["Login com SSO", "3"], ["Relatório mensal", "5"]] as const) {
    await page.getByRole("button", { name: "Novo item" }).click();
    const dlg = dialog(page);
    await dlg.getByLabel(/^Título/).fill(title);
    await dlg.getByLabel("Story points").selectOption({ label: points });
    await dlg.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByRole("row", { name: new RegExp(title) })).toContainText("Novo");
  }
  await expect(page.getByRole("row", { name: /Login com SSO/ })).toContainText("ITM-001");
  await shoot(page, "02-backlog-novo");
});

test("SCR-09 o PO define o Product Goal, refina e reordena o backlog", async ({ page }) => {
  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "Product Goal e DoD").click();
  await page.getByRole("textbox", { name: "Product Goal" }).fill("Reduzir o tempo de fechamento mensal");
  await page.getByRole("button", { name: "Definir Product Goal" }).click();
  await expect(page.getByTestId("header-goal")).toHaveText("Reduzir o tempo de fechamento mensal");
  await shoot(page, "03-goal-dod");

  await tab(page, "Product Backlog").click();
  await page.getByRole("button", { name: "Refinar: ITM-001" }).click();
  await expect(page.getByRole("row", { name: /ITM-001/ })).toContainText("Refinado");
  await page.getByRole("button", { name: "Refinar: ITM-002" }).click();
  await expect(page.getByRole("row", { name: /ITM-002/ })).toContainText("Refinado");
  await page.getByRole("button", { name: "Subir: ITM-002" }).click();
  await expect(page.getByText("Backlog reordenado")).toBeVisible();
  await expect(page.getByRole("row").nth(1)).toContainText("ITM-002");
  await page.getByRole("button", { name: "Subir: ITM-001" }).click();
  await expect(page.getByRole("row").nth(1)).toContainText("ITM-001");
  await shoot(page, "04-backlog-refinado");
});

test("SCR-03 a sprint não inicia sem plano; com Goal, itens e plano inicia", async ({ page }) => {
  await login(page, USERS.colab);
  await openProject(page);
  await page.getByRole("button", { name: "Abrir Planning" }).click();
  await expect(page.getByText("Planning aberta")).toBeVisible();
  await page.getByLabel("Sprint Goal").fill("Entregar login e relatório");
  await page.getByLabel("Término").fill(TODAY);
  for (const title of ["Login com SSO", "Relatório mensal"]) {
    const box = page.getByRole("checkbox", { name: new RegExp(title) });
    await box.click();
    await expect(box).toBeChecked();
  }
  await shoot(page, "05-planning");

  await page.getByRole("button", { name: "Iniciar sprint" }).click();
  let dlg = dialog(page);
  await dlg.getByLabel("Duração (minutos)").fill("60");
  await dlg.getByRole("button", { name: "Iniciar sprint" }).click();
  await expect(dlg.getByText("SCR-03").first()).toBeVisible();
  await expect(dlg.getByText("Plano da sprint")).toBeVisible();
  await dlg.getByRole("button", { name: "Cancelar" }).click();

  await page.getByLabel("Plano da sprint").fill("Login primeiro; relatório depois da homologação");
  await page.getByRole("button", { name: "Iniciar sprint" }).click();
  dlg = dialog(page);
  await dlg.getByLabel("Duração (minutos)").fill("60");
  await dlg.getByRole("button", { name: "Iniciar sprint" }).click();
  await expect(page.getByText("Sprint iniciada")).toBeVisible();
  await expect(page.getByRole("region", { name: "A fazer" })).toContainText("ITM-001");
  await expect(page.getByRole("button", { name: "Abrir Review" })).toBeVisible();
});

test("SCR-07 o SM tenta cancelar e é recusado; SCR-10 sem DoD o item não vira Feito; Daily acima do timebox avisa", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Cancelar sprint" }).click();
  let dlg = dialog(page);
  await dlg.getByLabel("Motivo do cancelamento").fill("Teste de recusa pelo Scrum Master");
  await dlg.getByRole("button", { name: "Confirmar cancelamento" }).click();
  await expect(dlg.getByText("SCR-07").first()).toBeVisible();
  await dlg.getByRole("button", { name: "Fechar" }).click();

  // SCR-10
  await page.getByRole("button", { name: "Marcar como Feito: ITM-002" }).click();
  await expect(page.getByRole("alert").getByText("SCR-10")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Testes passando");
  await page.getByRole("button", { name: "Mover para Em andamento: ITM-002" }).click();
  await expect(page.getByRole("region", { name: "Em andamento" })).toContainText("ITM-002");

  // ITM-001: DoD completa e Feito
  const card = page.getByTestId("card-ITM-001");
  for (const crit of ["Testes passando", "Código revisado"]) {
    await card.getByLabel(crit).click();
    await expect(card.getByLabel(crit)).toBeChecked();
  }
  await page.getByRole("button", { name: "Marcar como Feito: ITM-001" }).click();
  await expect(page.getByText("Item marcado como Feito")).toBeVisible();
  await expect(page.getByRole("region", { name: "Feito" })).toContainText("ITM-001");

  // Daily dentro e acima do timebox (SCR-20)
  await page.getByRole("button", { name: "Registrar Daily" }).click();
  dlg = dialog(page);
  await dlg.getByRole("button", { name: "Registrar Daily" }).click();
  await expect(page.getByText("Daily registrada", { exact: true })).toBeVisible();
  await expect(dlg).toBeHidden();
  await page.getByRole("button", { name: "Registrar Daily" }).click();
  dlg = dialog(page);
  await dlg.getByLabel("Duração (minutos)").fill("40");
  await dlg.getByRole("button", { name: "Registrar Daily" }).click();
  await expect(page.getByRole("status")).toContainText("Gravado, com aviso");

  // Impedimento aberto aparece em destaque na sprint
  await tab(page, "Impedimentos").click();
  await page.getByRole("button", { name: "Registrar impedimento" }).click();
  dlg = dialog(page);
  await dlg.getByLabel(/^Título/).fill("Ambiente de homologação fora do ar");
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("row", { name: /Ambiente de homologação/ })).toContainText("ISS-001");
  await tab(page, "Sprint").click();
  await expect(page.getByTestId("open-impediments")).toContainText("Ambiente de homologação fora do ar");
  await expect(page.getByTestId("burndown")).toBeVisible();
  await shoot(page, "06-sprint-andamento");
});

test("SCR-11 SCR-12 SCR-14 Review, Retro e encerramento; o item não Feito volta ao backlog", async ({ page }) => {
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Abrir Review" }).click();
  await expect(page.getByText("Review aberta")).toBeVisible();

  // A Retro não abre sem a Review registrada (SCR-12)
  await page.getByRole("button", { name: "Abrir Retro" }).click();
  await expect(page.getByText("SCR-12").first()).toBeVisible();

  await page.getByRole("checkbox", { name: /Login com SSO/ }).click();
  await page.getByLabel("Feedback das partes interessadas").fill("Aprovaram o login");
  await page.getByLabel("Ajustes no Product Backlog").fill("Subir o relatório de prioridade");
  await page.getByLabel("Duração (minutos)").fill("60");
  await page.getByRole("button", { name: "Registrar Review" }).click();
  await expect(page.getByTestId("review-summary")).toContainText("Aprovaram o login");
  await expect(page.getByRole("region", { name: "Impedimentos abertos da sprint" })).toContainText("Ambiente de homologação");
  await shoot(page, "07-review");

  await page.getByRole("button", { name: "Abrir Retro" }).click();
  await expect(page.getByText("Retro aberta")).toBeVisible();
  await page.getByRole("button", { name: "Encerrar sprint" }).click();
  await expect(page.getByText("SCR-14").first()).toBeVisible();

  await page.getByLabel("O que funcionou").fill("Daily curta");
  await page.getByLabel("O que melhorar").fill("Homologação instável");
  await page.getByLabel("Descrição da ação 1").fill("Automatizar a verificação do ambiente");
  await page.getByLabel("Responsável 1").selectOption({ label: GESTOR_NAME });
  await page.getByLabel("Duração (minutos)").fill("45");
  await page.getByRole("button", { name: "Registrar Retro" }).click();
  await expect(page.getByTestId("retro-summary")).toContainText("Automatizar a verificação do ambiente");
  await shoot(page, "08-retro");

  await page.getByRole("button", { name: "Encerrar sprint" }).click();
  await expect(page.getByText("Sprint encerrada")).toBeVisible();
  const items = page.getByRole("region", { name: "Itens da sprint" });
  await expect(items).toContainText("Feito");
  await expect(items).toContainText("Voltou");
  await expect(page.getByRole("region", { name: "Eventos" })).toContainText("Retro");
  await expect(page.getByRole("button", { name: "Abrir Planning" })).toBeVisible();
  await shoot(page, "09-sprint-encerrada");
});

test("SCR-15 SCR-19 o item que voltou traz a marca; defeito de item Feito vira bug vinculado", async ({ page }) => {
  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "Product Backlog").click();
  await expect(page.getByRole("row", { name: /ITM-002/ })).toContainText("Voltou de sprint (1×)");
  await expect(page.getByRole("row", { name: /ITM-002/ })).toContainText("Refinado");

  await page.getByRole("button", { name: "Registrar defeito: ITM-001" }).click();
  const dlg = dialog(page);
  await dlg.getByLabel(/^Título/).fill("Sessão não encerra ao sair");
  await dlg.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("row", { name: /Sessão não encerra/ })).toContainText("Defeito de ITM-001");
  await expect(page.getByRole("row", { name: /Sessão não encerra/ })).toContainText("Bug");
  await shoot(page, "10-backlog-final");

  // A Planning seguinte mostra as ações da Retro anterior (SCR-17)
  await tab(page, "Sprint").click();
  await page.getByRole("button", { name: "Abrir Planning" }).click();
  await expect(page.getByText("Planning aberta")).toBeVisible();
  await expect(page.getByText("Automatizar a verificação do ambiente")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Retro da Sprint 1");
  await shoot(page, "11-planning-seguinte");
});
