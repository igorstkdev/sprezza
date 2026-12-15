// Configuração do ambiente (pedido do Igor, 14/12/2026): nome, modo Pessoal/Colab e logo.
// Fica em organization.settings (jsonb). CFG-01: só Administrador ou Proprietário altera.
// Decisão do Igor: o modo muda só a marca — no Colab a logo da organização (ou da
// empresa da pessoa) divide o menu com a do Sprezza; as funções são as mesmas.
import { sql } from "drizzle-orm";
import type { AppMode, OrgSettingsInput } from "@sprezza/shared";
import { withTx, type Db } from "../db/client.js";
import { assertCan, dbCtx, type AuthCtx } from "../lib/auth-context.js";
import { checkLogo, decodeImage, LOGO_MAX_BYTES, type DecodedImage } from "../lib/image.js";

type Row = Record<string, unknown>;

export interface OrgSettingsDto {
  name: string;
  mode: AppMode;
  hasLogo: boolean;
  logoVersion: string;
}

/** Marca que o menu mostra para quem está logado. */
export interface BrandingDto extends OrgSettingsDto {
  /** Empresa da pessoa logada (grupo com várias empresas). */
  company: { id: string; name: string; shortName: string; hasLogo: boolean; logoVersion: string } | null;
  /** Há empresas cadastradas no grupo. */
  hasCompanies: boolean;
}

const SETTINGS = sql`o.name, coalesce(o.settings ->> 'mode', 'personal') as mode,
  (o.settings ->> 'logo') is not null as "hasLogo", extract(epoch from o.updated_at)::bigint::text as "logoVersion"`;

export function getSettings(db: Db, auth: AuthCtx): Promise<OrgSettingsDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<OrgSettingsDto & Row>(sql`select ${SETTINGS} from organization o where o.id = ${auth.orgId}`);
    return r.rows[0]!;
  });
}

export function updateSettings(db: Db, auth: AuthCtx, input: OrgSettingsInput): Promise<OrgSettingsDto> {
  assertCan(auth, "manageSettings", "CFG-01");
  const logo = input.logo === undefined ? undefined : checkLogo(input.logo);
  return withTx(db, dbCtx(auth), async (tx) => {
    const patch: Record<string, unknown> = {};
    if (input.mode !== undefined) patch.mode = input.mode;
    if (logo !== undefined) patch.logo = logo;
    await tx.execute(
      sql`update organization set
            name = coalesce(${input.name ?? null}, name),
            settings = (settings || ${JSON.stringify(patch)}::jsonb) - (case when ${logo === null} then 'logo' else '' end),
            updated_at = now()
          where id = ${auth.orgId}`,
    );
    const r = await tx.execute<OrgSettingsDto & Row>(sql`select ${SETTINGS} from organization o where o.id = ${auth.orgId}`);
    return r.rows[0]!;
  });
}

export function getBranding(db: Db, auth: AuthCtx): Promise<BrandingDto> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<BrandingDto & Row>(
      sql`select ${SETTINGS},
            (select json_build_object('id', c.id, 'name', c.name, 'shortName', c.short_name, 'hasLogo', c.logo is not null,
                    'logoVersion', extract(epoch from c.updated_at)::bigint::text)
               from person pe join company c on c.id = pe.company_id and c.archived_at is null
              where pe.id = ${auth.personId}) as company,
            exists (select 1 from company c where c.archived_at is null) as "hasCompanies"
          from organization o where o.id = ${auth.orgId}`,
    );
    return r.rows[0]!;
  });
}

export function orgLogo(db: Db, auth: AuthCtx): Promise<DecodedImage | null> {
  return withTx(db, dbCtx(auth), async (tx) => {
    const r = await tx.execute<{ logo: string | null } & Row>(sql`select settings ->> 'logo' as logo from organization where id = ${auth.orgId}`);
    const logo = r.rows[0]?.logo;
    return logo ? decodeImage(logo, { code: "CFG-02", maxBytes: LOGO_MAX_BYTES, allowSvg: true, what: "Logo" }) : null;
  });
}
