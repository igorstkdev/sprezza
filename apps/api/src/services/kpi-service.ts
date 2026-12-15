// Painel de KPIs (pedido do Igor, 15/12/2026): o antigo Painel do PMO (§8.3) virou o
// Relatório; o Painel mostra indicadores em gráficos, em quatro grupos escolhidos pelo Igor:
// saúde e prazo, custo (EVM), entrega ágil e operação/equipe. Tudo é calculado aqui, a partir
// dos mesmos cálculos do Relatório, do EVM, da previsão por velocity e das métricas dos quadros;
// nenhum número é digitado. Respeita a visibilidade (USR-05, GRP-01) e os filtros do Relatório.
import { sql } from "drizzle-orm";
import type { DashboardFilter } from "@sprezza/shared";
import { withTx, type Db } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { evmAt } from "./evm-service.js";
import { scopeForecast } from "./forecast-service.js";
import { getDashboard } from "./portfolio-service.js";
import { practicesOf } from "./scrum-service.js";
import { loadCalendar, orgToday } from "./simple-rules-service.js";
import { listBoards } from "./ops-board-service.js";
import { getMetrics } from "./ops-card-service.js";

type Row = Record<string, unknown>;
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export interface KpiDto {
  health: { green: number; amber: number; red: number; n_a: number; total: number };
  schedule: {
    withForecast: number;
    onTime: number;
    onTimeRate: number | null;
    /** Média de dias de atraso entre os atrasados. */
    averageDelay: number | null;
    worst: { projectId: string; code: string; name: string; type: string; days: number }[];
  };
  cost: {
    projects: number;
    cpi: number | null;
    spi: number | null;
    bac: number;
    eac: number | null;
    ac: number;
    ev: number;
    /** CPI e SPI do conjunto por semana (fotos semanais do EVM). */
    trend: { weekStart: string; cpi: number | null; spi: number | null }[];
  };
  agile: {
    projects: {
      projectId: string;
      code: string;
      name: string;
      unit: "points" | "hours" | "items";
      sprints: { number: number; velocity: number; commitmentRate: number | null }[];
      averageCommitment: number | null;
      forecast: { p50: string | null; p85: string | null } | null;
    }[];
  };
  operations: {
    boards: { boardId: string; name: string; leadAverage: number | null; leadP85: number | null; wip: number; throughput: { weekStart: string; count: number }[] }[];
    capacity: { people: number; overloaded: number; averageLoad: number | null };
    adherence: number | null;
  };
}

export async function getKpis(db: Db, auth: AuthCtx, f: DashboardFilter): Promise<KpiDto> {
  // Mesmo recorte do Relatório (assertCan viewDashboard, visibilidade e filtros).
  const dash = await getDashboard(db, auth, f);
  const projects = dash.projects as unknown as { id: string; code: string; name: string; type: string; health: string; adherence: number | null }[];
  const health = { green: 0, amber: 0, red: 0, n_a: 0, total: projects.length };
  for (const p of projects) health[(p.health in health ? p.health : "n_a") as "green" | "amber" | "red" | "n_a"]++;

  const forecasted = dash.schedule.filter((r) => r.deviationDays !== null);
  const late = forecasted.filter((r) => r.deviationDays! > 0);
  const schedule: KpiDto["schedule"] = {
    withForecast: forecasted.length,
    onTime: forecasted.length - late.length,
    onTimeRate: ratio(forecasted.length - late.length, forecasted.length),
    averageDelay: late.length ? late.reduce((s, r) => s + r.deviationDays!, 0) / late.length : null,
    worst: late.slice(0, 5).map((r) => ({ projectId: r.projectId, code: r.code, name: r.name, type: r.type, days: r.deviationDays! })),
  };

  const evmIds = projects.filter((p) => p.type === "traditional" || p.type === "hybrid").map((p) => p.id);
  const scrum = projects.filter((p) => p.type === "scrum");

  const inner = await withTx(db, dbCtx(auth), async (tx) => {
    const today = await orgToday(tx);
    const cal = await loadCalendar(tx);
    // Custo: soma de EV, AC e PV dos projetos com baseline (CPI = ΣEV/ΣAC, SPI = ΣEV/ΣPV).
    let ev = 0;
    let ac = 0;
    let pv = 0;
    let n = 0;
    for (const id of evmIds) {
      const e = await evmAt(tx, id, today, cal);
      if (!e) continue;
      n++;
      ev += e.ev;
      ac += e.ac;
      pv += e.pv;
    }
    const list = evmIds.length ? sql`(${sql.join(evmIds.map((id) => sql`${id}::uuid`), sql`, `)})` : sql`(null::uuid)`;
    const trend = await tx.execute<{ week: string; ev: number; ac: number; pv: number } & Row>(
      sql`select week_start::text as week, sum(ev)::float8 as ev, sum(ac)::float8 as ac, sum(pv)::float8 as pv
          from evm_snapshot where project_id in ${list}
          group by week_start order by week_start desc limit 12`,
    );

    // Entrega ágil: velocity e compromisso cumprido até o término das últimas 6 sprints encerradas.
    const agile: KpiDto["agile"]["projects"] = [];
    for (const p of scrum) {
      const sc = await tx.execute<{ id: string; practices: unknown } & Row>(
        sql`select id, practices from agile_scope where project_id = ${p.id} and wbs_node_id is null and archived_at is null`,
      );
      const scope = sc.rows[0];
      if (!scope) continue;
      const practices = practicesOf(scope.practices);
      const unit = practices.estimation === "none" ? "items" : practices.estimation;
      const rows = await tx.execute<{ number: number; velocity: number; committed: number; kept: number } & Row>(
        sql`select s.number,
              coalesce(sum(case when si.outcome = 'done' then ${unit === "items" ? sql`1` : sql`b.estimate`} end), 0)::float8 as velocity,
              coalesce(sum(case when not si.added_mid_sprint then ${unit === "items" ? sql`1` : sql`b.estimate`} end), 0)::float8 as committed,
              coalesce(sum(case when not si.added_mid_sprint and si.outcome = 'done'
                                 and (b.done_at at time zone o.timezone)::date <= s.end_date
                                then ${unit === "items" ? sql`1` : sql`b.estimate`} end), 0)::float8 as kept
            from sprint s
            join organization o on o.id = app_org_id()
            left join sprint_item si on si.sprint_id = s.id and si.archived_at is null
            left join backlog_item b on b.id = si.backlog_item_id
            where s.agile_scope_id = ${scope.id} and s.state = 'closed' and s.archived_at is null
            group by s.number order by s.number desc limit 6`,
      );
      const sprints = rows.rows.reverse().map((r) => ({ number: r.number, velocity: r.velocity, commitmentRate: ratio(r.kept, r.committed) }));
      const rates = sprints.map((s) => s.commitmentRate).filter((x): x is number => x !== null);
      const fc = await scopeForecast(tx, scope.id, practices);
      agile.push({
        projectId: p.id, code: p.code, name: p.name, unit, sprints,
        averageCommitment: rates.length ? rates.reduce((s, x) => s + x, 0) / rates.length : null,
        forecast: fc.status === "ok" ? { p50: fc.p50.finish, p85: fc.p85?.finish ?? null } : null,
      });
    }
    return {
      cost: {
        projects: n, cpi: ratio(ev, ac), spi: ratio(ev, pv), ev, ac,
        trend: trend.rows.reverse().map((t) => ({ weekStart: t.week, cpi: ratio(t.ev, t.ac), spi: ratio(t.ev, t.pv) })),
      },
      agile,
    };
  });

  // Quadros que a pessoa vê; com filtro de empresa ou de projeto, só os ligados a eles.
  const boards = await listBoards(db, auth, f.projectId ? { projectId: f.projectId } : {});
  const companyOf = f.companyId
    ? await withTx(db, dbCtx(auth), async (tx) =>
        new Set(
          (await tx.execute<{ id: string } & Row>(sql`select id from ops_board where company_id = ${f.companyId!}`)).rows.map((r) => r.id),
        ),
      )
    : null;
  const opsBoards: KpiDto["operations"]["boards"] = [];
  for (const b of boards.filter((x) => !companyOf || companyOf.has(x.id))) {
    const m = await getMetrics(db, auth, b.id);
    const wip = await withTx(db, dbCtx(auth), async (tx) =>
      (await tx.execute<{ n: number } & Row>(
        sql`select count(*)::int as n from ops_card c join ops_column col on col.id = c.column_id
            where c.board_id = ${b.id} and c.archived_at is null and c.converted_project_id is null and not col.is_done`,
      )).rows[0]!.n,
    );
    opsBoards.push({ boardId: b.id, name: b.name, leadAverage: m.lead.average, leadP85: m.lead.p85, wip, throughput: m.throughput });
  }

  const people = dash.capacity.people;
  const firstWeek = people.map((p) => p.weeks[0]?.pct).filter((x): x is number => typeof x === "number");
  const adherence = projects.map((p) => p.adherence).filter((x): x is number => x !== null);
  return {
    health,
    schedule,
    cost: { ...inner.cost, bac: dash.cost.totals.bac, eac: dash.cost.totals.eac },
    agile: { projects: inner.agile },
    operations: {
      boards: opsBoards,
      capacity: {
        people: people.length,
        overloaded: people.filter((p) => p.weeks.some((w) => w.overloaded)).length,
        averageLoad: firstWeek.length ? firstWeek.reduce((s, x) => s + x, 0) / firstWeek.length : null,
      },
      adherence: adherence.length ? adherence.reduce((s, x) => s + x, 0) / adherence.length : null,
    },
  };
}
