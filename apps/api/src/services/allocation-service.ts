// Membros do projeto e alocação (§2.1) + NUC-06: alocação somada acima de 100%
// no mesmo período gera alerta de sobrecarga. É alerta, não bloqueio.
//
// Decisões do Igor (03/12/2026): o alerta é persistido em `alert`, um aberto
// por pessoa, e se resolve quando a soma volta a ≤ 100%; ausência fica fora
// da NUC-06 (mapa de capacidade, fatia 9); aloca o PMO ou o Gestor que é
// Gerente/Responsável do projeto.
//
// Escolhas de implementação (registradas em docs/progresso.md): membro sem %
// não conta; data nula = período aberto daquele lado; contam só membros não
// arquivados de projetos ativos.
import { and, eq, isNull, sql } from "drizzle-orm";
import type { MemberInput, MemberUpdate, RuleWarning } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { person, projectMember } from "../db/schema.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { brDate } from "../lib/format.js";
import { raiseAlert, resolveAlert } from "./alert-service.js";
import { assertManagesProject, getProject } from "./project-service.js";
import { assertScrumMember, evaluateTeamSize } from "./scrum-service.js";
import { assertNotInPackageTeam } from "./hybrid-service.js";
import { evaluateOverdue, orgToday } from "./simple-rules-service.js";

/**
 * SIM-03: o dono do alerta de tarefa sem responsável é o Responsável do
 * projeto. Mudar os membros reavalia os alertas abertos do projeto.
 */
async function refreshOverdueOwners(tx: Tx, projectId: string) {
  const r = await tx.execute<{ id: string } & Record<string, unknown>>(
    sql`select entity_id as id from alert
        where rule_code = 'SIM-03' and project_id = ${projectId} and resolved_at is null and archived_at is null`,
  );
  if (r.rows.length) await evaluateOverdue(tx, r.rows.map((x) => x.id), await orgToday(tx));
}

const columns = {
  id: projectMember.id,
  projectId: projectMember.projectId,
  personId: projectMember.personId,
  personName: person.name,
  role: projectMember.role,
  allocationPct: projectMember.allocationPct,
  startDate: projectMember.startDate,
  endDate: projectMember.endDate,
};

async function getOne(tx: Tx, projectId: string, id: string) {
  const [m] = await tx
    .select(columns)
    .from(projectMember)
    .innerJoin(person, eq(person.id, projectMember.personId))
    .where(and(eq(projectMember.id, id), eq(projectMember.projectId, projectId), isNull(projectMember.archivedAt)));
  if (!m) throw notFound("Membro");
  return m;
}

/** Quem vê o projeto (USR-05) vê os membros e as alocações. */
export async function listMembers(db: Db, auth: AuthCtx, projectId: string) {
  await getProject(db, auth, projectId);
  return withTx(db, dbCtx(auth), (tx) =>
    tx
      .select(columns)
      .from(projectMember)
      .innerJoin(person, eq(person.id, projectMember.personId))
      .where(and(eq(projectMember.projectId, projectId), isNull(projectMember.archivedAt)))
      .orderBy(person.name),
  );
}

function assertPeriod(start: string | null | undefined, end: string | null | undefined) {
  if (start && end && end < start) {
    throw new RuleError(422, "VALIDATION", "Período inválido.", ["Fim da alocação igual ou posterior ao início"]);
  }
}

const OVERLOAD = "NUC-06";

/**
 * Reavalia a sobrecarga da pessoa: o primeiro dia em que a soma das alocações
 * passa de 100%. A soma só muda no início de um intervalo, então basta testar
 * esses pontos.
 */
export async function evaluateOverload(tx: Tx, personId: string): Promise<RuleWarning[]> {
  // Serializa por pessoa: duas alocações simultâneas não abrem dois alertas.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${OVERLOAD}:${personId}`}))`);
  const r = await tx.execute<{ from_date: string; total: string; name: string } & Record<string, unknown>>(
    sql`with m as (
          select coalesce(m.start_date, '-infinity'::date) as s,
                 coalesce(m.end_date, 'infinity'::date) as e,
                 m.allocation_pct as pct
          from project_member m
          join project p on p.id = m.project_id
          where m.person_id = ${personId} and m.archived_at is null
            and p.archived_at is null and p.status = 'active'
            and coalesce(m.allocation_pct, 0) > 0
        )
        select a.s::text as from_date, sum(b.pct)::text as total, (select name from person where id = ${personId}) as name
        from (select distinct s from m) a
        join m b on b.s <= a.s and b.e >= a.s
        group by a.s
        having sum(b.pct) > 100
        order by a.s
        limit 1`,
  );
  const peak = r.rows[0];
  if (!peak) {
    await resolveAlert(tx, OVERLOAD, personId);
    return [];
  }
  const pct = Number(peak.total).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const since = peak.from_date === "-infinity" ? "" : ` a partir de ${brDate(peak.from_date)}`;
  const message = `Sobrecarga de ${peak.name}: ${pct}% de alocação somada${since}.`;
  await raiseAlert(tx, { ruleCode: OVERLOAD, severity: "warning", title: message, entityType: "person", entityId: personId });
  return [{ code: OVERLOAD, message }];
}

/**
 * Decisão do Igor (04/12/2026): no Tradicional, patrocinador e gerente só mudam
 * pela ação própria do PMO; a tela de Membros não inclui nem arquiva esses papéis.
 */
async function assertNotRequiredRole(tx: Tx, projectId: string, role: string): Promise<void> {
  if (role !== "sponsor" && role !== "project_manager") return;
  const r = await tx.execute<{ type: string } & Record<string, unknown>>(
    sql`select type::text as type from project where id = ${projectId}`,
  );
  const type = r.rows[0]?.type;
  if (type === "traditional" || type === "hybrid") {
    throw new RuleError(422, "VALIDATION", "Patrocinador e gerente mudam só pela ação própria do PMO.", [
      "Usar \"Trocar patrocinador ou gerente\" (PMO)",
    ]);
  }
}

/**
 * Fatia 9b (revisão): projeto encerrado ou cancelado é somente leitura, inclusive
 * a equipe (a sobrecarga do projeto já saiu da NUC-06 no encerramento).
 */
async function assertProjectOpen(tx: Tx, projectId: string): Promise<void> {
  const r = await tx.execute<{ status: string } & Record<string, unknown>>(
    sql`select status::text as status from project where id = ${projectId}`,
  );
  const st = r.rows[0]?.status;
  if (st && st !== "active") {
    const label = st === "cancelled" ? "Cancelado" : "Encerrado";
    throw new RuleError(422, "VALIDATION", `Projeto ${label.toLowerCase()} é somente leitura.`, [
      `Projeto ativo (situação atual: ${label})`,
    ]);
  }
}

export function addMember(db: Db, auth: AuthCtx, projectId: string, input: MemberInput) {
  assertCan(auth, "manageAllocations");
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertManagesProject(tx, auth, projectId, "aloca pessoas");
    await assertProjectOpen(tx, projectId);
    await assertNotRequiredRole(tx, projectId, input.role);
    await assertScrumMember(tx, projectId, input.personId, input.role, true);
    const [p] = await tx.select({ id: person.id }).from(person).where(and(eq(person.id, input.personId), isNull(person.archivedAt)));
    if (!p) throw notFound("Pessoa");
    assertPeriod(input.startDate, input.endDate);
    const values = {
      allocationPct: input.allocationPct == null ? null : String(input.allocationPct),
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
    };
    // O mesmo papel arquivado antes volta a valer (único por projeto, pessoa e papel).
    const [prev] = await tx
      .select({ id: projectMember.id, archivedAt: projectMember.archivedAt })
      .from(projectMember)
      .where(
        and(
          eq(projectMember.projectId, projectId),
          eq(projectMember.personId, input.personId),
          eq(projectMember.role, input.role),
        ),
      );
    let id: string;
    if (prev?.archivedAt) {
      await tx.update(projectMember).set({ ...values, archivedAt: null }).where(eq(projectMember.id, prev.id));
      id = prev.id;
    } else {
      const [r] = await tx
        .insert(projectMember)
        .values({ projectId, personId: input.personId, role: input.role, ...values })
        .returning({ id: projectMember.id });
      id = r!.id;
    }
    const warnings = [...(await evaluateOverload(tx, input.personId)), ...(await evaluateTeamSize(tx, projectId))];
    await refreshOverdueOwners(tx, projectId);
    return { member: await getOne(tx, projectId, id), warnings };
  });
}

export function updateMember(db: Db, auth: AuthCtx, projectId: string, id: string, input: MemberUpdate) {
  assertCan(auth, "manageAllocations");
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertManagesProject(tx, auth, projectId, "aloca pessoas");
    await assertProjectOpen(tx, projectId);
    const cur = await getOne(tx, projectId, id);
    const row: Partial<typeof projectMember.$inferInsert> = {};
    if (input.allocationPct !== undefined) row.allocationPct = input.allocationPct == null ? null : String(input.allocationPct);
    if (input.startDate !== undefined) row.startDate = input.startDate ?? null;
    if (input.endDate !== undefined) row.endDate = input.endDate ?? null;
    assertPeriod(row.startDate !== undefined ? row.startDate : cur.startDate, row.endDate !== undefined ? row.endDate : cur.endDate);
    if (Object.keys(row).length) await tx.update(projectMember).set(row).where(eq(projectMember.id, id));
    const warnings = await evaluateOverload(tx, cur.personId);
    await refreshOverdueOwners(tx, projectId);
    return { member: await getOne(tx, projectId, id), warnings };
  });
}

/** NUC-08: exclusão lógica; a sobrecarga é reavaliada. */
export function archiveMember(db: Db, auth: AuthCtx, projectId: string, id: string) {
  assertCan(auth, "manageAllocations");
  return withTx(db, dbCtx(auth), async (tx) => {
    await assertManagesProject(tx, auth, projectId, "aloca pessoas");
    await assertProjectOpen(tx, projectId);
    const cur = await getOne(tx, projectId, id);
    await assertNotRequiredRole(tx, projectId, cur.role);
    await assertScrumMember(tx, projectId, cur.personId, cur.role, false);
    await assertNotInPackageTeam(tx, projectId, cur.personId, id);
    await tx.update(projectMember).set({ archivedAt: sql`now()` }).where(eq(projectMember.id, id));
    await evaluateTeamSize(tx, projectId);
    const warnings = await evaluateOverload(tx, cur.personId);
    await refreshOverdueOwners(tx, projectId);
    return { id, archived: true, warnings };
  });
}
