import { useState } from "react";
import type { RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { useInstallLicense, useLicense } from "../lib/license";
import { asRuleError, fmtDate } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { WarningPanel } from "../components/WarningPanel";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

export function LicensePage() {
  const lic = useLicense();
  const install = useInstallLicense();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [warning, setWarning] = useState<string[]>([]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setWarning([]);
    try {
      const res = await install.mutateAsync(await file.text());
      toast(t.license.installed);
      if (res.overLimit) setWarning([t.license.overLimit(res.maxActiveUsers, res.activeUsers)]);
      setFile(null);
      setFileKey((k) => k + 1);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast(t.license.copied);
    } catch {
      /* sem permissão da área de transferência: o código segue visível para copiar à mão */
    }
  }

  const d = lic.data;
  let pill: React.ReactNode = null;
  if (d) {
    if (d.tampered) pill = <StatusPill tone="critical">{t.license.state.tampered}</StatusPill>;
    else if (d.state === "valid") pill = <StatusPill tone="good">{t.license.state.valid}</StatusPill>;
    else if (d.state === "expiring") pill = <StatusPill tone="warn">{t.license.state.expiring(d.daysLeft ?? 0)}</StatusPill>;
    else if (d.state === "expired") pill = <StatusPill tone="critical">{t.license.state.expired}</StatusPill>;
    else pill = <StatusPill tone="critical">{t.license.state.missing}</StatusPill>;
  }
  const card = "bg-surface border border-border rounded-lg px-5 py-5 flex flex-col gap-4 max-w-[560px]";
  return (
    <>
      <PageHeader title={t.license.title} subtitle={t.license.subtitle} actions={<span data-testid="license-state">{pill}</span>} />
      {lic.error && <BlockedPanel error={asRuleError(lic.error)} />}
      {d && (
        <section className={card} aria-label={t.license.title}>
          <dl className="m-0 grid grid-cols-[200px_1fr] gap-x-4 gap-y-3">
            <dt className="text-text-muted">{t.license.org}</dt>
            <dd className="m-0" data-testid="license-org">{d.orgName}</dd>
            <dt className="text-text-muted">{t.license.users}</dt>
            <dd className="m-0 num" data-testid="license-users">{d.activeUsers} / {d.maxActiveUsers}</dd>
            <dt className="text-text-muted">{t.license.validUntil}</dt>
            <dd className="m-0 num" data-testid="license-valid-until">{d.validUntil ? fmtDate(d.validUntil) : "—"}</dd>
            <dt className="text-text-muted">{t.license.issuedAt}</dt>
            <dd className="m-0 num">{d.issuedAt ? fmtDate(d.issuedAt) : "—"}</dd>
          </dl>
        </section>
      )}
      {d && (
        <section className={card}>
          <h2 className="m-0 text-subtitle">{t.license.codeTitle}</h2>
          <div className="flex items-center gap-3">
            <code className="num bg-surface-muted rounded-md px-3 py-2 break-all" data-testid="installation-code">{d.installationCode}</code>
            <Button size="sm" onClick={() => copy(d.installationCode)} data-testid="copy-installation-code">
              {t.license.copy}
            </Button>
          </div>
          <p className="m-0 text-text-muted">{t.license.codeHint}</p>
        </section>
      )}
      <form onSubmit={submit} className={card}>
        <h2 className="m-0 text-subtitle">{t.license.installTitle}</h2>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="license-file" className="text-label">{t.license.file}</label>
          <input
            key={fileKey}
            id="license-file"
            data-testid="license-file"
            type="file"
            accept=".lic"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-body"
          />
        </div>
        {error && <BlockedPanel error={error} />}
        <WarningPanel messages={warning} />
        <div>
          <Button type="submit" variant="primary" disabled={!file || install.isPending} data-testid="license-install">
            {install.isPending ? t.license.installing : t.license.install}
          </Button>
        </div>
      </form>
    </>
  );
}
