// Rate card (§2.1): valor/hora por pessoa ou cargo, com vigência sem
// sobreposição (exclusion constraint rate_card_no_overlap). Só o PMO cadastra
// e consulta (matriz §2.6; decisão do Igor, 03/12/2026: valores só o PMO vê).
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { RateCardInput, RateCardUpdate } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { person, rateCard } from "../db/schema.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { brDate } from "../lib/format.js";

const columns = {
  id: rateCard.id,
  personId: rateCard.personId,
  personName: person.name,
  jobTitle: rateCard.jobTitle,
  hourlyRate: rateCard.hourlyRate,
  validFrom: rateCard.validFrom,
  validTo: rateCard.validTo,
};

async function getOne(tx: Tx, id: string) {
  const [r] = await tx
    .select(columns)
    .from(rateCard)
    .leftJoin(person, eq(person.id, rateCard.personId))
    .where(and(eq(rateCard.id, id), isNull(rateCard.archivedAt)));
  if (!r) throw notFound("Valor/hora");
  return r;
}

export function listRateCards(db: Db, auth: AuthCtx, f: { personId?: string | undefined } = {}) {
  assertCan(auth, "viewCosts");
  return withTx(db, dbCtx(auth), (tx) =>
    tx
      .select(columns)
      .from(rateCard)
      .leftJoin(person, eq(person.id, rateCard.personId))
      .where(and(isNull(rateCard.archivedAt), f.personId ? eq(rateCard.personId, f.personId) : undefined))
      .orderBy(asc(person.name), asc(rateCard.jobTitle), asc(rateCard.validFrom)),
  );
}

export function createRateCard(db: Db, auth: AuthCtx, input: RateCardInput) {
  assertCan(auth, "manageRateCards");
  return withTx(db, dbCtx(auth), async (tx) => {
    const [r] = await tx
      .insert(rateCard)
      .values({
        personId: input.personId ?? null,
        jobTitle: input.personId ? null : (input.jobTitle ?? null),
        hourlyRate: String(input.hourlyRate),
        validFrom: input.validFrom,
        validTo: input.validTo ?? null,
      })
      .returning({ id: rateCard.id });
    return getOne(tx, r!.id);
  });
}

/** Mudar o valor ou a vigência não toca apontamentos já gravados (NUC-07). */
export function updateRateCard(db: Db, auth: AuthCtx, id: string, input: RateCardUpdate) {
  assertCan(auth, "manageRateCards");
  return withTx(db, dbCtx(auth), async (tx) => {
    await getOne(tx, id);
    const row: Partial<typeof rateCard.$inferInsert> = {};
    if (input.hourlyRate !== undefined) row.hourlyRate = String(input.hourlyRate);
    if (input.validFrom !== undefined) row.validFrom = input.validFrom;
    if (input.validTo !== undefined) row.validTo = input.validTo ?? null;
    if (Object.keys(row).length) await tx.update(rateCard).set(row).where(eq(rateCard.id, id));
    return getOne(tx, id);
  });
}

/** NUC-08: exclusão lógica. */
export function archiveRateCard(db: Db, auth: AuthCtx, id: string) {
  assertCan(auth, "manageRateCards");
  return withTx(db, dbCtx(auth), async (tx) => {
    await getOne(tx, id);
    await tx.update(rateCard).set({ archivedAt: sql`now()` }).where(eq(rateCard.id, id));
    return { id, archived: true };
  });
}

/**
 * NUC-07: valor/hora vigente da pessoa na data. A tabela da pessoa vence a do
 * cargo (modelo de dados); o cargo é o atual da pessoa. Sem valor vigente, o
 * apontamento é recusado (decisão do Igor, 03/12/2026).
 */
export async function resolveRate(tx: Tx, personId: string, workDate: string): Promise<string> {
  const r = await tx.execute<{ name: string; rate: string | null } & Record<string, unknown>>(
    sql`select p.name, (
          select rc.hourly_rate::text from rate_card rc
          where rc.archived_at is null
            and rc.valid_from <= ${workDate}::date
            and (rc.valid_to is null or rc.valid_to >= ${workDate}::date)
            and (rc.person_id = p.id or (rc.person_id is null and rc.job_title = p.job_title))
          order by (rc.person_id is not null) desc
          limit 1
        ) as rate
        from person p where p.id = ${personId}`,
  );
  const row = r.rows[0];
  if (!row) throw notFound("Pessoa");
  if (row.rate === null) {
    throw new RuleError(422, "NUC-07", "Não há valor/hora vigente na data do apontamento.", [
      `Valor/hora vigente para ${row.name} em ${brDate(workDate)}`,
    ]);
  }
  return row.rate;
}
