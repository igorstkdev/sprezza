// Empresas do grupo (pedido do Igor, 14/12/2026; estrutura aprovada: empresas dentro do grupo).
// Uma instalação é o grupo. Pessoas, projetos e quadros podem pertencer a uma empresa.
//   GRP-01  PMO de empresa só vê e gerencia projetos/quadros em que a empresa dele é líder ou participante
//   GRP-02  só o PMO do grupo (ou o Proprietário) cadastra empresas e define líder e participantes
//   GRP-03  PMO de empresa cria projetos e quadros só na própria empresa
//   GRP-05  empresa com projeto ou quadro ativo não é arquivada
import { sql } from "drizzle-orm";
import type { CompanyInput, CompanyUpdate, ProjectCompaniesInput } from "@sprezza/shared";
import { withTx, type Db, type Tx } from "../db/client.js";
import { assertCan, dbCtx, isGroupPmo, isPmo, type AuthCtx } from "../lib/auth-context.js";
import { RuleError, notFound } from "../lib/errors.js";
import { checkLogo, decodeImage, LOGO_MAX_BYTES, type DecodedImage } from "../lib/image.js";

type Row = Record<string, unknown>;

export interface CompanyDto {
  id: string;
  name: string;
  shortName: string;
  hasLogo: boolean;
  logoVersion: string;
  activeProjects: number;
  activeBoards: number;
  people: number;
}

const COLUMNS = sql`c.id, c.name, c.short_name as "shortName", c.logo is not null as "hasLogo",
  extract(epoch from c.updated_at)::bigint::text as "logoVersion",
  (select count(*)::int from project p where p.archived_at is null and p.status = 'active'
     and (p.company_id = c.id or exists (select 1 from project_company pc
          where pc.project_id = p.id and pc.company_id = c.id and pc.archived_at is null))) as "activeProjects",
  (select count(*)::int from ops_board b where b.archived_at is null and b.company_id = c.id) as "activeBoards",
  (select count(*)::int from person pe where pe.archived_at is null and pe.company_id = c.id) as people`;

/** GRP-02: cadastro de empresas e vínculo de projetos é do PMO do grupo. */
function assertGroupManager(auth: AuthCtx, what: string): void {
  assertCan(auth, "manageCompanies", "GRP-02");
  if (!isGroupPmo(auth)) {
    throw new RuleError(403, "GRP-02", `Só o PMO do grupo ${what}.`, ["Ser PMO do grupo ou Proprietário"]);
  }
}

/** Qualquer usuário vê as empresas do grupo (nome e logo aparecem em projetos e no menu). */
export function listCompanies(db: Db, auth: AuthCtx): Promise<CompanyDto[]> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<CompanyDto & Row>(
      sql`select ${COLUMNS} from company c where c.archived_at is null order by c.short_name`,
    );
    return r.rows;
  });
}

async function getCompany(tx: Tx, id: string): Promise<CompanyDto> {
  const r = await tx.execute<CompanyDto & Row>(sql`select ${COLUMNS} from company c where c.id = ${id} and c.archived_at is null`);
  if (!r.rows[0]) throw notFound("Empresa");
  return r.rows[0];
}

function duplicate(e: unknown): never {
  if ((e as { code?: string; cause?: { code?: string } }).code === "23505" || (e as { cause?: { code?: string } }).cause?.code === "23505") {
    throw new RuleError(409, "VALIDATION", "Já existe uma empresa com essa sigla.", ["Sigla diferente das outras empresas"]);
  }
  throw e;
}

export function createCompany(db: Db, auth: AuthCtx, input: CompanyInput): Promise<CompanyDto> {
  assertGroupManager(auth, "cadastra empresas");
  const logo = checkLogo(input.logo);
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx
      .execute<{ id: string } & Row>(
        sql`insert into company (name, short_name, logo) values (${input.name}, ${input.shortName}, ${logo}) returning id`,
      )
      .catch(duplicate);
    return getCompany(tx, r.rows[0]!.id);
  });
}

export function updateCompany(db: Db, auth: AuthCtx, id: string, input: CompanyUpdate): Promise<CompanyDto> {
  assertGroupManager(auth, "altera empresas");
  const logo = input.logo === undefined ? undefined : checkLogo(input.logo);
  return withTx(db, dbCtx(auth), async (tx) => {
    await getCompany(tx, id);
    const set: ReturnType<typeof sql>[] = [];
    if (input.name !== undefined) set.push(sql`name = ${input.name}`);
    if (input.shortName !== undefined) set.push(sql`short_name = ${input.shortName}`);
    if (logo !== undefined) set.push(sql`logo = ${logo}`);
    if (set.length) await tx.execute(sql`update company set ${sql.join(set, sql`, `)} where id = ${id}`).catch(duplicate);
    return getCompany(tx, id);
  });
}

/** GRP-05: empresa com projeto ou quadro ativo não é arquivada (NUC-08: arquivar, nunca apagar). */
export function archiveCompany(db: Db, auth: AuthCtx, id: string): Promise<void> {
  assertGroupManager(auth, "arquiva empresas");
  return withTx(db, dbCtx(auth), async (tx) => {
    const c = await getCompany(tx, id);
    if (c.activeProjects > 0 || c.activeBoards > 0) {
      const missing: string[] = [];
      if (c.activeProjects) missing.push(`Encerrar ou passar para outra empresa ${c.activeProjects} projeto(s) ativo(s)`);
      if (c.activeBoards) missing.push(`Arquivar ou passar para outra empresa ${c.activeBoards} quadro(s)`);
      throw new RuleError(409, "GRP-05", "Esta empresa ainda tem projetos ou quadros ativos.", missing);
    }
    await tx.execute(sql`update person set company_id = null where company_id = ${id}`);
    await tx.execute(sql`update app_user set company_scope_id = null where company_scope_id = ${id}`);
    await tx.execute(sql`update company set archived_at = now() where id = ${id}`);
  });
}

export function companyLogo(db: Db, auth: AuthCtx, id: string): Promise<DecodedImage | null> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<{ logo: string | null } & Row>(sql`select logo from company where id = ${id}`);
    const logo = r.rows[0]?.logo;
    return logo ? decodeImage(logo, { code: "CFG-02", maxBytes: LOGO_MAX_BYTES, allowSvg: true, what: "Logo" }) : null;
  });
}

async function assertActiveCompany(tx: Tx, id: string): Promise<void> {
  const r = await tx.execute(sql`select 1 from company where id = ${id} and archived_at is null`);
  if (!r.rowCount) throw new RuleError(422, "VALIDATION", "Empresa inexistente ou arquivada.", ["Empresa ativa do grupo"]);
}

/**
 * Empresa de um projeto ou quadro novo (GRP-03): o PMO de empresa cria só na dele;
 * PMO do grupo e Proprietário escolhem (ou deixam do grupo); os demais criam na
 * empresa da própria pessoa.
 */
export async function leadCompanyFor(tx: Tx, auth: AuthCtx, requested: string | null | undefined): Promise<string | null> {
  if (isPmo(auth) && auth.companyScope) {
    if (requested && requested !== auth.companyScope) {
      throw new RuleError(403, "GRP-03", "O PMO de empresa cria só na própria empresa.", ["Escolher a sua empresa"]);
    }
    return auth.companyScope;
  }
  if (isGroupPmo(auth)) {
    if (requested) await assertActiveCompany(tx, requested);
    return requested ?? null;
  }
  const r = await tx.execute<{ company_id: string | null } & Row>(
    sql`select company_id from person where id = ${auth.personId}`,
  );
  const own = r.rows[0]?.company_id ?? null;
  if (requested && requested !== own) {
    throw new RuleError(403, "GRP-03", "Você cria projetos e quadros só na sua empresa.", ["Escolher a sua empresa"]);
  }
  return own;
}

export async function setLeadCompany(tx: Tx, auth: AuthCtx, projectId: string, requested: string | null | undefined): Promise<void> {
  const lead = await leadCompanyFor(tx, auth, requested);
  if (lead) await tx.execute(sql`update project set company_id = ${lead} where id = ${projectId}`);
}

/** GRP-02: empresa líder e participantes do projeto, pelo PMO do grupo. */
export function setProjectCompanies(db: Db, auth: AuthCtx, projectId: string, input: ProjectCompaniesInput): Promise<void> {
  assertGroupManager(auth, "define as empresas de um projeto");
  return withTx(db, dbCtx(auth), async (tx) => {
    const p = await tx.execute(sql`select 1 from project where id = ${projectId} and archived_at is null for update`);
    if (!p.rowCount) throw notFound("Projeto");
    const participants = [...new Set(input.participantIds)].filter((c) => c !== input.companyId);
    if (participants.length && !input.companyId) {
      throw new RuleError(422, "GRP-02", "Projeto com empresas participantes precisa de uma empresa líder.", ["Empresa líder"]);
    }
    for (const c of [input.companyId, ...participants]) if (c) await assertActiveCompany(tx, c);
    await tx.execute(sql`update project set company_id = ${input.companyId} where id = ${projectId}`);
    await tx.execute(
      sql`update project_company set archived_at = now()
          where project_id = ${projectId} and archived_at is null
            and not (company_id = any(${`{${participants.join(",")}}`}::uuid[]))`,
    );
    for (const c of participants) {
      await tx.execute(
        sql`insert into project_company (project_id, company_id)
            select ${projectId}, ${c}
            where not exists (select 1 from project_company where project_id = ${projectId} and company_id = ${c} and archived_at is null)`,
      );
    }
  });
}
