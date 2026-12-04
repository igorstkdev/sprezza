// Criação de organizações, pessoas, usuários e projetos com o papel dono do
// banco. Usado pelo seed de desenvolvimento e pelos testes.
import type pg from "pg";
import type { GlobalRole, ProjectRole, ProjectType } from "@sprezza/shared";
import { hashPassword } from "../lib/password.js";

type Q = Pick<pg.PoolClient, "query">;

async function inOrg<T>(pool: pg.Pool, orgId: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("select set_config('app.org_id', $1, true)", [orgId]);
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

export async function createOrg(pool: pg.Pool, name: string): Promise<string> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query<{ id: string }>(
      "insert into organization (name) values ($1) returning id",
      [name],
    );
    const id = rows[0]!.id;
    await c.query("select set_config('app.org_id', $1, true)", [id]);
    await c.query("insert into org_policy default values");
    await c.query("insert into work_calendar default values");
    await c.query("COMMIT");
    return id;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

export interface SeedUser {
  name: string;
  email: string;
  username: string;
  password: string;
  role: GlobalRole;
  mustChangePassword?: boolean;
  jobTitle?: string;
}

export interface CreatedUser {
  userId: string;
  personId: string;
  username: string;
  password: string;
  role: GlobalRole;
}

async function insertUser(c: Q, u: SeedUser): Promise<CreatedUser> {
  const p = await c.query<{ id: string }>(
    "insert into person (name, email, job_title) values ($1, $2, $3) returning id",
    [u.name, u.email, u.jobTitle ?? null],
  );
  const personId = p.rows[0]!.id;
  const hash = await hashPassword(u.password);
  const r = await c.query<{ id: string }>(
    `insert into app_user (person_id, username, password_hash, global_role, must_change_password)
     values ($1, $2, $3, $4, $5) returning id`,
    [personId, u.username, hash, u.role, u.mustChangePassword ?? false],
  );
  return { userId: r.rows[0]!.id, personId, username: u.username, password: u.password, role: u.role };
}

export function createUser(pool: pg.Pool, orgId: string, u: SeedUser): Promise<CreatedUser> {
  return inOrg(pool, orgId, (c) => insertUser(c, u));
}

export function createPerson(pool: pg.Pool, orgId: string, p: { name: string; email: string }): Promise<string> {
  return inOrg(pool, orgId, async (c) => {
    const r = await c.query<{ id: string }>("insert into person (name, email) values ($1, $2) returning id", [p.name, p.email]);
    return r.rows[0]!.id;
  });
}

export interface SeedMember {
  personId: string;
  role: ProjectRole;
  allocationPct?: number;
  startDate?: string;
  endDate?: string;
}

/**
 * Projeto com membros gravados direto no banco. Não passa pelo serviço de
 * alocação: não avalia a NUC-06 (o seed de desenvolvimento grava o alerta).
 */
export function createProject(
  pool: pg.Pool,
  orgId: string,
  p: { code: string; name: string; type: ProjectType; members?: SeedMember[] },
): Promise<string> {
  return inOrg(pool, orgId, async (c) => {
    const r = await c.query<{ id: string }>(
      "insert into project (code, name, type) values ($1, $2, $3) returning id",
      [p.code, p.name, p.type],
    );
    const id = r.rows[0]!.id;
    for (const m of p.members ?? []) {
      await c.query(
        `insert into project_member (project_id, person_id, role, allocation_pct, start_date, end_date)
         values ($1, $2, $3, $4, $5, $6)`,
        [id, m.personId, m.role, m.allocationPct ?? null, m.startDate ?? null, m.endDate ?? null],
      );
    }
    return id;
  });
}

export function createRateCard(
  pool: pg.Pool,
  orgId: string,
  r: { personId?: string; jobTitle?: string; hourlyRate: number; validFrom: string; validTo?: string },
) {
  return inOrg(pool, orgId, (c) =>
    c.query(
      "insert into rate_card (person_id, job_title, hourly_rate, valid_from, valid_to) values ($1, $2, $3, $4, $5)",
      [r.personId ?? null, r.jobTitle ?? null, r.hourlyRate, r.validFrom, r.validTo ?? null],
    ),
  );
}

export function createAlert(
  pool: pg.Pool,
  orgId: string,
  a: { ruleCode: string; title: string; entityType: string; entityId: string },
) {
  return inOrg(pool, orgId, (c) =>
    c.query("insert into alert (rule_code, severity, title, entity_type, entity_id) values ($1, 'warning', $2, $3, $4)", [
      a.ruleCode,
      a.title,
      a.entityType,
      a.entityId,
    ]),
  );
}

export function addViewerScope(pool: pg.Pool, orgId: string, userId: string, projectId: string) {
  return inOrg(pool, orgId, (c) =>
    c.query("insert into viewer_scope (user_id, project_id) values ($1, $2)", [userId, projectId]),
  );
}
