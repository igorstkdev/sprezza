// Build de produção da API (fatia 12): bundle único com esbuild para o
// pacote de instalação. Módulos nativos e o driver pg ficam fora do bundle
// e vão em node_modules (pnpm deploy --prod).
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

await build({
  entryPoints: { server: "src/server.ts", "ops-cli": "src/ops-cli.ts" },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outExtension: { ".js": ".mjs" },
  sourcemap: true,
  external: ["argon2", "pg", "pg-native"],
  // A chave de licença de desenvolvimento não vale no pacote (license-keys.ts).
  define: {
    "process.env.SPREZZA_BUILD": '"production"',
    "process.env.SPREZZA_VERSION": JSON.stringify(version),
  },
  // Bibliotecas CommonJS dentro de ESM precisam de require.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "info",
});
