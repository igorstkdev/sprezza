// Recria o banco sprezza_e2e do zero, aplica as migrações e cria os dados dos fluxos.
import pg from "pg";
import { runMigrations } from "../apps/api/src/db/migrate.js";
import { createOrg, createPerson, createUser } from "../apps/api/src/db/seed.js";
import { APP_URL, E2E_DB, FREE_PERSON, OWNER_BASE, OWNER_URL, PASSWORD, TEMP_PASSWORD, USERS } from "./env.js";

const admin = new pg.Client({ connectionString: `${OWNER_BASE}/sprezza` });
await admin.connect();
await admin.query(`drop database if exists ${E2E_DB} with (force)`);
await admin.query(`create database ${E2E_DB}`);
await admin.end();

await runMigrations(OWNER_URL, APP_URL);

const pool = new pg.Pool({ connectionString: OWNER_URL });
const org = await createOrg(pool, "Organização E2E");
const mk = (username: string, name: string, role: "admin" | "contributor", password: string, mustChangePassword = false) =>
  createUser(pool, org, { username, name, email: `${username}@exemplo.test`, password, role, mustChangePassword });
await mk(USERS.admin, "Ana Admin E2E", "admin", PASSWORD);
await mk(USERS.novo, "Nelson Novo", "contributor", TEMP_PASSWORD, true);
await mk(USERS.bloqueio, "Bia Bloqueio", "contributor", PASSWORD);
await createPerson(pool, org, { name: FREE_PERSON, email: "sem.usuario@exemplo.test" });
await pool.end();
console.log("Banco e2e pronto.");
