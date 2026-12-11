// Ferramenta do fornecedor: gera um par de chaves Ed25519 para licenças.
// Uso: pnpm exec tsx scripts/license/keygen.ts <pasta>
// A chave privada NUNCA entra no repositório; a pública vai para
// apps/api/src/lib/license-keys.ts.
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("Uso: tsx scripts/license/keygen.ts <pasta>");
  process.exit(1);
}
const priv = join(dir, "sprezza-license-private.pem");
if (existsSync(priv)) {
  console.error(`Já existe ${priv}. Não sobrescrevo uma chave privada.`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
writeFileSync(priv, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
writeFileSync(join(dir, "sprezza-license-public.pem"), publicKey.export({ type: "spki", format: "pem" }));
console.log(`Chaves geradas em ${dir}. Guarde a privada com cópia de segurança.`);
