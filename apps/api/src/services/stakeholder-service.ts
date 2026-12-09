// Partes interessadas (§7.1): pessoa cadastrada ou externa, interesse,
// influência e estratégia de engajamento. A pessoa interna é sempre do cadastro
// (como no RACI, FER-06); a externa é um nome. Nunca as duas, nunca nenhuma.
// Mesmos papéis dos registros de governança (decisão do Igor, 08/12/2026).
import { sql } from "drizzle-orm";
import type { StakeholderInput, StakeholderUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { governanceEditor, governanceReadable } from "./governance-service.js";

export interface StakeholderDto {
  id: string;
  personId: string | null;
  personName: string | null;
  externalName: string | null;
  organization: string | null;
  interest: number;
  influence: number;
  engagementStrategy: string | null;
}

async function selectStakeholders(tx: Tx, projectId: string, id?: string): Promise<StakeholderDto[]> {
  const r = await tx.execute<StakeholderDto & Record<string, unknown>>(
    sql`select s.id, s.person_id as "personId", pe.name as "personName", s.external_name as "externalName",
          s.organization, s.interest, s.influence, s.engagement_strategy as "engagementStrategy"
        from stakeholder s left join person pe on pe.id = s.person_id
        where s.project_id = ${projectId} and s.archived_at is null ${id ? sql`and s.id = ${id}` : sql``}
        order by s.influence desc, s.interest desc, coalesce(pe.name, s.external_name)`,
  );
  return r.rows;
}

/** Pessoa do cadastro ou nome externo: exatamente um dos dois. */
async function assertWho(tx: Tx, personId: string | null, externalName: string | null) {
  const hasPerson = !!personId;
  const hasExternal = !!externalName?.trim();
  if (hasPerson === hasExternal) {
    throw new RuleError(422, "FER-06", "A parte interessada é uma pessoa cadastrada ou um nome externo, nunca os dois.", [
      hasPerson ? "Só a pessoa cadastrada ou só o nome externo" : "Pessoa cadastrada ou nome externo",
    ]);
  }
  if (personId) {
    const r = await tx.execute(sql`select 1 from person where id = ${personId} and archived_at is null`);
    if (!r.rows.length) throw new RuleError(422, "FER-06", "Pessoa não cadastrada.", ["Pessoa cadastrada em Pessoas"]);
  }
}

export function listStakeholders(db: Db, auth: AuthCtx, projectId: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceReadable(tx, auth, projectId);
    return selectStakeholders(tx, projectId);
  });
}

export function createStakeholder(db: Db, auth: AuthCtx, projectId: string, input: StakeholderInput) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "partes interessadas");
    const externalName = input.externalName?.trim() || null;
    await assertWho(tx, input.personId ?? null, externalName);
    const r = await tx.execute<{ id: string } & Record<string, unknown>>(
      sql`insert into stakeholder (project_id, person_id, external_name, organization, interest, influence, engagement_strategy)
          values (${projectId}, ${input.personId ?? null}, ${externalName}, ${input.organization ?? null},
                  ${input.interest}, ${input.influence}, ${input.engagementStrategy ?? null})
          returning id`,
    );
    return (await selectStakeholders(tx, projectId, r.rows[0]!.id))[0]!;
  });
}

async function stakeholderOf(tx: Tx, projectId: string, id: string) {
  await tx.execute(sql`select 1 from stakeholder where id = ${id} for update`);
  const cur = (await selectStakeholders(tx, projectId, id))[0];
  if (!cur) throw notFound("Parte interessada");
  return cur;
}

export function updateStakeholder(db: Db, auth: AuthCtx, projectId: string, id: string, input: StakeholderUpdate) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "partes interessadas");
    const cur = await stakeholderOf(tx, projectId, id);
    const personId = input.personId !== undefined ? input.personId ?? null : cur.personId;
    const externalName = input.externalName !== undefined ? input.externalName?.trim() || null : cur.externalName;
    await assertWho(tx, personId, externalName);
    const set = [
      sql`person_id = ${personId}`,
      sql`external_name = ${externalName}`,
      ...([
        ["organization", "organization"], ["interest", "interest"], ["influence", "influence"],
        ["engagementStrategy", "engagement_strategy"],
      ] as [keyof StakeholderUpdate, string][])
        .filter(([k]) => input[k] !== undefined)
        .map(([k, c]) => sql`${sql.identifier(c)} = ${input[k] ?? null}`),
    ];
    await tx.execute(sql`update stakeholder set ${sql.join(set, sql`, `)} where id = ${id}`);
    return (await selectStakeholders(tx, projectId, id))[0]!;
  });
}

/** Exclusão lógica (NUC-08). */
export function archiveStakeholder(db: Db, auth: AuthCtx, projectId: string, id: string) {
  return withTx(db, dbCtx(auth), async (tx) => {
    await governanceEditor(tx, auth, projectId, "partes interessadas");
    await stakeholderOf(tx, projectId, id);
    await tx.execute(sql`update stakeholder set archived_at = now() where id = ${id}`);
    return { id, archived: true };
  });
}
