import { useState } from "react";
import { Link } from "react-router";
import { NOTIFICATION_CHANNELS, NOTIFICATION_CHANNEL_LABELS, NOTIFICATION_KINDS, NOTIFICATION_KIND_LABELS, type RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { useNotificationPrefs, useSetNotificationPref } from "../lib/notifications";
import { asRuleError } from "../lib/format";
import { BlockedPanel } from "../components/BlockedPanel";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

export function NotificationPrefsPage() {
  const prefs = useNotificationPrefs();
  const set = useSetNotificationPref();
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const find = (kind: string, channel: string) => prefs.data?.find((p) => p.kind === kind && p.channel === channel);

  return (
    <>
      <Link to="/notificacoes" className="text-label text-text-muted hover:text-text w-fit">
        {t.notif.prefsBack}
      </Link>
      <PageHeader title={t.notif.prefsTitle} subtitle={t.notif.prefsSubtitle} />
      {prefs.error && <BlockedPanel error={asRuleError(prefs.error)} />}
      {error && <BlockedPanel error={error} />}
      {prefs.data && (
        <div className="bg-surface border border-border rounded-lg overflow-hidden">
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th className="text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border">{t.notif.prefsKind}</th>
                {NOTIFICATION_CHANNELS.map((c) => (
                  <th key={c} className="text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border w-40">
                    {NOTIFICATION_CHANNEL_LABELS[c]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {NOTIFICATION_KINDS.map((k) => (
                <tr key={k} className="group">
                  <th scope="row" className="text-left font-normal px-3 py-2.5 border-b border-border group-last:border-b-0">
                    {NOTIFICATION_KIND_LABELS[k]}
                  </th>
                  {NOTIFICATION_CHANNELS.map((c) => {
                    const p = find(k, c);
                    return (
                      <td key={c} className="px-3 py-2.5 border-b border-border group-last:border-b-0">
                        {!p ? null : p.locked ? (
                          <span className="flex flex-col">
                            <span className="text-label font-medium">{t.notif.prefsAlways}</span>
                            <span className="text-caption text-text-muted">{t.notif.prefsLockedHint}</span>
                          </span>
                        ) : (
                          <input
                            type="checkbox"
                            aria-label={t.notif.prefsCheckbox(NOTIFICATION_KIND_LABELS[k], NOTIFICATION_CHANNEL_LABELS[c])}
                            checked={p.enabled}
                            disabled={set.isPending}
                            onChange={async (e) => {
                              setError(null);
                              try {
                                await set.mutateAsync({ kind: k, channel: c, enabled: e.target.checked });
                                toast(t.notif.prefsSaved);
                              } catch (err) {
                                setError(asRuleError(err));
                              }
                            }}
                            className="size-4 accent-accent cursor-pointer"
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
