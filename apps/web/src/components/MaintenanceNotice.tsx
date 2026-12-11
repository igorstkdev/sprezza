import { useEffect, useState } from "react";
import { MAINTENANCE_EVENT } from "../lib/api";
import { t } from "../i18n/pt-BR";

/** Aviso fixo quando qualquer chamada recebe 503 INS-05 (restauração em andamento). */
export function MaintenanceNotice() {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const on = () => setAt(Date.now());
    window.addEventListener(MAINTENANCE_EVENT, on);
    return () => window.removeEventListener(MAINTENANCE_EVENT, on);
  }, []);
  useEffect(() => {
    if (at === null) return;
    const id = setTimeout(() => setAt(null), 20_000);
    return () => clearTimeout(id);
  }, [at]);
  if (at === null) return null;
  return (
    <div role="alert" data-testid="maintenance-notice" className="fixed top-0 inset-x-0 z-50 bg-critical-soft border-b border-critical text-critical font-semibold px-6 py-3 text-center">
      {t.maintenance.restoring}
    </div>
  );
}
