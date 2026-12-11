import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { ApiError } from "../lib/api";
import { RESTORED_FLAG, useBackups, useCreateBackup, useRestoreBackup, useSaveRetention, type BackupInfo } from "../lib/license";
import { asRuleError, fmtNum } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { Dialog } from "../components/Dialog";
import { TextField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

function fmtWhen(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function BackupsPage() {
  const list = useBackups();
  const create = useCreateBackup();
  const saveRet = useSaveRetention();
  const restore = useRestoreBackup();
  const toast = useToast();
  const qc = useQueryClient();
  const [days, setDays] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [target, setTarget] = useState<BackupInfo | null>(null);
  const [typed, setTyped] = useState("");
  const [restoreError, setRestoreError] = useState<RuleErrorBody | null>(null);

  useEffect(() => {
    if (list.data) setDays(String(list.data.settings.retentionDays));
  }, [list.data]);

  async function makeBackup() {
    setError(null);
    try {
      await create.mutateAsync();
      toast(t.backups.created);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  async function saveRetention(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await saveRet.mutateAsync(Number(days));
      toast(t.backups.retentionSaved);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  function goLogin() {
    try {
      sessionStorage.setItem(RESTORED_FLAG, "1");
    } catch {
      /* sem sessionStorage: segue sem o aviso */
    }
    // Recarga completa: limpa cache e sessão; o servidor já derrubou todas as sessões.
    window.location.assign("/entrar");
  }

  async function doRestore() {
    if (!target) return;
    setRestoreError(null);
    try {
      await restore.mutateAsync({ name: target.name, confirm: typed });
      qc.clear();
      goLogin();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        goLogin();
        return;
      }
      setRestoreError(asRuleError(err));
    }
  }

  function closeDialog() {
    if (restore.isPending) return;
    setTarget(null);
    setTyped("");
    setRestoreError(null);
  }

  const data = list.data;
  const th = "text-left text-label text-text-muted font-medium px-4 py-2.5 border-b border-border";
  const td = "px-4 py-3 border-b border-border";
  return (
    <>
      <PageHeader
        title={t.backups.title}
        subtitle={t.backups.subtitle}
        actions={
          <Button variant="primary" onClick={makeBackup} disabled={create.isPending || !data} data-testid="backup-create">
            {create.isPending ? t.backups.creating : t.backups.createNow}
          </Button>
        }
      />
      {list.error && <BlockedPanel error={asRuleError(list.error)} />}
      {error && <BlockedPanel error={error} />}
      {data && (
        <>
          <form onSubmit={saveRetention} className="bg-surface border border-border rounded-lg px-5 py-5 flex flex-col gap-3 max-w-[560px]">
            <h2 className="m-0 text-subtitle">{t.backups.retentionTitle}</h2>
            <div className="flex items-end gap-3">
              <TextField
                label={t.backups.retentionLabel}
                type="number"
                min={1}
                max={365}
                inputMode="numeric"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="[&_input]:num [&_input]:w-32"
                data-testid="retention-days"
              />
              <Button type="submit" disabled={saveRet.isPending || !days} data-testid="retention-save">
                {t.common.save}
              </Button>
            </div>
            <p className="m-0 text-text-muted">{t.backups.retentionHelp}</p>
          </form>
          <div className="bg-surface border border-border rounded-lg overflow-x-auto">
            <table className="w-full border-collapse" data-testid="backups-table">
              <thead>
                <tr>
                  <th className={th}>{t.backups.when}</th>
                  <th className={th}>{t.backups.kind}</th>
                  <th className={`${th} text-right`}>{t.backups.size}</th>
                  <th className={`${th} text-right`}>{t.backups.attachments}</th>
                  <th className={th}>{t.backups.version}</th>
                  <th className={th}>{t.backups.by}</th>
                  <th className={th}><span className="sr-only">{t.backups.actions}</span></th>
                </tr>
              </thead>
              <tbody>
                {data.backups.length === 0 && (
                  <tr>
                    <td colSpan={6} className={`${td} text-text-muted`}>{t.backups.empty}</td>
                  </tr>
                )}
                {data.backups.map((b) => (
                  <tr key={b.name} data-testid="backup-row" data-name={b.name}>
                    <td className={`${td} num`}>{fmtWhen(b.createdAt)}</td>
                    <td className={td}>{t.backups.kinds[b.kind] ?? b.kind}</td>
                    <td className={`${td} num text-right`}>{fmtNum(b.sizeBytes / (1024 * 1024))} MB</td>
                    <td className={`${td} num text-right`}>{b.attachments ?? "—"}</td>
                    <td className={`${td} num`}>{b.appVersion}</td>
                    <td className={td}>{b.createdBy ?? "—"}</td>
                    <td className={`${td} text-right`}>
                      <Button size="sm" variant="danger" onClick={() => setTarget(b)} data-testid="backup-restore">
                        {t.backups.restore}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Dialog open={!!target} onClose={closeDialog} title={t.backups.dialogTitle} width={520}>
        {target && (
          <>
            <ul className="m-0 pl-5 flex flex-col gap-1.5 text-text-muted">
              {t.backups.dialogBody.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="flex flex-col gap-1.5">
              <span className="text-label">Arquivo</span>
              <code className="num bg-surface-muted rounded-md px-3 py-2 break-all" data-testid="restore-file-name">{target.name}</code>
            </div>
            <TextField
              label={t.backups.confirmLabel}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={restore.isPending}
              className="[&_input]:num"
              data-testid="restore-confirm"
            />
            {restoreError && <BlockedPanel error={restoreError} />}
            {restore.isPending && (
              <p role="status" className="m-0 text-text-muted" data-testid="restore-progress">
                {t.backups.restoring}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button onClick={closeDialog} disabled={restore.isPending}>
                {t.common.cancel}
              </Button>
              <Button variant="danger" onClick={doRestore} disabled={typed !== target.name || restore.isPending} data-testid="restore-submit">
                {t.backups.confirmRestore}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
