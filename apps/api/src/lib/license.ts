// Licença (§11.2, INS-01 a 03): arquivo .lic assinado com Ed25519 pelo
// fornecedor. O Sprezza só tem a chave pública e confere tudo localmente.
//
// Formato do arquivo (texto JSON):
//   { "format": "sprezza-license/1", "payload": "<base64 do JSON>", "signature": "<base64>" }
// O payload é { orgId, orgName, maxActiveUsers, validUntil, issuedAt }.
import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto";

export const LICENSE_FORMAT = "sprezza-license/1";
/** Aviso aos Admins e PMOs a partir de quantos dias antes do vencimento. */
export const LICENSE_WARNING_DAYS = 30;

export interface LicenseData {
  orgId: string;
  orgName: string;
  maxActiveUsers: number;
  /** Último dia de validade (inclusive), AAAA-MM-DD. */
  validUntil: string;
  issuedAt: string;
}

export interface SignedLicense {
  data: LicenseData;
  /** Payload em base64, exatamente como foi assinado. */
  payload: string;
  signature: string;
}

export type LicenseProblem = "format" | "signature" | "org" | "content";

export class LicenseInvalid extends Error {
  constructor(
    readonly problem: LicenseProblem,
    message: string,
  ) {
    super(message);
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseData(json: string): LicenseData {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new LicenseInvalid("content", "O conteúdo da licença não é legível.");
  }
  const d = raw as Partial<LicenseData>;
  if (
    typeof d.orgId !== "string" || !UUID.test(d.orgId) ||
    typeof d.orgName !== "string" || !d.orgName.trim() ||
    !Number.isInteger(d.maxActiveUsers) || (d.maxActiveUsers as number) < 1 ||
    typeof d.validUntil !== "string" || !DATE.test(d.validUntil) ||
    typeof d.issuedAt !== "string" || !DATE.test(d.issuedAt)
  ) {
    throw new LicenseInvalid("content", "A licença não tem organização, limite de usuários e validade válidos.");
  }
  return {
    orgId: d.orgId.toLowerCase(),
    orgName: d.orgName,
    maxActiveUsers: d.maxActiveUsers as number,
    validUntil: d.validUntil,
    issuedAt: d.issuedAt,
  };
}

/** Converte chaves PEM (ou objetos de chave) em chaves públicas Ed25519. */
export function publicKeys(pems: (string | KeyObject)[]): KeyObject[] {
  return pems.map((k) => (typeof k === "string" ? createPublicKey(k) : k));
}

/**
 * Lê e confere o arquivo de licença (INS-03). Aceita se alguma das chaves
 * públicas confere a assinatura. Com `orgId`, exige que seja da organização.
 */
export function verifyLicense(text: string, keys: KeyObject[], orgId?: string): SignedLicense {
  let file: { format?: unknown; payload?: unknown; signature?: unknown };
  try {
    file = JSON.parse(text.trim()) as typeof file;
  } catch {
    throw new LicenseInvalid("format", "O arquivo não é uma licença do Sprezza.");
  }
  if (file.format !== LICENSE_FORMAT || typeof file.payload !== "string" || typeof file.signature !== "string") {
    throw new LicenseInvalid("format", "O arquivo não é uma licença do Sprezza.");
  }
  const payloadBytes = Buffer.from(file.payload, "base64");
  const signature = Buffer.from(file.signature, "base64");
  const ok = keys.some((k) => {
    try {
      return verify(null, payloadBytes, k, signature);
    } catch {
      return false;
    }
  });
  if (!ok) throw new LicenseInvalid("signature", "A assinatura da licença não confere com a do fornecedor.");
  const data = parseData(payloadBytes.toString("utf8"));
  if (orgId && data.orgId !== orgId.toLowerCase()) {
    throw new LicenseInvalid("org", "A licença foi emitida para outra organização.");
  }
  return { data, payload: file.payload, signature: file.signature };
}

/** Assina uma licença (ferramenta do fornecedor e testes). */
export function signLicense(data: LicenseData, privateKeyPem: string | KeyObject): string {
  const key = typeof privateKeyPem === "string" ? createPrivateKey(privateKeyPem) : privateKeyPem;
  const payload = Buffer.from(JSON.stringify(data), "utf8");
  const signature = sign(null, payload, key);
  return JSON.stringify(
    { format: LICENSE_FORMAT, payload: payload.toString("base64"), signature: signature.toString("base64") },
    null,
    2,
  );
}

export type LicenseState = "valid" | "expiring" | "expired" | "missing";

/** Dias de `from` até `to` (datas AAAA-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Estado da licença no dia `today` (fuso da org). Vale até `validUntil`
 * inclusive; nos últimos 30 dias é "expiring" (aviso a Admin e PMO).
 */
export function licenseState(license: Pick<LicenseData, "validUntil"> | null, today: string): LicenseState {
  if (!license) return "missing";
  const left = daysBetween(today, license.validUntil);
  if (left < 0) return "expired";
  if (left < LICENSE_WARNING_DAYS) return "expiring";
  return "valid";
}

/** INS-02: sem licença válida o sistema fica somente leitura. */
export function isReadOnly(state: LicenseState): boolean {
  return state === "expired" || state === "missing";
}
