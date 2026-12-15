// Criação de organizações, pessoas, usuários e projetos com o papel dono do
// banco. Usado pelo seed de desenvolvimento e pelos testes.
import type pg from "pg";
import type { GlobalRole, ProjectRole, ProjectType } from "@sprezza/shared";
import { hashPassword } from "../lib/password.js";
import type { SignedLicense } from "../lib/license.js";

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

export async function createOrg(pool: pg.Pool, name: string, opts: { id?: string } = {}): Promise<string> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    // Fatia 12: na instalação a org nasce com o id da licença (o fornecedor já assinou).
    const { rows } = await c.query<{ id: string }>(
      // USR-08: a org nova já nasce marcada; só as que existiam antes do Proprietário são promovidas (migrate.ts).
      `insert into organization (id, name, settings) values (coalesce($2::uuid, uuid_generate_v7()), $1, '{"ownerBootstrap": true}'::jsonb) returning id`,
      [name, opts.id ?? null],
    );
    const id = rows[0]!.id;
    await c.query("select set_config('app.org_id', $1, true)", [id]);
    await c.query("insert into org_policy default values");
    await c.query("insert into work_calendar default values");
    // Status padrão do Simples (§6.1); o PMO acrescenta os seus.
    await c.query(
      `insert into simple_task_status (name, category, position, is_default) values
         ('Não iniciada', 'not_started', 0, true), ('Em andamento', 'in_progress', 1, false),
         ('Concluída', 'completed', 2, false), ('Cancelada', 'cancelled', 3, false)`,
    );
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
  p: { code: string; name: string; type: ProjectType; members?: SeedMember[]; startDate?: string },
): Promise<string> {
  return inOrg(pool, orgId, async (c) => {
    // Tradicional (fatia 4): nasce na Iniciação, com início, patrocinador e
    // gerente tirados dos membros (sponsor / project_manager), e o TAP vazio.
    const predictive = p.type === "traditional" || p.type === "hybrid";
    const pick = (role: string) => p.members?.find((m) => m.role === role)?.personId ?? null;
    const r = await c.query<{ id: string }>(
      `insert into project (code, name, type, phase, start_date, sponsor_person_id, manager_person_id)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [
        p.code, p.name, p.type,
        predictive ? "initiation" : null,
        p.startDate ?? (predictive ? "2027-01-04" : null),
        predictive ? pick("sponsor") : null,
        predictive ? pick("project_manager") : null,
      ],
    );
    if (p.type === "traditional") await c.query("insert into charter (project_id) values ($1)", [r.rows[0]!.id]);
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

/** Tarefa gravada direto no banco (alvo de apontamento nos testes e no seed). */
export function createTask(
  pool: pg.Pool,
  orgId: string,
  t: { projectId: string; name: string; code?: string; plannedStart?: string; plannedFinish?: string; responsiblePersonId?: string },
): Promise<string> {
  // Roda como dono do banco (sem RLS): o status padrão é filtrado pela org à mão.
  return inOrg(pool, orgId, async (c) => {
    // Tradicional/Híbrido: a tarefa fica num pacote de trabalho (fatia 4); usa
    // (ou cria) o ramo "Geral" → "Geral" → "Geral" da EAP.
    const type = (await c.query<{ type: string }>("select type::text as type from project where id = $1", [t.projectId])).rows[0]!.type;
    let wbs: string | null = null;
    if (type === "traditional" || type === "hybrid") {
      const found = await c.query<{ id: string }>(
        "select id from wbs_node where project_id = $1 and kind = 'work_package' and archived_at is null order by rank limit 1",
        [t.projectId],
      );
      wbs = found.rows[0]?.id ?? null;
      if (!wbs) {
        const add = async (kind: string, parent: string | null, code: string) =>
          (await c.query<{ id: string }>(
            `insert into wbs_node (project_id, parent_id, kind, code, name, rank) values ($1, $2, $3, $4, 'Geral', 'i') returning id`,
            [t.projectId, parent, kind, code],
          )).rows[0]!.id;
        const ph = await add("phase", null, "1");
        const de = await add("deliverable", ph, "1.1");
        wbs = await add("work_package", de, "1.1.1");
      }
    }
    const r = await c.query<{ id: string }>(
      // Fatia 5a (TRD-18): no Tradicional só tarefa em andamento recebe horas, e
      // esta tarefa é o alvo de apontamento dos testes e do seed: nasce em andamento.
      `insert into task (project_id, wbs_node_id, code, name, status, simple_status_id, rank, planned_start, planned_finish,
                         responsible_person_id, duration_days, actual_start)
       values ($1, $7,
               coalesce($2, (select (count(*) + 1)::text from task where project_id = $1)),
               $3, case when $8 = 'traditional' then 'in_progress' else 'not_started' end::task_status,
               case when $7::uuid is null then
                 (select id from simple_task_status where is_default and archived_at is null and org_id = app_org_id()) end,
               lpad((select count(*) + 1 from task where project_id = $1)::text, 6, '0'),
               $4, $5, $6, case when $7::uuid is not null then 1 end,
               case when $8 = 'traditional' then current_date end)
       returning id`,
      [t.projectId, t.code ?? null, t.name, t.plannedStart ?? null, t.plannedFinish ?? null, t.responsiblePersonId ?? null, wbs, type],
    );
    return r.rows[0]!.id;
  });
}

/** Grava a licença já conferida da org (instalação, seed e testes; INS-03 confere antes). */
export function saveLicense(pool: pg.Pool, orgId: string, signed: SignedLicense): Promise<void> {
  return inOrg(pool, orgId, async (c) => {
    const d = signed.data;
    await c.query(
      `insert into license (org_name, max_active_users, valid_until, issued_at, payload, signature)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (org_id) do update set org_name = excluded.org_name, max_active_users = excluded.max_active_users,
         valid_until = excluded.valid_until, issued_at = excluded.issued_at, payload = excluded.payload, signature = excluded.signature`,
      [d.orgName, d.maxActiveUsers, d.validUntil, d.issuedAt, signed.payload, signed.signature],
    );
  });
}
