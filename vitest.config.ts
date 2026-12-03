import { defineConfig } from "vitest/config";

// `pnpm test -- NUC` filtra pelos arquivos de regra (ex.: NUC.rules.test.ts).
export default defineConfig({
  test: {
    projects: ["apps/api", "packages/shared"],
  },
});
