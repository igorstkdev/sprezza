// Licença da organização (§11.2): INS-01 (limite de usuários ativos),
// INS-02 (somente leitura sem licença válida), INS-03 (assinatura e org) e
// INS-04 (só o Administrador gerencia).
//
// A licença é conferida a cada consulta pela assinatura do payload gravado:
// mudar as colunas no banco não muda o que vale (validação local, §11.2).
import { sql } from "drizzle-orm";
import type { KeyObject } from "node:crypto";
import { withTx, type Db, type Tx } from "../db/client.js";
import { license } from "../db/schema.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { RuleError } from "../lib/errors.js";
import {
  daysBetween,
  isReadOnly,
  LicenseInvalid,
  licenseState,
  publicKeys,
  verifyLicense,
  type LicenseData,
  type LicenseState,
} from "../lib/license.js";
import { serverLicenseKeys } from "../lib/license-keys.js";

let keys: KeyObject[] = publicKeys(serverLicenseKeys());

/** Troca as chaves aceitas (buildApp; testes). */
export function configureLicenseKeys(pems: string[]): void {
  keys = publicKeys(pems);
  verified.clear();
}

export interface LicenseStatus {
  state: LicenseState;
  /** Código da instalação: o id da organização, usado para emitir a renovação. */
  installationCode: string;
  orgName: string | null;
  maxActiveUsers: number | null;
  activeUsers: number;
  validUntil: string | null;
  issuedAt: string | null;
  daysLeft: number | null;
  readOnly: boolean;
  /** A licença gravada não confere com a assinatura (banco alterado). */
  tampered: boolean;
}

/** Assinaturas já conferidas (payload|assinatura|org → dados): evita refazer o Ed25519 a cada escrita. */
const verified = new Map<string, LicenseData | null>();

/**
 * Licença vigente da org, conferida pela assinatura (null se ausente ou
 * adulterada), e o dia de hoje no fuso da org, numa consulta só.
 */
async function storedLicenseToday(tx: Tx): Promise<{ data: LicenseData | null; tampered: boolean; today: string; orgId: string }> {
  const r = await tx.execute<{ payload: string | null; signature: string | null; today: string; org_id: string } & Record<string, unknown>>(
    sql`select l.payload, l.signature, (now() at time zone o.timezone)::date::text as today, o.id::text as org_id
        from organization o left join license l on l.org_id = o.id
        where o.id = app_org_id()`,
  );
  const row = r.rows[0]!;
  if (!row.payload || !row.signature) return { data: null, tampered: false, today: row.today, orgId: row.org_id };
  const key = `${row.payload}|${row.signature}|${row.org_id}`;
  if (!verified.has(key)) {
    let data: LicenseData | null;
    try {
      const text = JSON.stringify({ format: "sprezza-license/1", payload: row.payload, signature: row.signature });
      data = verifyLicense(text, keys, row.org_id).data;
    } catch {
      data = null;
    }
    if (verified.size > 1000) verified.clear();
    verified.set(key, data);
  }
  const data = verified.get(key)!;
  return { data, tampered: data === null, today: row.today, orgId: row.org_id };
}

/** Usuários ativos (INS-01): ativos, não arquivados, com a Pessoa não arquivada. */
async function activeUsers(tx: Tx): Promise<number> {
  const r = await tx.execute<{ n: number } & Record<string, unknown>>(
    sql`select count(*)::int as n from app_user u join person p on p.id = u.person_id
        where u.active and u.archived_at is null and p.archived_at is null`,
  );
  return r.rows[0]!.n;
}

export async function licenseStatusTx(tx: Tx): Promise<LicenseStatus> {
  const { data, tampered, today, orgId: org } = await storedLicenseToday(tx);
  const state = licenseState(data, today);
  return {
    state,
    installationCode: org,
    orgName: data?.orgName ?? null,
    maxActiveUsers: data?.maxActiveUsers ?? null,
    activeUsers: await activeUsers(tx),
    validUntil: data?.validUntil ?? null,
    issuedAt: data?.issuedAt ?? null,
    daysLeft: data ? daysBetween(today, data.validUntil) : null,
    readOnly: isReadOnly(state),
    tampered,
  };
}

/** INS-02: recusa escrita quando não há licença válida. */
export async function assertWritable(tx: Tx): Promise<void> {
  const { data, today } = await storedLicenseToday(tx);
  const state = licenseState(data, today);
  if (!isReadOnly(state)) return;
  throw new RuleError(
    403,
    "INS-02",
    state === "missing"
      ? "O Sprezza está somente leitura: não há licença válida instalada."
      : `O Sprezza está somente leitura: a licença venceu em ${formatDate(data!.validUntil)}.`,
    ["Licença válida instalada pelo Administrador (Administração → Licença)"],
  );
}

function formatDate(d: string): string {
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

/**
 * INS-01: antes de ativar um usuário (criar ou reativar). Trava as ativações
 * da org na transação para duas criações simultâneas não passarem do limite.
 */
export async function assertSeatAvailable(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('license-seats:' || app_org_id()::text))`);
  const { data, today } = await storedLicenseToday(tx);
  const state = licenseState(data, today);
  if (!data || isReadOnly(state)) {
    throw new RuleError(403, "INS-02", "Não há licença válida para ativar usuários.", [
      "Licença válida instalada pelo Administrador (Administração → Licença)",
    ]);
  }
  const active = await activeUsers(tx);
  if (active >= data.maxActiveUsers) {
    throw new RuleError(
      422,
      "INS-01",
      `A licença permite ${data.maxActiveUsers} usuários ativos e já há ${active}.`,
      ["Desativar um usuário ativo", "Ou instalar uma licença com mais usuários"],
    );
  }
}

export async function getLicense(db: Db, auth: AuthCtx): Promise<LicenseStatus> {
  assertCan(auth, "manageLicense", "INS-04");
  return withTx(db, dbCtx(auth), licenseStatusTx);
}

/** Resumo para a faixa do topo (qualquer usuário logado). */
export async function licenseBanner(db: Db, auth: AuthCtx) {
  const s = await withTx(db, dbCtx(auth), licenseStatusTx);
  // Aviso de vencimento só para Admin e PMO; somente leitura, para todos.
  const warn = s.state === "expiring" && (auth.role === "admin" || auth.role === "pmo");
  return { state: s.readOnly || warn ? s.state : "valid", validUntil: s.validUntil, daysLeft: s.daysLeft, readOnly: s.readOnly };
}

const PROBLEM_MISSING: Record<string, string> = {
  format: "Arquivo de licença (.lic) emitido pelo fornecedor do Sprezza",
  signature: "Licença assinada pelo fornecedor do Sprezza, sem alteração",
  org: "Licença emitida para esta organização (informe o código da instalação ao fornecedor)",
  content: "Licença com organização, limite de usuários e validade",
};

/** INS-03 e INS-04: instala (ou substitui) a licença da organização. */
export async function installLicense(db: Db, auth: AuthCtx, text: string): Promise<LicenseStatus & { overLimit: boolean }> {
  assertCan(auth, "manageLicense", "INS-04");
  return withTx(db, dbCtx(auth), async (tx) => {
    let signed;
    try {
      signed = verifyLicense(text, keys, auth.orgId);
    } catch (e) {
      if (!(e instanceof LicenseInvalid)) throw e;
      throw new RuleError(422, "INS-03", e.message, [PROBLEM_MISSING[e.problem]!]);
    }
    const { data } = signed;
    const values = {
      orgName: data.orgName,
      maxActiveUsers: data.maxActiveUsers,
      validUntil: data.validUntil,
      issuedAt: data.issuedAt,
      payload: signed.payload,
      signature: signed.signature,
    };
    await tx.insert(license).values(values).onConflictDoUpdate({ target: license.orgId, set: values });
    const status = await licenseStatusTx(tx);
    // Limite abaixo dos ativos: aceita e avisa; ninguém é desativado (decisão de 10/12/2026).
    return { ...status, overLimit: status.activeUsers > data.maxActiveUsers };
  });
}

/** Na inicialização: confere a licença de cada organização e registra no log (§13: "validada na inicialização"). */
export async function checkAllLicenses(db: Db, log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void }) {
  const orgs = await db.execute<{ id: string } & Record<string, unknown>>(sql`select sweep_org_ids() as id`);
  for (const { id } of orgs.rows) {
    const s = await withTx(db, { orgId: id }, licenseStatusTx);
    const info = { orgId: id, state: s.state, validUntil: s.validUntil, maxActiveUsers: s.maxActiveUsers, activeUsers: s.activeUsers };
    if (s.readOnly || s.tampered) log.warn({ ...info, tampered: s.tampered }, "Licença inválida: organização em somente leitura (INS-02)");
    else log.info(info, "Licença conferida");
  }
}
