import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { PASSWORD_MIN_LENGTH, type RuleErrorBody } from "@sprezza/shared";
import { api, ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { Button } from "../components/Button";
import { TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { LicenseBanner } from "../components/LicenseBanner";
import { t } from "../i18n/pt-BR";

export function ChangePasswordPage() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const { refresh } = useSession();
  const navigate = useNavigate();
  const mismatch = confirm.length > 0 && confirm !== next;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mismatch) return;
    setError(null);
    try {
      await api("POST", "/api/auth/change-password", { currentPassword: current, newPassword: next });
      await refresh();
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.body : { code: "AUTH", message: t.common.error, missing: [] });
    }
  }

  return (
    <div className="min-h-full flex flex-col items-center justify-center gap-4 px-6 py-12">
      <img src="/brand/sprezza-logo-horizontal.svg" alt="Sprezza" className="h-12 w-auto" />
      <div className="w-full max-w-[420px]">
        <LicenseBanner />
      </div>
      <form onSubmit={submit} noValidate className="w-full max-w-[420px] bg-surface border border-border rounded-lg p-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-subtitle">{t.changePassword.title}</h1>
          <p className="m-0 text-text-muted">{t.changePassword.subtitle}</p>
        </div>
        <TextField label={t.changePassword.current} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <TextField label={t.changePassword.next} type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} hint={t.changePassword.hint} value={next} onChange={(e) => setNext(e.target.value)} required />
        <TextField label={t.changePassword.confirm} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={mismatch ? t.changePassword.mismatch : null} required />
        {error && <BlockedPanel error={error} />}
        <Button variant="primary" type="submit" disabled={mismatch}>
          {t.changePassword.submit}
        </Button>
      </form>
    </div>
  );
}
