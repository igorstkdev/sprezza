// Fatia 9b — previsão de entrega do Product Goal por velocity (§3.6, §8.5).
// Decisões do Igor (09/12/2026): só com a prática de estimativa ligada; últimas
// até 6 sprints encerradas (mínimo 3); restante = estimativas dos itens do
// Product Backlog fora de Feito e Descartado; itens sem estimativa como aviso.
import { sql } from "drizzle-orm";
import { VELOCITY_WINDOW } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { velocityForecast, type VelocityForecast } from "../lib/portfolio.js";
import { scrumAccess, type ScopeRef, type ScrumPractices } from "./scrum-service.js";

export type ScrumForecastDto =
  | { status: "estimation_off" }
  | (VelocityForecast & {
      unit: "points" | "hours";
      remaining: number;
      /** Itens restantes sem estimativa (não entram na conta). */
      unestimated: number;
      /** Da sprint encerrada mais recente para a mais antiga. */
      velocities: { sprintId: string; number: number; value: number }[];
    });

/** Previsão de um escopo ágil (projeto Scrum ou pacote ágil do Híbrido). */
export async function scopeForecast(tx: Tx, scopeId: string, practices: ScrumPractices): Promise<ScrumForecastDto> {
  if (practices.estimation === "none") return { status: "estimation_off" };
  const sprints = await tx.execute<
    { id: string; number: number; start: string; end: string; value: number } & Record<string, unknown>
  >(
    sql`select s.id, s.number, s.start_date::text as start, s.end_date::text as "end",
               coalesce((select sum(b.estimate) from sprint_item si join backlog_item b on b.id = si.backlog_item_id
                          where si.sprint_id = s.id and si.archived_at is null and si.outcome = 'done'), 0)::float8 as value
        from sprint s
        where s.agile_scope_id = ${scopeId} and s.state = 'closed' and s.archived_at is null
        order by s.number desc limit ${VELOCITY_WINDOW}`,
  );
  const rest = await tx.execute<{ remaining: number; unestimated: number } & Record<string, unknown>>(
    sql`select coalesce(sum(estimate), 0)::float8 as remaining, count(*) filter (where estimate is null)::int as unestimated
        from backlog_item
        where agile_scope_id = ${scopeId} and archived_at is null and status not in ('done', 'discarded')`,
  );
  const last = sprints.rows[0];
  const f = velocityForecast({
    velocities: sprints.rows.map((x) => x.value),
    remaining: rest.rows[0]!.remaining,
    lastSprint: last ? { startDate: last.start, endDate: last.end } : null,
  });
  return {
    ...f,
    unit: practices.estimation,
    remaining: rest.rows[0]!.remaining,
    unestimated: rest.rows[0]!.unestimated,
    velocities: sprints.rows.map((x) => ({ sprintId: x.id, number: x.number, value: x.value })),
  };
}

export function getScrumForecast(db: Db, auth: AuthCtx, ref: ScopeRef): Promise<ScrumForecastDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const a = await scrumAccess(tx, auth, ref);
    return scopeForecast(tx, a.scopeId, a.practices);
  });
}
