// Recria o banco sprezza_e2e do zero, aplica as migrações e cria os dados dos fluxos.
import pg from "pg";
import { runMigrations } from "../apps/api/src/db/migrate.js";
import { createOrg, createPerson, createProject, createTask, createUser } from "../apps/api/src/db/seed.js";
import { installDevLicense } from "../apps/api/src/db/dev-license.js";
import {
  APP_URL,
  COLAB_NAME,
  E2E_DB,
  FREE_PERSON,
  OWNER_BASE,
  OWNER_URL,
  PASSWORD,
  PROJECTS,
  TASK_NAMES,
  TEMP_PASSWORD,
  USERS,
} from "./env.js";

const admin = new pg.Client({ connectionString: `${OWNER_BASE}/sprezza` });
await admin.connect();
await admin.query(`drop database if exists ${E2E_DB} with (force)`);
await admin.query(`create database ${E2E_DB}`);
await admin.end();

await runMigrations(OWNER_URL, APP_URL);

const pool = new pg.Pool({ connectionString: OWNER_URL });
const org = await createOrg(pool, "Organização E2E");
await installDevLicense(pool, org, "Organização E2E");
const mk = (username: string, name: string, role: "admin" | "contributor", password: string, mustChangePassword = false) =>
  createUser(pool, org, { username, name, email: `${username}@exemplo.test`, password, role, mustChangePassword });
await mk(USERS.admin, "Ana Admin E2E", "admin", PASSWORD);
await mk(USERS.novo, "Nelson Novo", "contributor", TEMP_PASSWORD, true);
await mk(USERS.bloqueio, "Bia Bloqueio", "contributor", PASSWORD);
await createPerson(pool, org, { name: FREE_PERSON, email: "sem.usuario@exemplo.test" });

// Fatia 2: PMO, Gestor (Gerente do E2E-A) e Colaboradora já com 60% no E2E-B.
const user = (username: string, name: string, role: "pmo" | "manager" | "contributor") =>
  createUser(pool, org, { username, name, email: `${username}@exemplo.test`, password: PASSWORD, role });
await user(USERS.pmo, "Paula PMO E2E", "pmo");
const gestor = await user(USERS.gestor, "Gustavo Gestor E2E", "manager");
const colab = await user(USERS.colab, COLAB_NAME, "contributor");
const projetoHoras = await createProject(pool, org, {
  code: PROJECTS.horas,
  name: "Projeto de horas",
  type: "traditional",
  members: [
    { personId: gestor.personId, role: "project_manager" },
    { personId: colab.personId, role: "team_member" },
  ],
});
const projetoOutro = await createProject(pool, org, {
  code: PROJECTS.outro,
  name: "Outro projeto",
  type: "simple",
  members: [{ personId: colab.personId, role: "member", allocationPct: 60 }],
});
// Fatia 3: horas exigem tarefa; cada projeto do fluxo de horas tem ao menos uma.
await createTask(pool, org, { projectId: projetoHoras, name: TASK_NAMES.horas });
await createTask(pool, org, { projectId: projetoOutro, name: TASK_NAMES.outro });
await pool.end();
console.log("Banco e2e pronto.");
