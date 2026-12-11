import { Link } from "react-router";
import { TriangleAlert, OctagonAlert } from "lucide-react";
import { useLicenseBanner } from "../lib/license";
import { fmtDate } from "../lib/format";
import { useSession } from "../lib/session";
import { t } from "../i18n/pt-BR";

/** Faixa global da licença. Só mostra o que o servidor devolve; sem regra aqui. */
export function LicenseBanner() {
  const q = useLicenseBanner();
  const { can } = useSession();
  const b = q.data;
  if (!b || b.state === "valid") return null;
  const critical = b.readOnly;
  if (!critical && b.state !== "expiring") return null;
  const text = critical
    ? b.validUntil
      ? t.licenseBanner.readOnlyExpired(fmtDate(b.validUntil))
      : t.licenseBanner.readOnlyMissing
    : t.licenseBanner.expiring(b.daysLeft ?? 0, fmtDate(b.validUntil));
  const Icon = critical ? OctagonAlert : TriangleAlert;
  const tone = critical ? "bg-critical-soft border-critical text-critical" : "bg-warn-soft border-warn text-warn";
  const canManage = can("manageLicense");
  return (
    <div role={critical ? "alert" : "status"} data-testid="license-banner" data-state={b.state} className={`border rounded-lg px-4.5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1 ${tone}`}>
      <Icon size={16} strokeWidth={1.5} aria-hidden />
      <span className="font-semibold">{text}</span>
      {critical && <span className="text-text">{t.licenseBanner.admin}</span>}
      {canManage && (
        <Link to="/licenca" className="text-text underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-accent">
          {t.licenseBanner.link}
        </Link>
      )}
    </div>
  );
}
