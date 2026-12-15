// Fatia 9b — portfólio e programa (cadastro do PMO) e painel do PMO (§8.3).
// Decisões do Igor de 09/12/2026 em docs/progresso.md:
//   - painel com as quatro perguntas, nesta ordem, e os filtros da §8.3;
//   - quem vê, pela §2.6 "Ver portfólio completo": PMO tudo, Gestor só os seus
//     projetos, Leitor o concedido; Admin e Colaborador não;
//   - Scrum e Simples entram com o que têm: prazo pela P85 (Scrum) ou pelo maior
//     término das tarefas abertas (Simples) × término do projeto; custo real ×
//     orçamento, "sem EAC", fora do total EAC do portfólio;
//   - capacidade: 12 semanas, ausência reduz a capacidade;
//   - ranking por gerente: média do índice do dia dos projetos ativos.
// Escolhas de implementação (para revisão): só projetos ativos entram no painel;
// o "gerente" do Scrum é o PO; o EAC principal é BAC/CPI (sem CPI, AC + (BAC − EV)).
import { sql, type SQL } from "drizzle-orm";
import {
  CAPACITY_WEEKS,
  can,
  type DashboardFilter,
  type PortfolioInput,
  type PortfolioUpdate,
  type ProgramInput,
  type ProgramUpdate,
} from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { capacityWeek, deviationWorkdays, type CapacityCell } from "../lib/portfolio.js";
import { addDays } from "../lib/workdays.js";
import { evmAt } from "./evm-service.js";
import { scopeForecast } from "./forecast-service.js";
import { loadPolicy } from "./policy-service.js";
import { ofCompany, visibleTo } from "./project-service.js";
import { practicesOf } from "./scrum-service.js";
import { loadCalendar, orgToday } from "./simple-rules-service.js";

// ---------------------------------------------------------------- portfólio e programa

export function listPortfolios(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute(
      sql`select id, name, description from portfolio where archived_at is null order by name`,
    );
    return r.rows;
  });
}

async function portfolioRow(tx: Tx, id: string) {
  const r = await tx.execute(sql`select id, name, description from portfolio where id = ${id} and archived_at is null`);
  if (!r.rows[0]) throw notFound("Portfólio");
  return r.rows[0];
}

export function createPortfolio(db: Db, auth: AuthCtx, input: PortfolioInput) {
  assertCan(auth, "managePortfolio");
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into portfolio (name, description) values (${input.name}, ${input.description ?? null}) returning id`,
    );
    return portfolioRow(tx, r.rows[0]!.id);
  });
}

export function updatePortfolio(db: Db, auth: AuthCtx, id: string, input: PortfolioUpdate) {
  assertCan(auth, "managePortfolio");
  return withTx(db, dbCtx(auth), async (tx) => {
    await portfolioRow(tx, id);
    const set: SQL[] = [];
    if (input.name !== undefined) set.push(sql`name = ${input.name}`);
    if (input.description !== undefined) set.push(sql`description = ${input.description ?? null}`);
    if (set.length) await tx.execute(sql`update portfolio set ${sql.join(set, sql`, `)} where id = ${id}`);
    return portfolioRow(tx, id);
  });
}

/** NUC-08: arquivar. Portfólio com programa ativo não é arquivado. */
export function archivePortfolio(db: Db, auth: AuthCtx, id: string) {
  assertCan(auth, "managePortfolio");
  return withTx(db, dbCtx(auth), async (tx) => {
    await portfolioRow(tx, id);
    const progs = await tx.execute<{ name: string } & Record<string, unknown>>(
      sql`select name from program where portfolio_id = ${id} and archived_at is null order by name`,
    );
    if (progs.rows.length) {
      throw new RuleError(422, "VALIDATION", "O portfólio ainda tem programas.", progs.rows.map((p) => `Arquivar o programa "${p.name}"`));
    }
    await tx.execute(sql`update portfolio set archived_at = now() where id = ${id}`);
    return { id };
  });
}

const PROGRAM_COLS = sql`g.id, g.name, g.portfolio_id as "portfolioId", f.name as "portfolioName"`;

export function listPrograms(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute(
      sql`select ${PROGRAM_COLS} from program g left join portfolio f on f.id = g.portfolio_id
          where g.archived_at is null order by f.name, g.name`,
    );
    return r.rows;
  });
}

async function programRow(tx: Tx, id: string) {
  const r = await tx.execute(
    sql`select ${PROGRAM_COLS} from program g left join portfolio f on f.id = g.portfolio_id where g.id = ${id} and g.archived_at is null`,
  );
  if (!r.rows[0]) throw notFound("Programa");
  return r.rows[0];
}

async function assertPortfolio(tx: Tx, id: string) {
  const r = await tx.execute(sql`select 1 from portfolio where id = ${id} and archived_at is null`);
  if (!r.rows.length) throw new RuleError(422, "VALIDATION", "Portfólio inválido.", ["Portfólio ativo"]);
}

export function createProgram(db: Db, auth: AuthCtx, input: ProgramInput) {
  assertCan(auth, "managePortfolio");
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertPortfolio(tx, input.portfolioId);
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into program (name, portfolio_id) values (${input.name}, ${input.portfolioId}) returning id`,
    );
    return programRow(tx, r.rows[0]!.id);
  });
}

export function updateProgram(db: Db, auth: AuthCtx, id: string, input: ProgramUpdate) {
  assertCan(auth, "managePortfolio");
  return withTx(db, dbCtx(auth), async (tx) => {
    await programRow(tx, id);
    const set: SQL[] = [];
    if (input.name !== undefined) set.push(sql`name = ${input.name}`);
    if (input.portfolioId !== undefined) {
      await assertPortfolio(tx, input.portfolioId);
      set.push(sql`portfolio_id = ${input.portfolioId}`);
    }
    if (set.length) await tx.execute(sql`update program set ${sql.join(set, sql`, `)} where id = ${id}`);
    return programRow(tx, id);
  });
}

/** NUC-08: arquivar. Programa com projeto ligado não é arquivado. */
export function archiveProgram(db: Db, auth: AuthCtx, id: string) {
  assertCan(auth, "managePortfolio");
  return withTx(db, dbCtx(auth), async (tx) => {
    await programRow(tx, id);
    const projs = await tx.execute<{ code: string } & Record<string, unknown>>(
      sql`select code from project where program_id = ${id} and archived_at is null order by code`,
    );
    if (projs.rows.length) {
      throw new RuleError(422, "VALIDATION", "O programa ainda tem projetos.", projs.rows.map((p) => `Desligar o projeto ${p.code}`));
    }
    await tx.execute(sql`update program set archived_at = now() where id = ${id}`);
    return { id };
  });
}

/** Liga (ou desliga, com null) o projeto a um programa. Só o PMO; auditado pelo trigger. */
export function setProjectProgram(db: Db, auth: AuthCtx, projectId: string, programId: string | null) {
  assertCan(auth, "managePortfolio");
  return withTx(db, dbCtx(auth), async (tx) => {
    const p = await tx.execute(sql`select 1 from project where id = ${projectId} and archived_at is null`);
    if (!p.rows.length) throw notFound("Projeto");
    if (programId) await programRow(tx, programId);
    await tx.execute(sql`update project set program_id = ${programId} where id = ${projectId}`);
    return { id: projectId, programId };
  });
}

// ---------------------------------------------------------------- painel do PMO

interface DashProject extends Record<string, unknown> {
  id: string;
  code: string;
  name: string;
  type: string;
  department: string | null;
  programId: string | null;
  programName: string | null;
  portfolioId: string | null;
  portfolioName: string | null;
  managerId: string | null;
  managerName: string | null;
  health: string;
  declared: string | null;
  adherence: number | null;
  endDate: string | null;
  budget: number | null;
  scopeId: string | null;
  practices: unknown;
}

function filters(f: DashboardFilter): SQL {
  const parts: SQL[] = [];
  if (f.portfolioId) parts.push(sql`pr.portfolio_id = ${f.portfolioId}`);
  if (f.programId) parts.push(sql`p.program_id = ${f.programId}`);
  if (f.department) parts.push(sql`lower(btrim(p.department)) = lower(btrim(${f.department}))`);
  if (f.type) parts.push(sql`p.type = ${f.type}`);
  if (f.managerId) parts.push(sql`coalesce(p.manager_person_id, a.product_owner_id) = ${f.managerId}`);
  if (f.health) parts.push(sql`coalesce(h.overall::text, 'n_a') = ${f.health}`);
  // Pedido do Igor (14/12/2026): filtro por projeto e por empresa do grupo.
  if (f.projectId) parts.push(sql`p.id = ${f.projectId}`);
  if (f.companyId) parts.push(ofCompany(f.companyId));
  return parts.length ? sql`and ${sql.join(parts, sql` and `)}` : sql``;
}

async function dashProjects(tx: Tx, auth: AuthCtx, f: DashboardFilter): Promise<DashProject[]> {
  const r = await tx.execute<DashProject>(
    sql`select p.id, p.code, p.name, p.type::text as type, p.department,
               p.program_id as "programId", pr.name as "programName", pr.portfolio_id as "portfolioId", pf.name as "portfolioName",
               coalesce(p.manager_person_id, a.product_owner_id) as "managerId",
               (select name from person where id = coalesce(p.manager_person_id, a.product_owner_id)) as "managerName",
               coalesce(h.overall::text, 'n_a') as health, h.declared::text as declared,
               (select s.score::float8 from adherence_score s where s.project_id = p.id order by s.score_date desc limit 1) as adherence,
               p.end_date::text as "endDate", p.budget_total::float8 as budget,
               a.id as "scopeId", a.practices
        from project p
        left join program pr on pr.id = p.program_id
        left join portfolio pf on pf.id = pr.portfolio_id
        left join agile_scope a on a.project_id = p.id and a.wbs_node_id is null and a.archived_at is null
        left join project_health h on h.project_id = p.id
        where p.archived_at is null and p.status = 'active' and ${visibleTo(auth)} ${filters(f)}
        order by p.code`,
  );
  return r.rows;
}

export interface DashboardDto {
  projects: Omit<DashProject, "scopeId" | "practices" | "budget" | "endDate">[];
  schedule: {
    projectId: string; code: string; name: string; type: string;
    basis: "cpm" | "p85" | "open_tasks";
    forecastFinish: string | null; referenceFinish: string | null; deviationDays: number | null;
  }[];
  cost: {
    totals: { bac: number; eac: number | null; eacMin: number | null; eacMax: number | null; projects: number };
    projects: {
      projectId: string; code: string; name: string; type: string; kind: "evm" | "actual";
      bac: number | null; eac: number | null; eacMin: number | null; eacMax: number | null;
      /** Null para quem não vê custo de horas (Scrum e Simples fora do PMO). */
      actualCost: number | null; budget: number | null;
    }[];
  };
  threats: {
    kind: "risk" | "issue"; id: string; projectId: string; projectCode: string; code: string; title: string;
    score: number | null; priority: string | null; ownerName: string | null; dueDate: string | null; overdue: boolean;
  }[];
  capacity: { weeks: string[]; people: { personId: string; name: string; department: string | null; weeks: CapacityCell[] }[] };
  ranking: { managerId: string; managerName: string; projects: number; average: number }[];
}

function mondayOf(iso: string): string {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay() || 7;
  return addDays(iso, -(dow - 1));
}

export function getDashboard(db: Db, auth: AuthCtx, f: DashboardFilter): Promise<DashboardDto> {
  assertCan(auth, "viewDashboard");
  return withTx(db, dbCtx(auth), async (tx) => {
    const today = await orgToday(tx);
    const cal = await loadCalendar(tx);
    const projects = await dashProjects(tx, auth, f);
    const ids = projects.map((p) => p.id);
    const idList = ids.length ? sql`(${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})` : sql`(null::uuid)`;

    // 1 e 2. Quando termina? Quanto vai custar?
    const actual = await tx.execute<{ id: string; ac: number } & Record<string, unknown>>(
      sql`select p.id, (coalesce((select sum(cost) from time_entry t where t.project_id = p.id and t.archived_at is null and t.work_date <= ${today}::date), 0)
                    + coalesce((select sum(amount) from expense e where e.project_id = p.id and e.archived_at is null and e.spent_on <= ${today}::date), 0))::float8 as ac
          from project p where p.id in ${idList}`,
    );
    const acOf = new Map(actual.rows.map((x) => [x.id, x.ac]));
    const openTasks = await tx.execute<{ id: string; finish: string | null } & Record<string, unknown>>(
      sql`select project_id as id, max(planned_finish)::text as finish from task
          where project_id in ${idList} and archived_at is null and status not in ('completed', 'cancelled')
          group by project_id`,
    );
    const openFinish = new Map(openTasks.rows.map((x) => [x.id, x.finish]));
    const showCost = can(auth.role, "viewCosts");

    const schedule: DashboardDto["schedule"] = [];
    const costRows: DashboardDto["cost"]["projects"] = [];
    for (const p of projects) {
      const head = { projectId: p.id, code: p.code, name: p.name, type: p.type };
      let basis: DashboardDto["schedule"][0]["basis"];
      let forecast: string | null = null;
      let reference: string | null = null;
      let cost: DashboardDto["cost"]["projects"][0] = {
        ...head, kind: "actual", bac: null, eac: null, eacMin: null, eacMax: null,
        // Custo de horas só o PMO vê (decisão do Igor, 03/12/2026); o EVM do Tradicional já é exposto pela aba EVM.
        actualCost: showCost ? (acOf.get(p.id) ?? 0) : null, budget: p.budget,
      };
      if (p.type === "traditional" || p.type === "hybrid") {
        basis = "cpm";
        const e = await evmAt(tx, p.id, today, cal);
        if (e) {
          forecast = e.forecastFinish;
          reference = e.baselineFinish;
          const eacs = [e.eacCpi, e.eacAdditive, e.eacComposite].filter((x): x is number => x !== null);
          cost = {
            ...cost, kind: "evm", bac: e.bac, eac: e.eacCpi ?? e.eacAdditive, actualCost: e.ac,
            eacMin: eacs.length ? Math.min(...eacs) : null, eacMax: eacs.length ? Math.max(...eacs) : null,
          };
        }
      } else if (p.type === "scrum") {
        basis = "p85";
        reference = p.endDate;
        if (p.scopeId) {
          const fc = await scopeForecast(tx, p.scopeId, practicesOf(p.practices));
          if (fc.status === "ok" && fc.p85) forecast = fc.p85.finish;
        }
      } else {
        basis = "open_tasks";
        reference = p.endDate;
        forecast = openFinish.get(p.id) ?? null;
      }
      schedule.push({
        ...head, basis, forecastFinish: forecast, referenceFinish: reference,
        deviationDays: forecast && reference ? deviationWorkdays(reference, forecast, cal) : null,
      });
      costRows.push(cost);
    }
    schedule.sort((a, b) => {
      if (a.deviationDays === null || b.deviationDays === null) {
        if (a.deviationDays === b.deviationDays) return a.code.localeCompare(b.code);
        return a.deviationDays === null ? 1 : -1;
      }
      return b.deviationDays - a.deviationDays || a.code.localeCompare(b.code);
    });
    const evm = costRows.filter((c) => c.kind === "evm");
    const sumOrNull = (xs: (number | null)[]) => (xs.length && xs.every((x) => x !== null) ? xs.reduce<number>((s, x) => s + x!, 0) : null);
    const totals = {
      projects: evm.length,
      bac: evm.reduce((s, c) => s + (c.bac ?? 0), 0),
      eac: sumOrNull(evm.map((c) => c.eac)),
      eacMin: sumOrNull(evm.map((c) => c.eacMin)),
      eacMax: sumOrNull(evm.map((c) => c.eacMax)),
    };

    // 3. O que ameaça? Mesmas definições da saúde (fatia 9a).
    const policy = await loadPolicy(tx);
    const threats = await tx.execute<DashboardDto["threats"][0] & Record<string, unknown>>(
      sql`select * from (
            select 'risk' as kind, r.id, r.project_id as "projectId", p.code as "projectCode", r.code, r.title,
                   (r.probability * r.impact)::int as score, null::text as priority,
                   (select name from person where id = r.owner_person_id) as "ownerName",
                   r.due_date::text as "dueDate", coalesce(r.due_date < ${today}::date, false) as overdue
              from risk r join project p on p.id = r.project_id
             where r.project_id in ${idList} and r.archived_at is null
               and r.status in ('identified', 'analyzing', 'planned', 'monitoring')
               and r.probability * r.impact >= ${policy.criticalRiskScore}
            union all
            select 'issue', i.id, i.project_id, p.code, i.code, i.title, null::int, i.priority::text,
                   (select name from person where id = i.owner_person_id),
                   i.due_date::text, coalesce(i.due_date < ${today}::date, false)
              from issue i join project p on p.id = i.project_id
             where i.project_id in ${idList} and i.archived_at is null
               and i.priority = 'critical' and i.status in ('open', 'in_progress')
          ) t order by overdue desc, "dueDate" nulls last, "projectCode", code`,
    );

    // 4. Quem está sobrecarregado? Pessoas alocadas nos projetos do painel, com o total delas.
    const week0 = mondayOf(today);
    const weeks = Array.from({ length: CAPACITY_WEEKS }, (_, i) => addDays(week0, i * 7));
    const horizonEnd = addDays(week0, CAPACITY_WEEKS * 7 - 1);
    const people = await tx.execute<{ id: string; name: string; department: string | null } & Record<string, unknown>>(
      sql`select distinct pe.id, pe.name, pe.department from project_member m join person pe on pe.id = m.person_id
          where m.project_id in ${idList} and m.archived_at is null and m.allocation_pct is not null and pe.archived_at is null
          order by pe.name`,
    );
    const personIds = people.rows.map((x) => x.id);
    const personList = personIds.length ? sql`(${sql.join(personIds.map((id) => sql`${id}::uuid`), sql`, `)})` : sql`(null::uuid)`;
    const allocs = await tx.execute<{ person: string; pct: number; start: string | null; end: string | null } & Record<string, unknown>>(
      sql`select m.person_id as person, m.allocation_pct::float8 as pct, m.start_date::text as start, m.end_date::text as "end"
          from project_member m join project p on p.id = m.project_id
          where m.person_id in ${personList} and m.archived_at is null and m.allocation_pct is not null
            and p.archived_at is null and p.status = 'active'
            and (m.start_date is null or m.start_date <= ${horizonEnd}::date) and (m.end_date is null or m.end_date >= ${week0}::date)`,
    );
    const absences = await tx.execute<{ person: string; start: string; end: string } & Record<string, unknown>>(
      sql`select person_id as person, start_date::text as start, end_date::text as "end" from absence
          where person_id in ${personList} and archived_at is null
            and start_date <= ${horizonEnd}::date and end_date >= ${week0}::date`,
    );
    const capacity = {
      weeks,
      people: people.rows.map((pe) => {
        const al = allocs.rows.filter((x) => x.person === pe.id);
        const ab = absences.rows.filter((x) => x.person === pe.id);
        return { personId: pe.id, name: pe.name, department: pe.department, weeks: weeks.map((w) => capacityWeek(w, al, ab, cal)) };
      }),
    };

    // Ranking de aderência por gerente (§8.4).
    const byManager = new Map<string, { managerId: string; managerName: string; scores: number[] }>();
    for (const p of projects) {
      if (!p.managerId || p.adherence === null) continue;
      const g = byManager.get(p.managerId) ?? { managerId: p.managerId, managerName: p.managerName ?? "", scores: [] };
      g.scores.push(p.adherence);
      byManager.set(p.managerId, g);
    }
    const ranking = [...byManager.values()]
      .map((g) => ({ managerId: g.managerId, managerName: g.managerName, projects: g.scores.length, average: g.scores.reduce((s, x) => s + x, 0) / g.scores.length }))
      .sort((a, b) => b.average - a.average || a.managerName.localeCompare(b.managerName));

    return {
      projects: projects.map(({ scopeId: _s, practices: _p, budget: _b, endDate: _e, ...rest }) => rest),
      schedule,
      cost: { totals, projects: costRows },
      threats: threats.rows,
      capacity,
      ranking,
    };
  });
}
