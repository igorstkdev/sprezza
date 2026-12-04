import { defineConfig } from "@playwright/test";
import { API_PORT, APP_URL, WEB_PORT } from "./e2e/env";

// Rode com `pnpm test:e2e` (prepara o banco sprezza_e2e antes). Docker Desktop aberto.
// Usa o Microsoft Edge já instalado no Windows: nenhum navegador é baixado.
export default defineConfig({
  testDir: "./e2e",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    channel: "msedge",
    headless: true,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  // node direto, sem pnpm/tsx no meio: no Windows o Playwright só encerra o processo
  // que ele abriu, e um node "neto" ficaria vivo segurando a porta e o terminal.
  // 127.0.0.1 e não localhost: no Node atual "localhost" resolve para ::1 e a API escuta só IPv4.
  webServer: [
    {
      command: "node --import tsx src/server.ts",
      cwd: "apps/api",
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: APP_URL,
        API_PORT: String(API_PORT),
        COOKIE_SECURE: "false",
        ACCESS_LOG_PATH: "logs/e2e-access.log",
      },
    },
    {
      command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${WEB_PORT} --strictPort --bypass-lock`,
      cwd: "apps/web",
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      env: { SPREZZA_API_URL: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
