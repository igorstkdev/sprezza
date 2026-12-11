// Licenças assinadas com a chave de DESENVOLVIMENTO (dev-license/): seed,
// testes e e2e. O servidor de produção não aceita esta chave (license-keys.ts).
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { publicKeys, signLicense, verifyLicense, type LicenseData, type SignedLicense } from "../lib/license.js";
import { DEV_LICENSE_KEY } from "../lib/license-keys.js";
import { saveLicense } from "./seed.js";

const keyFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dev-license/sprezza-license-private.pem");

export function devLicenseText(data: Partial<LicenseData> & Pick<LicenseData, "orgId" | "orgName">): string {
  return signLicense(
    { maxActiveUsers: 500, validUntil: "2099-12-31", issuedAt: "2026-12-10", ...data },
    readFileSync(keyFile, "utf8"),
  );
}

export function devLicense(data: Partial<LicenseData> & Pick<LicenseData, "orgId" | "orgName">): SignedLicense {
  return verifyLicense(devLicenseText(data), publicKeys([DEV_LICENSE_KEY]));
}

/** Instala na org uma licença de desenvolvimento (500 usuários, até 2099). */
export function installDevLicense(pool: pg.Pool, orgId: string, orgName: string, data: Partial<LicenseData> = {}) {
  return saveLicense(pool, orgId, devLicense({ orgId, orgName, ...data }));
}
