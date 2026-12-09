// SIM-05: promoção do projeto Simples para Tradicional (§6.1), preservando
// histórico e auditoria. O caminho inverso não existe.
//
// Decisão do Igor (04/12/2026): cada grupo vira Fase + Entrega + Pacote de
// mesmo nome (sem grupo → "Geral"); mesmos ids de projeto e tarefa;
// dependências mantidas; o projeto entra na Iniciação com o TAP pré-preenchido.
//
// Escolhas de implementação (para revisão, docs/progresso.md):
//   - Quem promove: PMO e Responsável do projeto (os que "editam tudo" no Simples).
//   - Duração da tarefa = dias úteis entre início e término do Simples; sem as
//     duas datas, 1 dia. As datas das abertas passam a vir do CPM a partir do
//     início do projeto. Decisão do Igor (04/12/2026): concluídas e canceladas
//     ficam fora do CPM e guardam as datas do Simples.
//   - Papéis: Responsável e Membro do Simples viram Membro da equipe; patrocinador
//     e gerente informados na promoção entram com os papéis do Tradicional.
//   - TAP: objetivo ← objetivos (ou descrição) do projeto; escopo macro ← lista
//     dos grupos; orçamento estimado ← orçamento do projeto.
//   - Alertas SIM-03 abertos são resolvidos (a regra é do Simples) e a saúde
//     por prazo simples volta a "não se aplica" até o cálculo do Tradicional.
import { sql } from "drizzle-orm";
import type { PromoteInput } from "@sprezza/shared";
import { setAuditTag, withTx, type Db } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import { rankAfter } from "../lib/rank.js";
import { countWorkdays } from "../lib/workdays.js";
import { evaluateOverload } from "./allocation-service.js";
import { fillCharterFromCanvas } from "./canvas-service.js";
import { ensureGates } from "./gate-service.js";
import {
  addRequiredRoles,
  assertActivePerson,
  assertDistinctRoles,
  assertVisible,
  getProject,
  projectAccess,
} from "./project-service.js";
import { recomputeCpm, renumber } from "./schedule-service.js";
import { loadCalendar } from "./simple-rules-service.js";

export const GENERAL_GROUP = "Geral";

export async function promoteToTraditional(db: Db, auth: AuthCtx, projectId: string, input: PromoteInput) {
  await withTx(db, dbCtx(auth), async (tx) => {
    const a = await projectAccess(tx, auth, projectId);
    assertVisible(a);
    if (!(auth.role === "pmo" || (auth.role !== "viewer" && a.manages))) {
      throw new RuleError(403, "NUC-01", "Só o PMO ou o Responsável do projeto promove para Tradicional.", [
        "Ser Responsável do projeto",
      ]);
    }
    const p = await tx.execute<{
      type: string; start: string | null; objectives: string | null; description: string | null; budget: string | null;
    } & Record<string, unknown>>(
      sql`select type::text as type, start_date::text as start, objectives, description, budget_total::text as budget
          from project where id = ${projectId} for update`,
    );
    const proj = p.rows[0]!;
    if (proj.type !== "simple") {
      throw new RuleError(422, "SIM-05", "Só um projeto Simples é promovido; o caminho inverso não existe.", [
        "Projeto do tipo Simples",
      ]);
    }
    const start = input.startDate ?? proj.start;
    if (!start) throw new RuleError(422, "VALIDATION", "Informe a data de início do projeto.", ["Data de início do projeto"]);
    assertDistinctRoles(input.sponsorPersonId, input.managerPersonId);
    await assertActivePerson(tx, input.sponsorPersonId, "Patrocinador");
    await assertActivePerson(tx, input.managerPersonId, "Gerente do projeto");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`task:${projectId}`}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`schedule:${projectId}`}))`);

    // 1. O projeto muda de tipo: ação do método, auditada com antes e depois.
    await setAuditTag(tx, "method_action", null);
    await tx.execute(
      sql`update project set type = 'traditional', phase = 'initiation', sponsor_person_id = ${input.sponsorPersonId},
            manager_person_id = ${input.managerPersonId}, start_date = ${start}, promoted_from_simple_at = now()
          where id = ${projectId}`,
    );
    await setAuditTag(tx, null, null);

    // 2. Papéis do Tradicional.
    await tx.execute(
      sql`insert into project_member (project_id, person_id, role, allocation_pct, start_date, end_date)
          select project_id, person_id, 'team_member', max(allocation_pct),
                 case when bool_or(start_date is null) then null else min(start_date) end,
                 case when bool_or(end_date is null) then null else max(end_date) end
          from project_member where project_id = ${projectId} and role in ('responsible', 'member') and archived_at is null
          group by project_id, person_id
          on conflict on constraint project_member_uq do update set archived_at = null`,
    );
    await tx.execute(
      sql`update project_member set archived_at = now()
          where project_id = ${projectId} and role in ('responsible', 'member') and archived_at is null`,
    );
    await addRequiredRoles(tx, projectId, input.sponsorPersonId, input.managerPersonId);
    // Os papéis juntados mudam a soma de alocação: NUC-06 reavaliada.
    const people = await tx.execute<{ person_id: string } & Record<string, unknown>>(
      sql`select distinct person_id from project_member where project_id = ${projectId}`,
    );
    for (const pp of people.rows) await evaluateOverload(tx, pp.person_id);

    // 3. EAP: um ramo Fase → Entrega → Pacote por grupo, na ordem da grade.
    const tasks = await tx.execute<{ id: string; group: string | null; start: string | null; finish: string | null } & Record<string, unknown>>(
      sql`select id, nullif(btrim(group_name), '') as "group", planned_start::text as start, planned_finish::text as finish
          from task where project_id = ${projectId} and archived_at is null order by rank`,
    );
    const groups: string[] = [];
    for (const t of tasks.rows) {
      const g = t.group ?? GENERAL_GROUP;
      if (!groups.includes(g)) groups.push(g);
    }
    const pkgOf = new Map<string, string>();
    let rank: string | null = null;
    for (const g of groups) {
      rank = rankAfter(rank);
      const phase = await tx.execute<{ id: string } & Record<string, unknown>>(
        sql`insert into wbs_node (project_id, kind, code, name, rank) values (${projectId}, 'phase', '?', ${g}, ${rank}) returning id`,
      );
      const del = await tx.execute<{ id: string } & Record<string, unknown>>(
        sql`insert into wbs_node (project_id, parent_id, kind, code, name, rank)
            values (${projectId}, ${phase.rows[0]!.id}, 'deliverable', '?', ${g}, ${rankAfter(null)}) returning id`,
      );
      const pkg = await tx.execute<{ id: string } & Record<string, unknown>>(
        sql`insert into wbs_node (project_id, parent_id, kind, code, name, rank)
            values (${projectId}, ${del.rows[0]!.id}, 'work_package', '?', ${g}, ${rankAfter(null)}) returning id`,
      );
      pkgOf.set(g, pkg.rows[0]!.id);
    }
    await renumber(tx, projectId);

    // 4. Tarefas: mesmos ids, agora no pacote do seu grupo, com duração em dias úteis.
    const cal = await loadCalendar(tx);
    for (const t of tasks.rows) {
      const duration = t.start && t.finish ? Math.max(countWorkdays(t.start, t.finish, cal), 1) : 1;
      await tx.execute(
        sql`update task set wbs_node_id = ${pkgOf.get(t.group ?? GENERAL_GROUP)!}, simple_status_id = null,
              duration_days = ${duration}
            where id = ${t.id}`,
      );
    }

    // 5. TAP pré-preenchido, em rascunho: primeiro o Canvas do Simples (fatia 8b, só
    //    campos vazios), depois o que o Simples já tinha; e os quatro gates pendentes.
    await fillCharterFromCanvas(tx, projectId);
    await ensureGates(tx, projectId);
    await tx.execute(
      sql`insert into charter (project_id, objective, macro_scope, estimated_budget)
          values (${projectId}, ${proj.objectives ?? proj.description ?? null},
                  ${groups.length ? `Entregas: ${groups.join("; ")}` : null}, ${proj.budget ?? null})
          on conflict (project_id) do update set
            objective = coalesce(charter.objective, excluded.objective),
            macro_scope = coalesce(charter.macro_scope, excluded.macro_scope),
            estimated_budget = coalesce(charter.estimated_budget, excluded.estimated_budget)`,
    );

    // 6. Regras do Simples deixam de valer.
    await tx.execute(
      sql`update alert set resolved_at = now()
          where project_id = ${projectId} and rule_code = 'SIM-03' and resolved_at is null`,
    );
    await tx.execute(
      sql`update project_health set overall = 'n_a', schedule = 'n_a', computed_at = now() where project_id = ${projectId}`,
    );

    // 7. Datas pelo CPM (o Simples não aceita ciclo, então não há TRD-08 aqui).
    await recomputeCpm(tx, projectId);
  });
  return getProject(db, auth, projectId);
}
