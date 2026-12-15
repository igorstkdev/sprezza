// Imagens enviadas como data URL: logo da organização e das empresas (CFG-02) e
// foto do perfil (USR-09). O tipo é conferido pelos bytes, não só pelo cabeçalho.
import { RuleError } from "./errors.js";
import type { RuleCode } from "@sprezza/shared";

export interface DecodedImage {
  mime: string;
  bytes: Buffer;
}

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47,
  "image/jpeg": (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": (b) => b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP",
  "image/svg+xml": (b) => /<svg[\s>]/i.test(b.toString("utf8", 0, Math.min(b.length, 4096))),
};

/** SVG com script, manipulador de evento, javascript: ou foreignObject é recusado. */
const SVG_UNSAFE = /<script|<foreignObject|\son[a-z]+\s*=|javascript:|<iframe|<embed|<object/i;

export function decodeImage(
  dataUrl: string,
  opts: { code: RuleCode; maxBytes: number; allowSvg: boolean; what: string },
): DecodedImage {
  const m = /^data:(image\/[a-z+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  const allowed = ["image/png", "image/jpeg", "image/webp", ...(opts.allowSvg ? ["image/svg+xml"] : [])];
  const kinds = opts.allowSvg ? "PNG, JPG, WEBP ou SVG" : "PNG, JPG ou WEBP";
  const limit = `${Math.round(opts.maxBytes / 1024)} KB`;
  const refuse = (message: string) => new RuleError(422, opts.code, message, [`${opts.what} em ${kinds} até ${limit}`]);
  if (!m || !allowed.includes(m[1]!)) throw refuse(`${opts.what}: formato não aceito.`);
  const mime = m[1]!;
  const bytes = Buffer.from(m[2]!, "base64");
  if (bytes.length > opts.maxBytes) throw refuse(`${opts.what} maior que ${limit}.`);
  if (!MAGIC[mime]!(bytes)) throw refuse(`${opts.what}: o arquivo não é ${mime.replace("image/", "").toUpperCase()}.`);
  if (mime === "image/svg+xml" && SVG_UNSAFE.test(bytes.toString("utf8"))) {
    throw refuse(`${opts.what}: SVG com script ou conteúdo ativo não é aceito.`);
  }
  return { mime, bytes };
}

export const LOGO_MAX_BYTES = 512 * 1024;
export const AVATAR_MAX_BYTES = 256 * 1024;

/** Valida e devolve o data URL normalizado (ou null para remover). */
export function checkLogo(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  decodeImage(dataUrl, { code: "CFG-02", maxBytes: LOGO_MAX_BYTES, allowSvg: true, what: "Logo" });
  return dataUrl;
}

export function checkAvatar(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  decodeImage(dataUrl, { code: "USR-09", maxBytes: AVATAR_MAX_BYTES, allowSvg: false, what: "Foto" });
  return dataUrl;
}

/** Cabeçalhos para servir a imagem: SVG fica isolado (sem script nem recursos externos). */
export function imageHeaders(mime: string): Record<string, string> {
  return {
    "content-type": mime,
    "cache-control": "private, max-age=300",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
}
