// Segredos guardados no banco (senha do SMTP): AES-256-GCM com a chave
// SPREZZA_SECRET_KEY do .env (64 caracteres hexadecimais = 32 bytes).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { RuleError } from "./errors.js";

function keyBytes(hex: string): Buffer {
  const k = Buffer.from(hex, "hex");
  if (k.length !== 32) throw new Error("SPREZZA_SECRET_KEY deve ter 64 caracteres hexadecimais.");
  return k;
}

/** "iv.tag.cifra" em base64url. */
export function encryptSecret(plain: string, keyHex: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyBytes(keyHex), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function decryptSecret(value: string, keyHex: string): string {
  const [iv, tag, enc] = value.split(".").map((p) => Buffer.from(p, "base64url"));
  if (!iv || !tag || !enc) throw new Error("Segredo cifrado inválido.");
  const d = createDecipheriv("aes-256-gcm", keyBytes(keyHex), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

/** Chave da instalação; sem ela, não há como guardar senha de SMTP. */
export function secretKey(): string {
  const k = process.env.SPREZZA_SECRET_KEY;
  if (!k) {
    throw new RuleError(422, "VALIDATION", "A instalação não tem chave para guardar senhas.", [
      "Variável SPREZZA_SECRET_KEY no .env do servidor (64 caracteres hexadecimais)",
    ]);
  }
  return k;
}
