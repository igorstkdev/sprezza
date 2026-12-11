import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// No pacote de instalação as migrações vão ao lado do bundle (SPREZZA_MIGRATIONS_DIR).
export const migrationsFolder =
  process.env.SPREZZA_MIGRATIONS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../db/migrations");

/**
 * Aplica as migrações como dono do banco e habilita o login do papel da
 * aplicação com a senha da DATABASE_URL.
 */
export async function runMigrations(ownerUrl: string, appUrl: string) {
  const pool = new pg.Pool({ connectionString: ownerUrl, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder });
    const appPassword = decodeURIComponent(new URL(appUrl).password);
    const client = await pool.connect();
    try {
      const pw = client.escapeLiteral(appPassword);
      await client.query(`ALTER ROLE sprezza_app LOGIN PASSWORD ${pw}`);
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

/**
 * Última migração (o `when` do journal do Drizzle): a do banco, ou a que
 * esta versão do Sprezza traz. Base da checagem de versão do backup (INS-05).
 */
export async function installedMigration(ownerUrl: string, source: "database" | "journal"): Promise<string | null> {
  if (source === "journal") {
    const j = JSON.parse(readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as {
      entries: { when: number }[];
    };
    const last = j.entries.at(-1);
    return last ? String(last.when) : null;
  }
  const pool = new pg.Pool({ connectionString: ownerUrl, max: 1 });
  try {
    const r = await pool.query<{ m: string | null }>("select max(created_at)::text as m from drizzle.__drizzle_migrations");
    return r.rows[0]?.m ?? null;
  } catch {
    return null;
  } finally {
    await pool.end();
  }
}

/** Migrações desta versão ainda não aplicadas no banco (CLI `check`). */
export async function pendingMigrations(ownerUrl: string): Promise<number> {
  const j = JSON.parse(readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as {
    entries: { when: number }[];
  };
  const db = await installedMigration(ownerUrl, "database");
  return j.entries.filter((e) => !db || e.when > Number(db)).length;
}
