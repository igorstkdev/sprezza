// Cadastro único de Pessoas (§2.1). Decisão do Igor (03/12/2026):
// Admin, PMO e Gestor cadastram e editam; todos os perfis consultam.
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PersonInput } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { appUser, person, userSession } from "../db/schema.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { notFound } from "../lib/errors.js";
import { assertAnotherActiveAdmin, assertNoRequiredRole, lockActiveAdmins } from "./user-service.js";
import { resolveAlert } from "./alert-service.js";

const columns = {
  id: person.id,
  name: person.name,
  email: person.email,
  jobTitle: person.jobTitle,
  department: person.department,
  hoursPerWeek: person.hoursPerWeek,
  active: person.active,
};
export type PersonDto = { [K in keyof typeof columns]: (typeof columns)[K]["_"]["data"] | null };

async function getOne(tx: Tx, id: string) {
  const [p] = await tx
    .select(columns)
    .from(person)
    .where(and(eq(person.id, id), isNull(person.archivedAt)));
  if (!p) throw notFound("Pessoa");
  return p;
}

export function listPersons(db: Db, auth: AuthCtx) {
  return withTx(db, dbCtx(auth), (tx) =>
    tx.select(columns).from(person).where(isNull(person.archivedAt)).orderBy(person.name),
  );
}

export function getPerson(db: Db, auth: AuthCtx, id: string) {
  return withTx(db, dbCtx(auth), (tx) => getOne(tx, id));
}

function toRow(input: Partial<PersonInput>) {
  const row: Partial<typeof person.$inferInsert> = {};
  if (input.name !== undefined) row.name = input.name;
  if (input.email !== undefined) row.email = input.email;
  if (input.jobTitle !== undefined) row.jobTitle = input.jobTitle ?? null;
  if (input.department !== undefined) row.department = input.department ?? null;
  if (input.hoursPerWeek !== undefined) row.hoursPerWeek = String(input.hoursPerWeek);
  if (input.active !== undefined) row.active = input.active;
  return row;
}

export function createPerson(db: Db, auth: AuthCtx, input: PersonInput) {
  assertCan(auth, "managePersons");
  return withTx(db, dbCtx(auth), async (tx) => {
    const [r] = await tx
      .insert(person)
      .values({ name: input.name, email: input.email, ...toRow(input) })
      .returning({ id: person.id });
    return getOne(tx, r!.id);
  });
}

export function updatePerson(db: Db, auth: AuthCtx, id: string, input: Partial<PersonInput>) {
  assertCan(auth, "managePersons");
  return withTx(db, dbCtx(auth), async (tx) => {
    await getOne(tx, id);
    // USR-06: inativar a Pessoa também exige substituí-la antes nos papéis obrigatórios.
    if (input.active === false) await assertNoRequiredRole(tx, id);
    const row = toRow(input);
    if (Object.keys(row).length) await tx.update(person).set(row).where(eq(person.id, id));
    return getOne(tx, id);
  });
}

/** NUC-08: exclusão lógica. */
export function archivePerson(db: Db, auth: AuthCtx, id: string) {
  assertCan(auth, "managePersons");
  return withTx(db, dbCtx(auth), async (tx) => {
    // USR-01 (decisão do Igor, 03/12/2026): arquivar a Pessoa tira o acesso do
    // usuário dela; não pode ser a do último Administrador ativo.
    const admins = await lockActiveAdmins(tx);
    await getOne(tx, id);
    const users = await tx
      .select({ id: appUser.id })
      .from(appUser)
      .where(and(eq(appUser.personId, id), isNull(appUser.archivedAt)));
    for (const u of users) if (admins.includes(u.id)) assertAnotherActiveAdmin(admins, u.id);
    // USR-06: Patrocinador ou Gerente de projeto ativo precisa ser substituído antes.
    await assertNoRequiredRole(tx, id);
    await tx.update(person).set({ archivedAt: sql`now()` }).where(eq(person.id, id));
    // A pessoa saiu do cadastro: o alerta de sobrecarga dela (NUC-06) se encerra.
    await resolveAlert(tx, "NUC-06", id);
    // Decisão do Igor (03/12/2026): o usuário da Pessoa arquivada perde o acesso na hora.
    await tx
      .update(userSession)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          isNull(userSession.revokedAt),
          inArray(userSession.userId, tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.personId, id))),
        ),
      );
    return { id, archived: true };
  });
}
