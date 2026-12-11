// Gestão de usuários pelo Administrador (§2.6, USR-01 a 05 e 07).
import { and, eq, isNull, sql } from "drizzle-orm";
import type { GlobalRole, PublicUser } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { appUser, person, userSession } from "../db/schema.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { hashPassword } from "../lib/password.js";
import { assertPasswordPolicy } from "./auth-service.js";
import { listAudit, type AuditEntry } from "./audit-service.js";
import { assertSeatAvailable } from "./license-service.js";

// Projeção pública: nunca inclui password_hash (NUC-02).
const publicColumns = {
  id: appUser.id,
  personId: appUser.personId,
  personName: person.name,
  username: appUser.username,
  globalRole: appUser.globalRole,
  mustChangePassword: appUser.mustChangePassword,
  failedAttempts: appUser.failedAttempts,
  lockedUntil: appUser.lockedUntil,
  lastLoginAt: appUser.lastLoginAt,
  active: appUser.active,
  theme: appUser.theme,
  density: appUser.density,
};

function selectUsers(tx: Tx) {
  return tx.select(publicColumns).from(appUser).innerJoin(person, eq(person.id, appUser.personId));
}

async function getUser(tx: Tx, id: string): Promise<PublicUser> {
  const [u] = await selectUsers(tx).where(and(eq(appUser.id, id), isNull(appUser.archivedAt)));
  if (!u) throw notFound("Usuário");
  return u;
}

export async function me(db: Db, auth: AuthCtx): Promise<PublicUser> {
  return withTx(db, dbCtx(auth), (tx) => getUser(tx, auth.userId));
}

export async function updatePreferences(
  db: Db,
  auth: AuthCtx,
  prefs: { theme?: PublicUser["theme"] | undefined; density?: PublicUser["density"] | undefined },
): Promise<PublicUser> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const set: Partial<typeof appUser.$inferInsert> = {};
    if (prefs.theme) set.theme = prefs.theme;
    if (prefs.density) set.density = prefs.density;
    if (Object.keys(set).length) await tx.update(appUser).set(set).where(eq(appUser.id, auth.userId));
    return getUser(tx, auth.userId);
  });
}

export async function listUsers(db: Db, auth: AuthCtx): Promise<PublicUser[]> {
  assertCan(auth, "manageUsers");
  return withTx(db, dbCtx(auth), (tx) =>
    selectUsers(tx).where(isNull(appUser.archivedAt)).orderBy(person.name),
  );
}

export async function getUserById(db: Db, auth: AuthCtx, id: string): Promise<PublicUser> {
  assertCan(auth, "manageUsers");
  return withTx(db, dbCtx(auth), (tx) => getUser(tx, id));
}

export async function createUser(
  db: Db,
  auth: AuthCtx,
  input: { personId: string; username: string; globalRole: GlobalRole; temporaryPassword: string },
): Promise<PublicUser> {
  assertCan(auth, "manageUsers");
  assertPasswordPolicy(input.temporaryPassword);
  const hash = await hashPassword(input.temporaryPassword);
  return withTx(db, dbCtx(auth), async (tx) => {
    const [p] = await tx
      .select({ id: person.id })
      .from(person)
      .where(and(eq(person.id, input.personId), isNull(person.archivedAt)));
    if (!p) throw notFound("Pessoa");
    const [existing] = await tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.personId, input.personId));
    if (existing) {
      throw new RuleError(409, "VALIDATION", "Esta pessoa já tem usuário.", ["Pessoa sem usuário"]);
    }
    // INS-01: o usuário nasce ativo e ocupa uma vaga da licença.
    await assertSeatAvailable(tx);
    const [u] = await tx
      .insert(appUser)
      .values({
        personId: input.personId,
        username: input.username,
        passwordHash: hash,
        globalRole: input.globalRole,
        mustChangePassword: true,
      })
      .returning({ id: appUser.id });
    return getUser(tx, u!.id);
  });
}

/**
 * USR-01: trava todos os Administradores ativos sempre na mesma ordem (por id),
 * antes do alvo, para duas operações concorrentes não se travarem (deadlock).
 */
export async function lockActiveAdmins(tx: Tx): Promise<string[]> {
  // Pessoa arquivada não entra mais (decisão de 03/12/2026): esse Admin não conta.
  const rows = await tx
    .select({ id: appUser.id })
    .from(appUser)
    .innerJoin(person, eq(person.id, appUser.personId))
    .where(
      and(
        eq(appUser.globalRole, "admin"),
        eq(appUser.active, true),
        isNull(appUser.archivedAt),
        isNull(person.archivedAt),
      ),
    )
    .orderBy(appUser.id)
    .for("update", { of: appUser });
  return rows.map((r) => r.id);
}

export function assertAnotherActiveAdmin(admins: string[], userId: string) {
  if (admins.filter((a) => a !== userId).length === 0) {
    throw new RuleError(409, "USR-01", "É preciso manter ao menos um Administrador ativo.", [
      "Outro Administrador ativo",
    ]);
  }
}

async function lockTarget(tx: Tx, id: string) {
  const [t] = await tx
    .select({ id: appUser.id, role: appUser.globalRole, active: appUser.active })
    .from(appUser)
    .where(and(eq(appUser.id, id), isNull(appUser.archivedAt)))
    .for("update");
  if (!t) throw notFound("Usuário");
  return t;
}

export async function changeRole(db: Db, auth: AuthCtx, id: string, globalRole: GlobalRole): Promise<PublicUser> {
  assertCan(auth, "manageUsers");
  if (id === auth.userId) {
    throw new RuleError(403, "USR-03", "Ninguém altera o próprio perfil global.", [
      "Outro Administrador para fazer a mudança",
    ]);
  }
  return withTx(db, dbCtx(auth), async (tx) => {
    const admins = await lockActiveAdmins(tx);
    const t = await lockTarget(tx, id);
    if (t.role === "admin" && t.active && globalRole !== "admin") assertAnotherActiveAdmin(admins, id);
    await tx.update(appUser).set({ globalRole }).where(eq(appUser.id, id));
    return getUser(tx, id);
  });
}

async function revokeAll(tx: Tx, userId: string) {
  await tx
    .update(userSession)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(userSession.userId, userId), isNull(userSession.revokedAt)));
}

/**
 * USR-06: a Pessoa não pode sair enquanto ocupar papel obrigatório (Patrocinador
 * ou Gerente; Product Owner ou Scrum Master, fatia 6) em projeto ativo. Indica os projetos.
 */
export async function assertNoRequiredRole(tx: Tx, personId: string): Promise<void> {
  const r = await tx.execute<{ label: string } & Record<string, unknown>>(
    sql`select label from (
          select p.code, p.code || ' — ' || p.name || ' (' ||
               case when p.sponsor_person_id = ${personId} and p.manager_person_id = ${personId} then 'Patrocinador e Gerente'
                    when p.sponsor_person_id = ${personId} then 'Patrocinador' else 'Gerente' end || ')' as label
          from project p
          where p.archived_at is null and p.status = 'active' and p.type in ('traditional', 'hybrid')
            and (p.sponsor_person_id = ${personId} or p.manager_person_id = ${personId})
          union all
          select p.code, p.code || ' — ' || p.name || ' (' ||
               case when a.product_owner_id = ${personId} then 'Product Owner' else 'Scrum Master' end || ')'
          from project p join agile_scope a on a.project_id = p.id and a.archived_at is null
          where p.archived_at is null and p.status = 'active'
            and (a.product_owner_id = ${personId} or a.scrum_master_id = ${personId})
        ) x order by code, label`,
  );
  if (r.rows.length) {
    throw new RuleError(
      409,
      "USR-06",
      "Esta pessoa ocupa papel obrigatório em projeto ativo. Substitua-a no projeto antes.",
      r.rows.map((x) => `Substituto no projeto ${x.label}`),
    );
  }
}

export async function deactivate(db: Db, auth: AuthCtx, id: string): Promise<PublicUser> {
  assertCan(auth, "manageUsers");
  return withTx(db, dbCtx(auth), async (tx) => {
    const admins = await lockActiveAdmins(tx);
    const t = await lockTarget(tx, id);
    if (t.role === "admin" && t.active) assertAnotherActiveAdmin(admins, id);
    if (t.active) {
      const [u] = await tx.select({ personId: appUser.personId }).from(appUser).where(eq(appUser.id, id));
      await assertNoRequiredRole(tx, u!.personId);
    }
    await tx.update(appUser).set({ active: false }).where(eq(appUser.id, id));
    await revokeAll(tx, id); // USR-02
    return getUser(tx, id);
  });
}

export async function reactivate(db: Db, auth: AuthCtx, id: string): Promise<PublicUser> {
  assertCan(auth, "manageUsers");
  return withTx(db, dbCtx(auth), async (tx) => {
    const t = await lockTarget(tx, id);
    if (!t.active) await assertSeatAvailable(tx); // INS-01
    await tx.update(appUser).set({ active: true }).where(eq(appUser.id, id));
    return getUser(tx, id);
  });
}

export async function resetPassword(db: Db, auth: AuthCtx, id: string, temporaryPassword: string): Promise<PublicUser> {
  assertCan(auth, "manageUsers");
  assertPasswordPolicy(temporaryPassword);
  const hash = await hashPassword(temporaryPassword);
  return withTx(db, dbCtx(auth), async (tx) => {
    await lockTarget(tx, id);
    // Decisões do Igor (03/12/2026): a redefinição desbloqueia (zera tentativas e
    // bloqueio do USR-07) e encerra na hora as sessões abertas (USR-02).
    await tx
      .update(appUser)
      .set({ passwordHash: hash, mustChangePassword: true, failedAttempts: 0, lockedUntil: null })
      .where(eq(appUser.id, id));
    await revokeAll(tx, id);
    return getUser(tx, id);
  });
}

export async function revokeSessions(db: Db, auth: AuthCtx, id: string): Promise<void> {
  assertCan(auth, "manageUsers");
  await withTx(db, dbCtx(auth), async (tx) => {
    await lockTarget(tx, id);
    await revokeAll(tx, id);
  });
}

export async function userHistory(db: Db, auth: AuthCtx, id: string): Promise<AuditEntry[]> {
  assertCan(auth, "manageUsers");
  return withTx(db, dbCtx(auth), async (tx) => {
    await getUser(tx, id);
    return listAudit(tx, { entityType: "app_user", entityId: id });
  });
}

