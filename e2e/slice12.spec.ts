// Fluxos da fatia 12 (instalação e operação, §11.2):
// (a) o Admin vê a licença e instala uma nova pela tela (INS-03);
// (b) o Admin faz um backup manual e o vê na lista (INS-06);
// (c) com a licença vencida, a faixa aparece e uma escrita mostra o painel de bloqueio (INS-02).
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia12/.
import { expect, test, type Page } from "@playwright/test";
import { devLicenseText } from "../apps/api/src/db/dev-license";
import { PASSWORD, USERS } from "./env";

const CAPTURAS = process.env.CAPTURAS === "1";
const ORG_NAME = "Organização E2E";

async function shoot(page: Page, name: string, fullPage = true) {
  if (!CAPTURAS) return;
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((th) => {
      document.documentElement.dataset.theme = th;
    }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `docs/design/capturas-fatia12/${name}-${theme}.png`, fullPage });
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

async function installLicense(page: Page, orgId: string, extra: { maxActiveUsers?: number; validUntil?: string } = {}) {
  const r = await page.request.post("/api/license", {
    data: { license: devLicenseText({ orgId, orgName: ORG_NAME, maxActiveUsers: 500, ...extra }) },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
}

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

let orgId = "";

test("§11.2 Admin vê a licença e instala uma nova pela tela", async ({ page }) => {
  await apiLogin(page, USERS.admin);
  await page.goto("/licenca");
  await expect(page.getByTestId("license-org")).toContainText(ORG_NAME);
  orgId = (await page.getByTestId("installation-code").innerText()).trim();
  expect(orgId).toMatch(/^[0-9a-f-]{36}$/);

  await page.getByTestId("license-file").setInputFiles({
    name: "e2e.lic",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(devLicenseText({ orgId, orgName: ORG_NAME, maxActiveUsers: 480, validUntil: "2099-06-30" })),
  });
  await page.getByTestId("license-install").click();
  await expect(page.getByTestId("license-users")).toContainText("480");
  await expect(page.getByTestId("license-valid-until")).toContainText("30/06/2099");
  await shoot(page, "licenca");

  // Licença de outra organização: recusa com o painel (INS-03)
  await page.getByTestId("license-file").setInputFiles({
    name: "outra.lic",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(devLicenseText({ orgId: "0193a000-0000-7000-8000-00000000abcd", orgName: "Outra" })),
  });
  await page.getByTestId("license-install").click();
  await expect(page.getByText("INS-03")).toBeVisible();
});

test("§11.2 Admin faz um backup manual e o vê na lista", async ({ page }) => {
  await apiLogin(page, USERS.admin);
  await page.goto("/backups");
  // Conta só depois de a lista carregar (antes contava 0 e falhava quando já havia backups).
  await page.waitForLoadState("networkidle");
  const rows = page.getByTestId("backup-row");
  const before = await rows.count();
  await page.getByTestId("backup-create").click();
  await expect(rows).toHaveCount(before + 1, { timeout: 30_000 });
  await expect(rows.first()).toContainText("Manual");
  await shoot(page, "backups");

  // Diálogo de restauração: o botão só habilita com o nome exato
  await rows.first().getByTestId("backup-restore").click();
  const name = (await page.getByTestId("restore-file-name").innerText()).trim();
  await expect(page.getByTestId("restore-submit")).toBeDisabled();
  await page.getByTestId("restore-confirm").fill(name);
  await expect(page.getByTestId("restore-submit")).toBeEnabled();
  await shoot(page, "restaurar", false);
  await page.keyboard.press("Escape");
});

test("§11.2 com a licença vencida a faixa aparece e a escrita é recusada (INS-02)", async ({ page }) => {
  await apiLogin(page, USERS.admin);
  await installLicense(page, orgId, { validUntil: "2020-01-31" });
  try {
    await page.goto("/backups");
    const banner = page.getByTestId("license-banner");
    await expect(banner).toHaveAttribute("data-state", "expired");
    await expect(banner).toContainText("31/01/2020");
    await page.getByTestId("backup-create").click();
    await expect(page.getByText("INS-02")).toBeVisible();
    await shoot(page, "somente-leitura");

    // A licença nova sai pela tela, que continua liberada
    await page.goto("/licenca");
    await page.getByTestId("license-file").setInputFiles({
      name: "renovada.lic",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(devLicenseText({ orgId, orgName: ORG_NAME, maxActiveUsers: 500 })),
    });
    await page.getByTestId("license-install").click();
    await expect(page.getByTestId("license-banner")).toHaveCount(0);
  } finally {
    // As fatias seguintes (ordem alfabética) precisam da licença válida.
    await apiLogin(page, USERS.admin);
    await installLicense(page, orgId);
  }
});

test("§2.1 instalação nova: o Admin cadastra a Pessoa e cria o usuário PMO pela tela", async ({ page }) => {
  await apiLogin(page, USERS.admin);
  await page.goto("/pessoas");
  await page.getByRole("button", { name: "Nova pessoa" }).click();
  const dlg = page.getByRole("dialog", { name: "Nova pessoa" });
  await dlg.getByLabel("Nome").fill("Paula Primeira PMO");
  await dlg.getByLabel("E-mail").fill("paula.primeira@exemplo.test");
  await dlg.getByLabel("Cargo").fill("Analista de PMO");
  await dlg.getByRole("button", { name: "Nova pessoa" }).click();
  await expect(page.getByRole("button", { name: "Paula Primeira PMO" })).toBeVisible();
  await shoot(page, "nova-pessoa");

  await page.goto("/usuarios");
  await page.getByRole("button", { name: "Novo usuário" }).click();
  const u = page.getByRole("dialog", { name: "Novo usuário" });
  await u.getByLabel("Pessoa").selectOption({ label: "Paula Primeira PMO" });
  await u.getByLabel("Usuário").fill("paula.pmo");
  await u.getByLabel("Perfil").selectOption({ label: "PMO" });
  await u.getByLabel("Senha provisória").fill("provisoria-paula-1");
  await u.getByRole("button", { name: "Criar usuário" }).click();
  await expect(page.getByText("paula.pmo").first()).toBeVisible();
});
