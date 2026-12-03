// Login, sessão e troca de senha (NUC-02, USR-02, USR-07, §11.3).
import { and, eq, sql } from "drizzle-orm";
import {
  LOCKOUT_MINUTES,
  MAX_FAILED_ATTEMPTS,
  PASSWORD_MIN_LENGTH,
  SESSION_HOURS,
} from "@sprezza/shared";
import { withTx, type Db } from "../db/client.js";
import { appUser, userSession } from "../db/schema.js";
import { RuleError } from "../lib/errors.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { hashToken, newSessionToken } from "../lib/session.js";
import type { AuthCtx } from "../lib/auth-context.js";

const INVALID = () => new RuleError(401, "AUTH", "Usuário ou senha inválidos.", []);

// Hash fixo para gastar o mesmo tempo quando o usuário não existe.
let dummyHash: Promise<string> | undefined;

export function assertPasswordPolicy(password: string): void {
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new RuleError(422, "USR-07", "A senha é curta demais.", [
      `Senha com no mínimo ${PASSWORD_MIN_LENGTH} caracteres`,
    ]);
  }
}

interface FoundUser extends Record<string, unknown> {
  id: string;
  org_id: string;
  password_hash: string;
  active: boolean;
  failed_attempts: number;
  locked_until: string | Date | null;
}

export interface LoginResult {
  token: string;
  userId: string;
  orgId: string;
  expiresAt: Date;
}

export async function login(
  db: Db,
  input: { username: string; password: string },
  meta: { ip: string | null; userAgent: string | null; onLocked?: (until: Date) => void },
): Promise<LoginResult> {
  const found = await db.execute<FoundUser>(sql`select * from auth_find_user(${input.username})`);
  const user = found.rows[0];
  if (!user) {
    dummyHash ??= hashPassword("senha-inexistente-para-tempo");
    await verifyPassword(await dummyHash, input.password);
    throw INVALID();
  }
  if (!user.active) throw INVALID();

  const now = new Date();
  const lockedUntil = user.locked_until ? new Date(user.locked_until) : null;
  if (lockedUntil && lockedUntil > now) {
    throw lockedError(lockedUntil);
  }
  // Bloqueio vencido: a contagem recomeça.
  const previousFailures = lockedUntil ? 0 : user.failed_attempts;

  const ok = await verifyPassword(user.password_hash, input.password);
  const ctx = { orgId: user.org_id, userId: null, ip: meta.ip };

  if (!ok) {
    // Relê com trava de linha: tentativas em paralelo não passam de 5 (USR-07).
    const lock = await withTx(db, ctx, async (tx) => {
      const [cur] = await tx
        .select({ failed: appUser.failedAttempts, lockedUntil: appUser.lockedUntil })
        .from(appUser)
        .where(eq(appUser.id, user.id))
        .for("update");
      const curLock = cur?.lockedUntil ? new Date(cur.lockedUntil) : null;
      if (curLock && curLock > now) return curLock;
      const failures = (curLock ? 0 : (cur?.failed ?? previousFailures)) + 1;
      const newLock = failures >= MAX_FAILED_ATTEMPTS ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000) : null;
      await tx
        .update(appUser)
        .set({ failedAttempts: failures, lockedUntil: newLock?.toISOString() ?? null })
        .where(eq(appUser.id, user.id));
      return newLock;
    });
    if (lock) {
      meta.onLocked?.(lock);
      throw lockedError(lock);
    }
    throw INVALID();
  }

  const token = newSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3600_000);
  await withTx(db, { ...ctx, userId: user.id }, async (tx) => {
    await tx
      .update(appUser)
      .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: now.toISOString() })
      .where(eq(appUser.id, user.id));
    await tx.insert(userSession).values({
      userId: user.id,
      tokenHash: hashToken(token),
      ip: meta.ip,
      userAgent: meta.userAgent,
      expiresAt: expiresAt.toISOString(),
    });
  });
  return { token, userId: user.id, orgId: user.org_id, expiresAt };
}

function lockedError(until: Date) {
  const hhmm = until.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return new RuleError(
    423,
    "USR-07",
    `Acesso bloqueado por ${LOCKOUT_MINUTES} minutos após ${MAX_FAILED_ATTEMPTS} tentativas sem sucesso.`,
    [`Aguardar até ${hhmm}`],
  );
}

/** Resolve o cookie de sessão para o contexto da requisição (null = não autenticado). */
export async function resolveSession(db: Db, token: string, ip: string | null): Promise<AuthCtx | null> {
  const s = await db.execute<{ session_id: string; user_id: string; org_id: string } & Record<string, unknown>>(
    sql`select * from auth_find_session(${hashToken(token)})`,
  );
  const row = s.rows[0];
  if (!row) return null;
  const u = await withTx(db, { orgId: row.org_id, userId: row.user_id, ip }, (tx) =>
    tx
      .select({
        personId: appUser.personId,
        role: appUser.globalRole,
        mustChangePassword: appUser.mustChangePassword,
      })
      .from(appUser)
      .where(eq(appUser.id, row.user_id)),
  );
  const user = u[0];
  if (!user) return null;
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    orgId: row.org_id,
    personId: user.personId,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    ip,
  };
}

export async function logout(db: Db, auth: AuthCtx) {
  await withTx(db, { orgId: auth.orgId, userId: auth.userId, ip: auth.ip }, (tx) =>
    tx
      .update(userSession)
      .set({ revokedAt: new Date().toISOString() })
      .where(eq(userSession.id, auth.sessionId)),
  );
}

export async function changePassword(
  db: Db,
  auth: AuthCtx,
  input: { currentPassword: string; newPassword: string },
) {
  assertPasswordPolicy(input.newPassword);
  await withTx(db, { orgId: auth.orgId, userId: auth.userId, ip: auth.ip }, async (tx) => {
    const [u] = await tx
      .select({ hash: appUser.passwordHash })
      .from(appUser)
      .where(and(eq(appUser.id, auth.userId)));
    if (!u || !(await verifyPassword(u.hash, input.currentPassword))) {
      throw new RuleError(422, "AUTH", "A senha atual não confere.", ["Senha atual correta"]);
    }
    await tx
      .update(appUser)
      .set({ passwordHash: await hashPassword(input.newPassword), mustChangePassword: false })
      .where(eq(appUser.id, auth.userId));
  });
}
