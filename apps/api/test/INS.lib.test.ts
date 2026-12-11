// Fatia 12 (§11.2): regras puras de licença e backup.
import { generateKeyPairSync } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  isReadOnly,
  LicenseInvalid,
  licenseState,
  publicKeys,
  signLicense,
  verifyLicense,
  type LicenseData,
} from "../src/lib/license.js";
import { DEV_LICENSE_KEY, PRODUCTION_LICENSE_KEY, serverLicenseKeys } from "../src/lib/license-keys.js";
import { devLicenseText } from "../src/db/dev-license.js";
import {
  backupFileName,
  isAutoBackupDue,
  localParts,
  parseBackupFileName,
  selectExpired,
  type BackupKind,
} from "../src/lib/backup.js";

const ORG = "0193a000-0000-7000-8000-000000000001";
const data: LicenseData = { orgId: ORG, orgName: "Empresa X", maxActiveUsers: 10, validUntil: "2027-06-30", issuedAt: "2026-12-10" };
const devKeys = publicKeys([DEV_LICENSE_KEY]);

function problem(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    if (e instanceof LicenseInvalid) return e.problem;
    throw e;
  }
}

describe("INS.lib — licença", () => {
  test("INS-03 licença assinada pela chave confere e devolve os dados", () => {
    const signed = verifyLicense(devLicenseText(data), devKeys, ORG);
    expect(signed.data).toEqual(data);
  });

  test("INS-03 payload alterado depois de assinado é recusado", () => {
    const file = JSON.parse(devLicenseText(data)) as { payload: string };
    const forged = { ...data, maxActiveUsers: 9999 };
    const tampered = JSON.stringify({ ...JSON.parse(devLicenseText(data)), payload: Buffer.from(JSON.stringify(forged)).toString("base64") });
    expect(file.payload).not.toBe(JSON.parse(tampered).payload);
    expect(problem(() => verifyLicense(tampered, devKeys, ORG))).toBe("signature");
  });

  test("INS-03 licença assinada por outra chave é recusada", () => {
    const other = generateKeyPairSync("ed25519");
    const text = signLicense(data, other.privateKey);
    expect(problem(() => verifyLicense(text, devKeys, ORG))).toBe("signature");
    // e a chave de produção não aceita licença de desenvolvimento
    expect(problem(() => verifyLicense(devLicenseText(data), publicKeys([PRODUCTION_LICENSE_KEY]), ORG))).toBe("signature");
  });

  test("INS-03 licença de outra organização é recusada", () => {
    expect(problem(() => verifyLicense(devLicenseText(data), devKeys, "0193a000-0000-7000-8000-000000000002"))).toBe("org");
  });

  test("INS-03 arquivo que não é licença e conteúdo incompleto são recusados", () => {
    expect(problem(() => verifyLicense("isto não é json", devKeys))).toBe("format");
    expect(problem(() => verifyLicense(JSON.stringify({ format: "outro" }), devKeys))).toBe("format");
    const bad = devLicenseText({ ...data, maxActiveUsers: 0 });
    expect(problem(() => verifyLicense(bad, devKeys))).toBe("content");
  });

  test("INS-03 em produção só vale a chave do fornecedor", () => {
    expect(serverLicenseKeys({ NODE_ENV: "production" })).toEqual([PRODUCTION_LICENSE_KEY]);
    expect(serverLicenseKeys({ NODE_ENV: "development" })).toContain(DEV_LICENSE_KEY);
  });

  test("INS-02 validade: vale até o último dia inclusive; aviso nos 30 dias antes", () => {
    expect(licenseState(null, "2027-01-01")).toBe("missing");
    expect(licenseState(data, "2027-05-30")).toBe("valid");
    expect(licenseState(data, "2027-06-01")).toBe("expiring");
    expect(licenseState(data, "2027-06-30")).toBe("expiring");
    expect(licenseState(data, "2027-07-01")).toBe("expired");
    expect(isReadOnly("expired")).toBe(true);
    expect(isReadOnly("missing")).toBe(true);
    expect(isReadOnly("expiring")).toBe(false);
  });
});

describe("INS.lib — backup", () => {
  const ref = (iso: string, kind: BackupKind) => {
    const at = new Date(iso);
    return { name: backupFileName(at, kind), at, kind };
  };

  test("INS-06 nome do arquivo ida e volta; outros nomes e caminhos são ignorados", () => {
    const at = new Date("2026-12-10T15:30:00.123Z");
    const name = backupFileName(at, "pre-restore");
    expect(name).toBe("sprezza-20261210T153000123Z-pre-restore.dump");
    expect(parseBackupFileName(name)).toEqual({ at, kind: "pre-restore" });
    expect(parseBackupFileName("../sprezza-20261210T153000123Z-auto.dump")).toBeNull();
    expect(parseBackupFileName("sprezza-20261210T153000123Z-auto.dump.json")).toBeNull();
    expect(parseBackupFileName("outro.dump")).toBeNull();
  });

  test("INS-06 retenção apaga só os mais antigos que o limite e mantém o mais recente", () => {
    const now = new Date("2026-12-31T12:00:00Z");
    const list = [
      ref("2026-12-30T05:00:00Z", "auto"),
      ref("2026-12-01T13:00:00Z", "manual"), // 30 dias menos 1h: fica
      ref("2026-12-01T11:00:00Z", "auto"), // 30 dias e 1h: sai
      ref("2026-10-01T05:00:00Z", "pre-update"),
    ];
    expect(selectExpired(list, 30, now).map((b) => b.kind)).toEqual(["auto", "pre-update"]);
    // só antigos: o mais recente fica mesmo vencido
    const old = [ref("2025-01-01T00:00:00Z", "auto"), ref("2025-02-01T00:00:00Z", "auto")];
    expect(selectExpired(old, 30, now).map((b) => b.at.toISOString())).toEqual(["2025-01-01T00:00:00.000Z"]);
    expect(selectExpired([], 30, now)).toEqual([]);
  });

  test("INS-06 automático: um por dia local, a partir das 02:00 no fuso da instalação", () => {
    const tz = "America/Sao_Paulo"; // UTC-3
    expect(localParts(new Date("2026-12-10T04:30:00Z"), tz)).toEqual({ date: "2026-12-10", hour: 1 });
    // 01:30 locais: ainda não
    expect(isAutoBackupDue([], new Date("2026-12-10T04:30:00Z"), tz)).toBe(false);
    // 02:10 locais sem backup do dia: sim
    expect(isAutoBackupDue([], new Date("2026-12-10T05:10:00Z"), tz)).toBe(true);
    // já houve automático hoje (02:15 locais): não
    const today = [ref("2026-12-10T05:15:00Z", "auto")];
    expect(isAutoBackupDue(today, new Date("2026-12-10T20:00:00Z"), tz)).toBe(false);
    // backup manual não conta como o automático do dia
    expect(isAutoBackupDue([ref("2026-12-10T05:15:00Z", "manual")], new Date("2026-12-10T20:00:00Z"), tz)).toBe(true);
    // automático de ontem às 23h locais (02:00Z de hoje) não é o de hoje
    expect(isAutoBackupDue([ref("2026-12-10T02:00:00Z", "auto")], new Date("2026-12-10T12:00:00Z"), tz)).toBe(true);
  });
});
