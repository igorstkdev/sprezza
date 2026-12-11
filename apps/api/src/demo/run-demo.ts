// Executa a demonstração numa organização: sobe a API em memória (sem porta,
// sem varreduras automáticas) e chama loadDemo. Usado pelo `ops-cli demo`
// (instalação) e pelo `pnpm db:demo` (desenvolvimento).
import pg from "pg";
import { buildApp } from "../app.js";
import { createDb } from "../db/client.js";
import { loadDemo, type DemoResult } from "./demo-scenario.js";

export async function runDemo(opts: {
  ownerUrl: string;
  appUrl: string;
  orgId?: string;
  log?: (msg: string) => void;
}): Promise<DemoResult & { orgName: string }> {
  const owner = new pg.Pool({ connectionString: opts.ownerUrl, max: 2 });
  const { pool, db } = createDb(opts.appUrl);
  const app = await buildApp({ databaseUrl: opts.appUrl, cookieSecure: false, logger: false, dailySweep: false });
  try {
    const orgs = await owner.query<{ id: string; name: string }>(
      "select id, name from organization where archived_at is null order by created_at",
    );
    const org = opts.orgId ? orgs.rows.find((o) => o.id === opts.orgId) : orgs.rows.length === 1 ? orgs.rows[0] : undefined;
    if (!org) {
      throw new Error(
        opts.orgId
          ? `Organização ${opts.orgId} não encontrada.`
          : `Há ${orgs.rows.length} organizações; informe --org-id (${orgs.rows.map((o) => `${o.name}: ${o.id}`).join("; ")}).`,
      );
    }
    const r = await loadDemo({ app, db, owner, orgId: org.id, ...(opts.log ? { log: opts.log } : {}) });
    return { ...r, orgName: org.name };
  } finally {
    await app.close();
    await pool.end();
    await owner.end();
  }
}
