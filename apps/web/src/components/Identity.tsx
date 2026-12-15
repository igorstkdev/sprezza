// Pedido do Igor (14/12/2026): foto do usuário e marca do ambiente no menu.
import { useState } from "react";
import { initials } from "./brand";
import { avatarUrl, companyLogoUrl, orgLogoUrl, useBranding } from "../lib/workspace";
import { t } from "../i18n/pt-BR";

const SIZES = { sm: "size-7 text-caption", md: "size-9 text-label", lg: "size-24 text-page-title" } as const;

/** Foto da pessoa, ou as iniciais sobre o esmeralda da marca. */
export function Avatar({
  name,
  userId,
  hasAvatar,
  version,
  size = "md",
  ring = false,
}: {
  name: string;
  userId?: string | null;
  hasAvatar?: boolean;
  version?: string;
  size?: keyof typeof SIZES;
  ring?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const cls = `${SIZES[size]} shrink-0 rounded-full overflow-hidden ${ring ? "ring-2 ring-brand ring-offset-2 ring-offset-surface-sidebar" : ""}`;
  if (userId && hasAvatar && !broken) {
    return <img src={avatarUrl(userId, version ?? "0")} alt="" className={`${cls} object-cover bg-surface-muted`} onError={() => setBroken(true)} />;
  }
  return (
    <span className={`${cls} grid place-items-center bg-brand text-brand-ink font-bold`} aria-hidden>
      {initials(name)}
    </span>
  );
}

/**
 * Marca no topo do menu. Modo Pessoal: só o Sprezza. Modo Colab: a logo da empresa
 * da pessoa (ou da organização) divide o espaço com a do Sprezza, separadas por um traço,
 * como "empresa | produto".
 */
export function BrandBlock() {
  const b = useBranding().data;
  const colab = b?.mode === "colab";
  const company = b?.company ?? null;
  const logo = company?.hasLogo ? companyLogoUrl(company) : b?.hasLogo ? orgLogoUrl(b) : null;
  const label = company?.name ?? b?.name ?? "";
  if (!colab) {
    return <img src="/brand/sprezza-logo-negativo.svg" alt="Sprezza" className="h-14 w-auto -ml-4" />;
  }
  return (
    <div className="flex items-center gap-3 min-w-0" title={label}>
      {logo ? (
        <img src={logo} alt={label} className="h-9 max-w-[96px] w-auto object-contain" />
      ) : (
        <span className="max-w-[96px] text-label font-bold leading-tight text-on-ink line-clamp-2">{label}</span>
      )}
      <span className="h-8 w-px bg-on-ink/25" aria-hidden />
      <img src="/brand/sprezza-logo-negativo.svg" alt={t.app.name} className="h-10 w-auto -ml-2.5" />
    </div>
  );
}
