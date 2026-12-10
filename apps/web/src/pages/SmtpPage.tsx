import { useEffect, useState } from "react";
import type { RuleErrorBody } from "@sprezza/shared";
import { PageHeader } from "../layout/AppLayout";
import { useSaveSmtp, useSmtp, useTestSmtp, type SmtpInput } from "../lib/notifications";
import { asRuleError } from "../lib/format";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { StatusPill } from "../components/StatusPill";
import { TextField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

export function SmtpPage() {
  const smtp = useSmtp();
  const save = useSaveSmtp();
  const test = useTestSmtp();
  const toast = useToast();
  const [form, setForm] = useState({ host: "", port: "587", secure: false, username: "", password: "", fromAddress: "" });
  const [removePw, setRemovePw] = useState(false);
  const [to, setTo] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [testError, setTestError] = useState<RuleErrorBody | null>(null);

  useEffect(() => {
    const d = smtp.data;
    if (d) setForm({ host: d.host ?? "", port: String(d.port || 587), secure: d.secure, username: d.username ?? "", password: "", fromAddress: d.fromAddress ?? "" });
  }, [smtp.data]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const body: SmtpInput = { host: form.host, port: Number(form.port), secure: form.secure, fromAddress: form.fromAddress };
    if (form.username) body.username = form.username;
    if (removePw) body.password = "";
    else if (form.password) body.password = form.password;
    try {
      await save.mutateAsync(body);
      setForm((f) => ({ ...f, password: "" }));
      setRemovePw(false);
      toast(t.smtp.saved);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  async function sendTest(e: React.FormEvent) {
    e.preventDefault();
    setTestError(null);
    try {
      await test.mutateAsync(to);
      toast(t.smtp.testSent);
    } catch (err) {
      setTestError(asRuleError(err));
    }
  }

  const d = smtp.data;
  return (
    <>
      <PageHeader title={t.smtp.title} subtitle={t.smtp.subtitle} actions={d && <StatusPill tone={d.configured ? "good" : "neutral"}>{d.configured ? t.smtp.configured : t.smtp.notConfigured}</StatusPill>} />
      {smtp.error && <BlockedPanel error={asRuleError(smtp.error)} />}
      <form onSubmit={submit} className="bg-surface border border-border rounded-lg px-5 py-5 flex flex-col gap-4 max-w-[560px]">
        <TextField label={t.smtp.host} required value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} />
        <TextField
          label={t.smtp.port}
          required
          type="number"
          min={1}
          max={65535}
          inputMode="numeric"
          value={form.port}
          onChange={(e) => setForm({ ...form, port: e.target.value })}
          className="[&_input]:num [&_input]:w-28"
        />
        <label className="flex items-center gap-2 text-label cursor-pointer">
          <input type="checkbox" className="size-4 accent-accent" checked={form.secure} onChange={(e) => setForm({ ...form, secure: e.target.checked })} />
          {t.smtp.secure}
        </label>
        <TextField label={t.smtp.username} autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <div className="flex flex-col gap-2">
          <TextField
            label={t.smtp.password}
            type="password"
            autoComplete="new-password"
            hint={t.smtp.passwordHint}
            value={form.password}
            disabled={removePw}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          <div className="flex items-center gap-3 text-label">
            <span className="text-text-muted">{d?.hasPassword && !removePw ? t.smtp.passwordKept : t.smtp.passwordNone}</span>
            {d?.hasPassword && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="size-4 accent-accent" checked={removePw} onChange={(e) => setRemovePw(e.target.checked)} />
                {t.smtp.passwordRemove}
              </label>
            )}
          </div>
        </div>
        <TextField label={t.smtp.fromAddress} required type="email" value={form.fromAddress} onChange={(e) => setForm({ ...form, fromAddress: e.target.value })} />
        {error && <BlockedPanel error={error} />}
        <div>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {t.smtp.save}
          </Button>
        </div>
      </form>
      <form onSubmit={sendTest} className="bg-surface border border-border rounded-lg px-5 py-5 flex flex-col gap-4 max-w-[560px]">
        <h2 className="m-0 text-subtitle">{t.smtp.testTitle}</h2>
        <TextField label={t.smtp.testTo} required type="email" value={to} onChange={(e) => setTo(e.target.value)} />
        {testError && <BlockedPanel error={testError} />}
        <div>
          <Button type="submit" disabled={test.isPending || !to}>
            {t.smtp.testSend}
          </Button>
        </div>
      </form>
    </>
  );
}
