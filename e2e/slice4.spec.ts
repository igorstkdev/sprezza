// Fluxo da fatia 4: Tradicional → TAP (TRD-01) → patrocinador aprova → Planejamento
// → cronograma do gabarito G1 com caminho crítico (TRD-07) → ciclo recusado (TRD-08).
// A EAP e as tarefas são montadas pela API da própria sessão, para o teste ficar curto;
// o que se confere na tela é o gate, a aprovação, o cronograma, o Gantt e a recusa.
import { expect, test, type Page } from "@playwright/test";
import { COLAB_NAME, PASSWORD, USERS } from "./env";

const CODE = "E2E-T4";
const NAME = "Projeto Tradicional E2E";

const CHARTER = {
  objective: "Implantar o novo ERP",
  justification: "Sistema atual sem suporte",
  macroScope: "Financeiro e compras",
  outOfScope: "RH",
  assumptions: "Fornecedor contratado",
  constraints: "Orçamento fechado",
  keyMilestones: [{ name: "Go-live", date: "2027-05-04" }],
  estimatedBudget: 250000,
  keyStakeholders: "Diretoria financeira",
  successCriteria: "Fechamento do mês no novo sistema",
};

// Gabarito G1 (docs/spec/fixtures/g1-cpm.json).
const G1_TASKS: [string, string, number][] = [
  ["A", "Levantamento de requisitos", 3],
  ["B", "Desenho da solução", 4],
  ["C", "Contratação de fornecedor", 2],
  ["D", "Configuração do sistema", 5],
  ["E", "Preparação de infraestrutura", 3],
  ["F", "Integração", 2],
  ["G", "Treinamento da equipe", 4],
  ["H", "Homologação", 2],
  ["M", "Go-live (marco)", 0],
];
const G1_DEPS: [string, string, string, number][] = [
  ["A", "B", "fs", 0], ["A", "C", "fs", 0], ["B", "D", "fs", 0], ["C", "E", "fs", 0], ["D", "F", "fs", 0],
  ["E", "F", "fs", 0], ["D", "G", "ss", 2], ["F", "H", "fs", 0], ["G", "H", "ff", 1], ["H", "M", "fs", 0],
];

async function login(page: Page, username: string) {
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

async function apiCall(page: Page, method: "POST" | "PATCH", url: string, data?: unknown) {
  const r = await page.request.fetch(url, { method, data: data ?? {} });
  expect(r.ok(), `${method} ${url}: ${await r.text()}`).toBeTruthy();
  return r.json();
}

test.describe.configure({ mode: "serial" });
let projectId = "";

test("TRD-01 Gestor cria Tradicional; avançar sem TAP aprovado é recusado com o que falta", async ({ page }) => {
  await login(page, USERS.gestor);
  await page.getByRole("link", { name: "Projetos", exact: true }).click();
  await page.getByRole("button", { name: "Novo projeto" }).click();
  const create = page.getByRole("dialog", { name: "Novo projeto" });
  await create.getByText("Tradicional", { exact: true }).click();
  await create.getByLabel(/^Código/).fill(CODE);
  await create.getByLabel(/^Nome/).fill(NAME);
  await create.getByLabel(/^Patrocinador/).selectOption({ label: COLAB_NAME });
  await create.getByLabel(/^Data de início/).fill("2027-04-12");
  await create.getByRole("button", { name: "Criar projeto" }).click();
  await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
  projectId = page.url().split("/").pop()!;

  await expect(page.getByText("Termo de Abertura (TAP)")).toBeVisible();
  await page.getByRole("button", { name: "Avançar para Planejamento" }).click();
  await expect(page.getByText("TRD-01").first()).toBeVisible();
  await expect(page.getByText("Aprovação do patrocinador")).toBeVisible();

  // Rascunho completo (pela API da sessão); o Gestor não vê "Aprovar TAP".
  await apiCall(page, "PATCH", `/api/projects/${projectId}/charter`, CHARTER);
  await page.reload();
  await expect(page.getByText("Termo de Abertura (TAP)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Aprovar TAP" })).toHaveCount(0);
});

test("TRD-01 a patrocinadora aprova o TAP e o Gestor avança para o Planejamento", async ({ page }) => {
  await login(page, USERS.colab);
  await openProject(page);
  await page.getByRole("button", { name: "Aprovar TAP" }).click();
  await expect(page.getByText(new RegExp(`Aprovado por ${COLAB_NAME}`))).toBeVisible();

  await page.context().clearCookies();
  await login(page, USERS.gestor);
  await openProject(page);
  await page.getByRole("button", { name: "Avançar para Planejamento" }).click();
  await expect(page.getByText("Projeto avançou de fase")).toBeVisible();
  await expect(page.getByRole("list", { name: "Fases do projeto" }).getByText("Planejamento")).toBeVisible();
});

test("TRD-07 cronograma do G1: 16 dias úteis, caminho crítico no Gantt; TRD-08 ciclo recusado na tela", async ({ page }) => {
  await login(page, USERS.gestor);
  const phase = await apiCall(page, "POST", `/api/projects/${projectId}/wbs`, { kind: "phase", name: "Implantação" });
  const del = await apiCall(page, "POST", `/api/projects/${projectId}/wbs`, { kind: "deliverable", parentId: phase.id, name: "Sistema" });
  const pkg = await apiCall(page, "POST", `/api/projects/${projectId}/wbs`, { kind: "work_package", parentId: del.id, name: "Go-live" });
  const ids: Record<string, string> = {};
  for (const [k, name, d] of G1_TASKS) {
    const r = await apiCall(page, "POST", `/api/projects/${projectId}/schedule/tasks`, {
      wbsNodeId: pkg.id, name, durationDays: d, kind: d === 0 ? "milestone" : "task",
    });
    ids[k] = r.taskId;
  }
  for (const [p, s, type, lag] of G1_DEPS) {
    await apiCall(page, "POST", `/api/projects/${projectId}/schedule/dependencies`, {
      predecessorId: ids[p], successorId: ids[s], type, lagDays: lag,
    });
  }

  await openProject(page);
  await page.getByRole("tab", { name: "Cronograma" }).click();
  await expect(page.getByText("16 dias úteis")).toBeVisible();
  const grid = page.getByRole("table", { name: "Cronograma" });
  await expect(grid.getByRole("row", { name: /Desenho da solução/ }).getByText("Crítica")).toBeVisible();
  await expect(grid.getByRole("row", { name: /Contratação de fornecedor/ }).getByText("Crítica")).toHaveCount(0);

  await page.getByRole("tab", { name: "Gantt" }).click();
  await expect(page.getByText("Caminho crítico", { exact: true }).first()).toBeVisible();

  // TRD-08: tentar pôr Homologação como antecessora de Levantamento.
  await page.getByRole("tab", { name: "Cronograma" }).click();
  await grid.getByRole("button", { name: "Editar antecessoras: Levantamento de requisitos" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Tarefa antecessora").selectOption({ label: "8 · Homologação" });
  await dlg.getByRole("button", { name: "Adicionar antecessora" }).click();
  await expect(dlg.getByText("TRD-08").first()).toBeVisible();
  await expect(dlg.getByText(/Dependências sem ciclo/)).toBeVisible();
});
