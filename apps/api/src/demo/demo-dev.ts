// Desenvolvimento: `pnpm db:demo [--org-id <uuid>] [--new-org "Nome"]`.
// Com --new-org cria a organização (com licença de desenvolvimento) antes.
import { parseArgs } from "node:util";
import pg from "pg";
import { requireEnv } from "../lib/env.js";
import { createOrg } from "../db/seed.js";
import { installDevLicense } from "../db/dev-license.js";
import { runDemo } from "./run-demo.js";
import { DEMO_PASSWORD } from "./demo-scenario.js";

const { values } = parseArgs({ options: { "org-id": { type: "string" }, "new-org": { type: "string" } } });
const ownerUrl = requireEnv("DATABASE_OWNER_URL");
let orgId = values["org-id"];
if (values["new-org"]) {
  const pool = new pg.Pool({ connectionString: ownerUrl, max: 1 });
  orgId = await createOrg(pool, values["new-org"]);
  await installDevLicense(pool, orgId, values["new-org"]);
  await pool.end();
}
const r = await runDemo({ ownerUrl, appUrl: requireEnv("DATABASE_URL"), ...(orgId ? { orgId } : {}), log: (m) => console.log(`- ${m}`) });
console.log(`\nDemonstração carregada em "${r.orgName}". Senha de todos: ${DEMO_PASSWORD}`);
for (const u of r.users) console.log(`  ${u.username.padEnd(16)} ${u.name} (${u.role})`);
