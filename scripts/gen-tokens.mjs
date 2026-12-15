// Gera apps/web/src/styles/tokens.css a partir de docs/design/tokens.json.
// Rode `pnpm --filter @sprezza/web tokens` quando o Design System mudar.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const t = JSON.parse(readFileSync(path.join(root, "docs/design/tokens.json"), "utf8"));
const colors = t.color.tokens;
const vars = (theme) => colors.map((c) => `  --${c.name}: ${c.value[theme]};`).join("\n");
const flat = [
  ...t.spacing.tokens, ...t.radius.tokens, ...t.shadow.tokens,
].map((x) => `  --${x.name}: ${x.value};`).join("\n");

const css = `/* GERADO por scripts/gen-tokens.mjs a partir de docs/design/tokens.json. Não editar à mão. */
:root {
  --sz-font-sans: ${t.type.families.sans};
  --sz-font-mono: ${t.type.families.mono};
${flat}
}
:root, [data-theme="light"] {
  color-scheme: light;
${vars("light")}
}
[data-theme="dark"] {
  color-scheme: dark;
${vars("dark")}
}
@media (prefers-color-scheme: dark) {
  [data-theme="system"] {
    color-scheme: dark;
${vars("dark").replace(/^ {2}/gm, "    ")}
  }
}
`;
writeFileSync(path.join(root, "apps/web/src/styles/tokens.css"), css);

// Mapeamento para o Tailwind: só os tokens existem como utilitários.
const theme = `/* GERADO por scripts/gen-tokens.mjs. Não editar à mão. */
@theme inline {
  --color-*: initial;
${colors.map((c) => `  --color-${c.name}: var(--${c.name});`).join("\n")}
  --font-*: initial;
  --font-sans: var(--sz-font-sans);
  --font-mono: var(--sz-font-mono);
  --radius-*: initial;
${t.radius.tokens.map((r) => `  --${r.name}: ${r.value};`).join("\n")}
  --shadow-*: initial;
${t.shadow.tokens.map((x) => `  --${x.name}: ${x.value};`).join("\n")}
  --text-*: initial;
${t.type.groups.flatMap((g) => g.styles).map((s) => `  --text-${s.name}: ${s.fontSize};\n  --text-${s.name}--line-height: ${s.lineHeight};\n  --text-${s.name}--font-weight: ${s.fontWeight};`).join("\n")}
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
}
`;
writeFileSync(path.join(root, "apps/web/src/styles/theme.css"), theme);
console.log("tokens.css e theme.css gerados.");
