import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "sprezza_session";

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** No banco fica só o hash do token. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
