import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../db/migrations");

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
