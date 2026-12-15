// Login, sessão e troca de senha (NUC-02, USR-02, USR-07, §11.3).
import { eq, sql } from "drizzle-orm";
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
  const ok = await verifyPassword(user.password_hash, input.password);
  const ctx = { orgId: user.org_id, userId: null, ip: meta.ip };

  if (!ok) {
    const lock = await registerFailure(db, { orgId: user.org_id, userId: user.id, ip: meta.ip }, now);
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

/**
 * Conta uma senha errada (USR-07). Relê a linha com trava: tentativas em paralelo
 * não passam de 5. Devolve o fim do bloqueio quando ele está (ou passa a estar) ativo.
 */
async function registerFailure(
  db: Db,
  who: { orgId: string; userId: string; ip: string | null },
  now: Date,
): Promise<Date | null> {
  return withTx(db, { orgId: who.orgId, userId: null, ip: who.ip }, async (tx) => {
    const [cur] = await tx
      .select({ failed: appUser.failedAttempts, lockedUntil: appUser.lockedUntil })
      .from(appUser)
      .where(eq(appUser.id, who.userId))
      .for("update");
    const curLock = cur?.lockedUntil ? new Date(cur.lockedUntil) : null;
    if (curLock && curLock > now) return curLock;
    // Bloqueio vencido: a contagem recomeça.
    const failures = (curLock ? 0 : (cur?.failed ?? 0)) + 1;
    const newLock = failures >= MAX_FAILED_ATTEMPTS ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000) : null;
    await tx
      .update(appUser)
      .set({ failedAttempts: failures, lockedUntil: newLock?.toISOString() ?? null })
      .where(eq(appUser.id, who.userId));
    return newLock;
  });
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
        companyScopeId: appUser.companyScopeId,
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
    companyScope: user.role === "pmo" ? user.companyScopeId : null,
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
  meta: { onLocked?: (until: Date) => void } = {},
) {
  assertPasswordPolicy(input.newPassword);
  const ctx = { orgId: auth.orgId, userId: auth.userId, ip: auth.ip };
  const now = new Date();
  const [u] = await withTx(db, ctx, (tx) =>
    tx
      .select({ hash: appUser.passwordHash, lockedUntil: appUser.lockedUntil })
      .from(appUser)
      .where(eq(appUser.id, auth.userId)),
  );
  if (!u) throw INVALID();
  const lockedUntil = u.lockedUntil ? new Date(u.lockedUntil) : null;
  if (lockedUntil && lockedUntil > now) throw lockedError(lockedUntil);

  // Decisão do Igor (03/12/2026): errar a senha atual conta para o bloqueio (USR-07).
  if (!(await verifyPassword(u.hash, input.currentPassword))) {
    const lock = await registerFailure(db, ctx, now);
    if (lock) {
      meta.onLocked?.(lock);
      throw lockedError(lock);
    }
    throw new RuleError(422, "AUTH", "A senha atual não confere.", ["Senha atual correta"]);
  }

  const hash = await hashPassword(input.newPassword);
  await withTx(db, ctx, (tx) =>
    tx
      .update(appUser)
      .set({ passwordHash: hash, mustChangePassword: false, failedAttempts: 0, lockedUntil: null })
      .where(eq(appUser.id, auth.userId)),
  );
}
