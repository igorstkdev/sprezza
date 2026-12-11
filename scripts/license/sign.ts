// Ferramenta do fornecedor: emite o arquivo .lic de uma organização (§11.2).
// Uso:
//   pnpm exec tsx scripts/license/sign.ts --key <privada.pem> --org-name "Empresa" \
//     --max-users 50 --valid-until 2027-12-31 [--org-id <uuid>] [--out empresa.lic]
// Sem --org-id gera um id novo (instalação nova: o instalador cria a org com ele).
// Na renovação, use o "código da instalação" mostrado na tela Licença.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { signLicense } from "../../apps/api/src/lib/license.js";

const { values } = parseArgs({
  options: {
    key: { type: "string" },
    "org-id": { type: "string" },
    "org-name": { type: "string" },
    "max-users": { type: "string" },
    "valid-until": { type: "string" },
    out: { type: "string" },
  },
});
if (!values.key || !values["org-name"] || !values["max-users"] || !values["valid-until"]) {
  console.error("Uso: --key <privada.pem> --org-name <nome> --max-users <n> --valid-until AAAA-MM-DD [--org-id <uuid>] [--out arquivo.lic]");
  process.exit(1);
}
const data = {
  orgId: values["org-id"] ?? randomUUID(),
  orgName: values["org-name"],
  maxActiveUsers: Number(values["max-users"]),
  validUntil: values["valid-until"],
  issuedAt: new Date().toISOString().slice(0, 10),
};
const text = signLicense(data, readFileSync(values.key, "utf8"));
const out = values.out ?? `${data.orgName.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}.lic`;
writeFileSync(out, text);
console.log(`Licença gravada em ${out}: org ${data.orgId}, ${data.maxActiveUsers} usuários, até ${data.validUntil}.`);
