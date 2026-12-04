// Ausência (§2.1): pessoa, período, motivo. Reduz a capacidade (mapa de
// capacidade na fatia 9; fora da NUC-06 por decisão do Igor, 03/12/2026).
// Admin, PMO e Gestor mantêm, como Pessoas; todos os perfis consultam o período.
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { can, type AbsenceInput } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { absence, person } from "../db/schema.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { notFound } from "../lib/errors.js";

const columns = {
  id: absence.id,
  personId: absence.personId,
  personName: person.name,
  startDate: absence.startDate,
  endDate: absence.endDate,
  reason: absence.reason,
};

async function getOne(tx: Tx, id: string) {
  const [r] = await tx
    .select(columns)
    .from(absence)
    .innerJoin(person, eq(person.id, absence.personId))
    .where(and(eq(absence.id, id), isNull(absence.archivedAt)));
  if (!r) throw notFound("Ausência");
  return r;
}

/**
 * Decisão do Igor (03/12/2026): todos veem o período; o motivo só quem mantém
 * ausências (Admin, PMO, Gestor). Para os demais, `reason` vem nulo.
 */
export function listAbsences(db: Db, auth: AuthCtx, f: { personId?: string | undefined } = {}) {
  const showReason = can(auth.role, "manageAbsences");
  return withTx(db, dbCtx(auth), async (tx) => {
    const rows = await tx
      .select(columns)
      .from(absence)
      .innerJoin(person, eq(person.id, absence.personId))
      .where(and(isNull(absence.archivedAt), f.personId ? eq(absence.personId, f.personId) : undefined))
      .orderBy(asc(absence.startDate));
    return showReason ? rows : rows.map((r) => ({ ...r, reason: null }));
  });
}

export function createAbsence(db: Db, auth: AuthCtx, input: AbsenceInput) {
  assertCan(auth, "manageAbsences");
  return withTx(db, dbCtx(auth), async (tx) => {
    const [p] = await tx.select({ id: person.id }).from(person).where(and(eq(person.id, input.personId), isNull(person.archivedAt)));
    if (!p) throw notFound("Pessoa");
    const [r] = await tx.insert(absence).values(input).returning({ id: absence.id });
    return getOne(tx, r!.id);
  });
}

/** NUC-08: exclusão lógica. */
export function archiveAbsence(db: Db, auth: AuthCtx, id: string) {
  assertCan(auth, "manageAbsences");
  return withTx(db, dbCtx(auth), async (tx) => {
    await getOne(tx, id);
    await tx.update(absence).set({ archivedAt: sql`now()` }).where(eq(absence.id, id));
    return { id, archived: true };
  });
}
