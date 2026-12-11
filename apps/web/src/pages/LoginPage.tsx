import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import type { RuleErrorBody } from "@sprezza/shared";
import { api, ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { Button } from "../components/Button";
import { TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { RESTORED_FLAG } from "../lib/license";
import { t } from "../i18n/pt-BR";

export function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const [restored] = useState(() => {
    try {
      const v = sessionStorage.getItem(RESTORED_FLAG) === "1";
      sessionStorage.removeItem(RESTORED_FLAG);
      return v;
    } catch {
      return false;
    }
  });
  const { refresh } = useSession();
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/api/auth/login", { username, password });
      await refresh();
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.body : { code: "AUTH", message: t.common.error, missing: [] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-full grid place-items-center px-6 py-12">
      <div className="w-full max-w-[400px] flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          <div className="text-[40px] leading-[44px] font-semibold tracking-[-0.03em]">{t.app.name}</div>
          <p className="m-0 text-text-muted">{t.login.subtitle}</p>
        </div>
        <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-8 flex flex-col gap-5">
          <h1 className="m-0 text-card-title">{t.login.title}</h1>
          <TextField label={t.login.username} autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
          <TextField label={t.login.password} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {restored && (
            <p role="status" className="m-0 text-good font-medium" data-testid="restored-notice">
              {t.login.restored}
            </p>
          )}
          {error && <BlockedPanel error={error} />}
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? t.login.submitting : t.login.submit}
          </Button>
        </form>
      </div>
    </div>
  );
}
