// Fluxos da fatia 10 (notificações e automações, §9.2 e AUT-05):
// (a) o Gestor atribui uma tarefa ao Colaborador; o sino do Colaborador mostra o aviso,
//     que abre e fica lido;
// (b) nas preferências, o Colaborador silencia um aviso comum, mas os de aprovação
//     pendente aparecem como "Sempre ligado", sem a opção de silenciar (AUT-05);
// (c) o Gestor configura uma automação na aba Automações e vê o histórico.
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia10/.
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
    await page.screenshot({ path: `docs/design/capturas-fatia10/${name}-${theme}.png`, fullPage });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
}

const CODE = "E2E-NOT";
const NAME = "Notificações E2E";
const TASK = "Separar documentos E2E";

async function apiLogin(page: Page, username: string) {
  await page.context().clearCookies();
  const r = await page.request.post("/api/auth/login", { data: { username, password: PASSWORD } });
  expect(r.ok(), await r.text()).toBeTruthy();
}

async function apiCall(page: Page, method: "GET" | "POST" | "PATCH" | "PUT", url: string, data?: unknown) {
  const r = await page.request.fetch(url, { method, ...(method === "GET" ? {} : { data: data ?? {} }) });
  expect(r.ok(), `${method} ${url}: ${await r.text()}`).toBeTruthy();
  return r.json();
}

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

let projectId = "";

test("§9.2 tarefa atribuída aparece no sino do responsável e fica lida ao abrir", async ({ page }) => {
  // O Colaborador entra no projeto e recebe a tarefa.
  await apiLogin(page, USERS.colab);
  const me = await apiCall(page, "GET", "/api/auth/me");
  const colabPersonId: string = me.personId ?? me.user?.personId;
  await apiLogin(page, USERS.gestor);
  const p = await apiCall(page, "POST", "/api/projects", { code: CODE, name: NAME, type: "simple" });
  projectId = p.id;
  await apiCall(page, "POST", `/api/projects/${projectId}/members`, { personId: colabPersonId, role: "member" });
  await apiCall(page, "POST", `/api/projects/${projectId}/tasks`, { name: TASK, responsiblePersonId: colabPersonId });

  await apiLogin(page, USERS.colab);
  await page.goto("/");
  const bell = page.getByRole("button", { name: /^Notificações, \d+ não lidas?/ });
  await expect(bell).toBeVisible();
  await bell.click();
  const panel = page.getByRole("dialog", { name: "Notificações" });
  const item = panel.getByText(new RegExp(TASK));
  await expect(item).toBeVisible();
  await shoot(page, "sino", false);
  await item.click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${projectId}`));
  const count = await apiCall(page, "GET", "/api/notifications/unread-count");
  expect(count.count).toBe(0);
});

test("AUT-05 preferências: aprovações sem opção de silenciar; aviso comum silencia", async ({ page }) => {
  await apiLogin(page, USERS.colab);
  await page.goto("/notificacoes/preferencias");
  await expect(page.getByRole("heading", { name: /Preferências/ })).toBeVisible();
  // AUT-05: a opção de silenciar aprovações não aparece.
  await expect(page.getByRole("checkbox", { name: /Change request aguardando minha aprovação/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /Gate aguardando aprovação do patrocinador/ })).toHaveCount(0);
  await expect(page.getByText("Sempre ligado").first()).toBeVisible();
  const due = page.getByRole("checkbox", { name: "Prazo chegando — E-mail" });
  await expect(due).toBeChecked();
  await due.click();
  await expect(due).not.toBeChecked();
  await shoot(page, "preferencias");
  const prefs = (await apiCall(page, "GET", "/api/me/notification-prefs")) as { kind: string; channel: string; enabled: boolean }[];
  expect(prefs.find((x) => x.kind === "due_soon" && x.channel === "email")!.enabled).toBe(false);
});

test("AUT-01 Gestor configura automação; a execução aparece no histórico", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  await apiCall(page, "POST", `/api/projects/${projectId}/automations`, {
    name: "Avisar o responsável do projeto", trigger: { kind: "task_created" },
    actions: [{ kind: "notify", role: "manager", message: "Tarefa nova no projeto E2E" }],
  });
  await apiLogin(page, USERS.colab);
  await apiCall(page, "POST", `/api/projects/${projectId}/tasks`, { name: "Tarefa criada pelo colaborador" });
  await apiLogin(page, USERS.gestor);
  await page.goto(`/projetos/${projectId}?aba=automacoes`);
  await expect(page.getByText("Avisar o responsável do projeto").first()).toBeVisible();
  await expect(page.getByText("Executada").first()).toBeVisible();
  await shoot(page, "automacoes");
  await page.goto("/notificacoes");
  await expect(page.getByRole("heading", { name: "Notificações" })).toBeVisible();
  await shoot(page, "notificacoes");
});
