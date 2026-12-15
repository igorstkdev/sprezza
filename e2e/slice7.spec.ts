// Fluxo da fatia 7 (Híbrido): o Gestor cria o Híbrido pela API até o Planejamento; na tela marca o pacote
// como ágil (HIB-01/06: selo "Ágil" e "Bloco ágil" no cronograma) e define o time do pacote. Pela API: DoD,
// baseline, Execução, itens e sprint além do pacote. Na tela: o % do pacote vem dos itens Feitos (HIB-03),
// o aviso HIB-04 com atalho de CR e o aceite da entrega recusado com item ativo (HIB-05).
// Com CAPTURAS=1, salva capturas claro/escuro em docs/design/capturas-fatia7/.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, PASSWORD, USERS } from "./env";

const CODE = "E2E-HIB";
const NAME = "Projeto Híbrido E2E";
const GESTOR_NAME = "Gustavo Gestor E2E";
const PMO_NAME = "Paula PMO E2E";
const PKG = "Portal web";
const CAPTURAS = process.env.CAPTURAS === "1";
const TODAY = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const CHARTER = {
  objective: "Novo portal de autoatendimento",
  justification: "Reduzir chamados no atendimento",
  macroScope: "Infraestrutura e portal",
  outOfScope: "Aplicativo móvel",
  assumptions: "Equipe dedicada",
  constraints: "Orçamento do ano",
  keyMilestones: [{ name: "Portal no ar", date: addDays(TODAY, 60) }],
  estimatedBudget: 20000,
  keyStakeholders: "Atendimento e TI",
  successCriteria: "30% dos chamados pelo portal",
};

function addDays(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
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
    await page.screenshot({ path: `docs/design/capturas-fatia7/${name}-${theme}.png`, fullPage: true });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await toasts("");
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });
let projectId = "";
const ids: Record<string, string> = {};

test("HIB-01 HIB-06 o Gerente marca o pacote como ágil na EAP; o cronograma mostra o bloco; time do pacote", async ({ page }) => {
  await apiLogin(page, USERS.gestor);
  ids.gestor = await personId(page, GESTOR_NAME);
  ids.clara = await personId(page, COLAB_NAME);
  ids.paula = await personId(page, PMO_NAME);
  const created = await apiCall(page, "POST", "/api/projects", {
    code: CODE, name: NAME, type: "hybrid", startDate: monday(), sponsorPersonId: ids.clara,
  });
  projectId = created.id;
  const base = `/api/projects/${projectId}`;
  await apiCall(page, "PATCH", `${base}/charter`, CHARTER);
  await apiLogin(page, USERS.colab);
  await apiCall(page, "POST", `${base}/charter/approve`);
  await apiLogin(page, USERS.gestor);
  await apiCall(page, "POST", `${base}/phase/advance`);
  await page.request.fetch(`${base}/members`, { method: "POST", data: { personId: ids.gestor, role: "project_manager" } });
  for (const p of [ids.clara, ids.paula]) {
    await page.request.fetch(`${base}/members`, { method: "POST", data: { personId: p, role: "team_member" } });
  }
  const phase = await apiCall(page, "POST", `${base}/wbs`, { kind: "phase", name: "Portal" });
  const d = await apiCall(page, "POST", `${base}/wbs`, { kind: "deliverable", parentId: phase.id, name: "Autoatendimento" });
  ids.deliverable = d.id;
  const q = await apiCall(page, "POST", `${base}/wbs`, {
    kind: "work_package", parentId: d.id, name: "Infraestrutura", responsiblePersonId: ids.gestor, acceptanceCriteria: "Ambiente homologado",
  });
  const p = await apiCall(page, "POST", `${base}/wbs`, {
    kind: "work_package", parentId: d.id, name: PKG, responsiblePersonId: ids.gestor, acceptanceCriteria: "Backlog entregue",
  });
  ids.pkg = p.id;
  const a = await apiCall(page, "POST", `${base}/schedule/tasks`, {
    wbsNodeId: q.id, name: "Provisionar servidores", durationDays: 2, plannedHours: 16, plannedCost: 2000, responsiblePersonId: ids.gestor,
  });
  ids.a = a.taskId;

  await login(page, USERS.gestor);
  await openProject(page);
  await tab(page, "EAP").click();
  await page.getByTestId("wbs-row").filter({ hasText: PKG }).getByTestId("wbs-execution-mode").click();
  const dlg = page.getByTestId("execution-mode-dialog");
  await dlg.getByLabel("Duração (dias úteis)").fill("5");
  await dlg.getByLabel("Horas planejadas").fill("50");
  await dlg.getByLabel("Custo planejado").fill("5000");
  await dlg.getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText("Modo de execução atualizado")).toBeVisible();
  await expect(page.getByTestId("wbs-row").filter({ hasText: PKG }).getByText("Ágil", { exact: true })).toBeVisible();
  await shoot(page, "01-eap-pacote-agil");

  const sch = await apiCall(page, "GET", `${base}/schedule`);
  ids.block = (sch.tasks as { id: string; isAgileBlock: boolean }[]).find((t) => t.isAgileBlock)!.id;
  await apiCall(page, "POST", `${base}/schedule/dependencies`, { predecessorId: ids.a, successorId: ids.block, type: "fs", lagDays: 0 });
  await tab(page, "Cronograma").click();
  await expect(page.getByText("Bloco ágil")).toBeVisible();

  await tab(page, "Pacotes ágeis").click();
  await page.getByTestId("package-team-open").click();
  const team = page.getByTestId("package-team-dialog");
  await team.getByLabel("Product Owner").selectOption({ label: COLAB_NAME });
  await team.getByLabel("Scrum Master").selectOption({ label: PMO_NAME });
  await team.getByRole("group", { name: "Developers" }).getByLabel(GESTOR_NAME).check();
  await team.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Time do pacote atualizado")).toBeVisible();
  await expect(page.getByTestId("package-po")).toContainText(COLAB_NAME);
  await expect(page.getByTestId("package-sm")).toContainText(PMO_NAME);
  await shoot(page, "02-pacotes-ageis-time");
});

test("HIB-03 HIB-04 item Feito move o % do pacote; sprint além do pacote mostra o aviso com atalho de CR", async ({ page }) => {
  const base = `/api/projects/${projectId}`;
  const pbase = `${base}/packages/${ids.pkg}/scrum`;
  await apiLogin(page, USERS.pmo);
  await apiCall(page, "POST", `${pbase}/dod`, { criteria: ["Código revisado", "Testes passando"] });
  await apiLogin(page, USERS.gestor);
  await apiCall(page, "POST", `${base}/raci`, { wbsNodeId: ids.deliverable, personId: ids.clara, letter: "a" });
  await apiCall(page, "POST", `${base}/risks/review`);
  await apiLogin(page, USERS.colab);
  await apiCall(page, "POST", `${base}/baseline/approve`);
  await apiLogin(page, USERS.gestor);
  await apiCall(page, "POST", `${base}/phase/advance`);
  const items: Record<string, string> = {};
  for (const [title, estimate] of [["Formulário de chamado", 3], ["Consulta de chamados", 5], ["Busca", 2]] as const) {
    items[title] = (await apiCall(page, "POST", `${pbase}/backlog`, { title, kind: "story", estimate })).id;
  }
  await apiLogin(page, USERS.colab);
  for (const id of Object.values(items)) await apiCall(page, "POST", `${pbase}/backlog/${id}/refine`);
  await apiLogin(page, USERS.gestor);
  const sp = await apiCall(page, "POST", `${pbase}/sprints`);
  await apiCall(page, "PATCH", `${pbase}/sprints/${sp.id}`, {
    goal: "Cliente abre e consulta chamados", plan: "Formulário e consulta", startDate: TODAY, endDate: addDays(TODAY, 27),
  });
  for (const t of ["Formulário de chamado", "Consulta de chamados"]) {
    await apiCall(page, "POST", `${pbase}/sprints/${sp.id}/items`, { backlogItemId: items[t] });
  }
  await apiLogin(page, USERS.pmo);
  await apiCall(page, "POST", `${pbase}/sprints/${sp.id}/start`, { heldOn: TODAY, durationMinutes: 120 });
  await apiLogin(page, USERS.gestor);
  const done = items["Formulário de chamado"]!;
  const dod = await apiCall(page, "GET", `${pbase}/dod`);
  await apiCall(page, "POST", `${pbase}/backlog/${done}/status`, { status: "in_progress" });
  await apiCall(page, "POST", `${pbase}/backlog/${done}/dod-checks`, { checked: (dod.current.criteria as { id: string }[]).map((c) => c.id) });
  await apiCall(page, "POST", `${pbase}/backlog/${done}/done`);

  await login(page, USERS.gestor);
  await openProject(page);
  await tab(page, "Pacotes ágeis").click();
  await expect(page.getByTestId("package-percent")).toHaveText("30%");
  await expect(page.getByText(/depois do término planejado do pacote/).first()).toBeVisible();
  await expect(page.getByTestId("package-open-cr")).toBeVisible();
  await shoot(page, "03-pacote-hib04");
  await page.getByTestId("package-open-cr").click();
  await expect(tab(page, "Baseline e CR")).toHaveAttribute("aria-selected", "true");
});

test("HIB-05 a patrocinadora tenta aceitar a entrega com itens ativos no pacote e é recusada", async ({ page }) => {
  await login(page, USERS.colab);
  await openProject(page);
  await tab(page, "EAP").click();
  await page.getByRole("button", { name: "Registrar aceite" }).click();
  await expect(page.getByText("HIB-05").first()).toBeVisible();
  await expect(page.getByText(/Consulta de chamados \(pacote Portal web\)/)).toBeVisible();
  await shoot(page, "04-aceite-hib05");
});
