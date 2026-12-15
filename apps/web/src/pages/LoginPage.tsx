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
      const r = await api<{ user: { homePage?: string | null } }>("POST", "/api/auth/login", { username, password });
      await refresh();
      // USR-09: cada um escolhe onde o Sprezza abre.
      navigate(r.user.homePage ?? "/");
    } catch (err) {
      setError(err instanceof ApiError ? err.body : { code: "AUTH", message: t.common.error, missing: [] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-full grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] bg-surface">
      <BrandPanel />
      <div className="grid place-items-center px-6 py-12">
        <div className="w-full max-w-[380px] flex flex-col gap-8">
          <img src="/brand/sprezza-logo-horizontal.svg" alt="Sprezza" className="h-12 w-auto self-start -ml-3 lg:hidden" />
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-[32px] leading-[38px] font-bold tracking-[-0.03em]">{t.login.title}</h1>
            <p className="m-0 text-text-muted">{t.login.subtitle}</p>
          </div>
          <form onSubmit={submit} className="flex flex-col gap-5">
            <TextField label={t.login.username} autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
            <TextField label={t.login.password} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            {restored && (
              <p role="status" className="m-0 text-good font-medium" data-testid="restored-notice">
                {t.login.restored}
              </p>
            )}
            {error && <BlockedPanel error={error} />}
            <Button variant="primary" type="submit" disabled={busy} className="h-11">
              {busy ? t.login.submitting : t.login.submit}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}

/**
 * Lado da marca: o traço da logo vira um cronograma. Barras em pílula ligadas por curvas,
 * como tarefas com dependência; é o único movimento da tela (respeita reduced-motion).
 */
function BrandPanel() {
  const bars = [
    { x: 40, y: 40, w: 220, c: "#FFFFFF" },
    { x: 150, y: 120, w: 260, c: "var(--brand)" },
    { x: 330, y: 200, w: 170, c: "#FFFFFF" },
    { x: 240, y: 280, w: 230, c: "#FFFFFF" },
    { x: 420, y: 360, w: 150, c: "var(--brand)" },
  ];
  return (
    <aside className="hidden lg:flex relative overflow-hidden bg-brand-ink text-on-ink flex-col justify-between p-12">
      <img src="/brand/sprezza-logo-negativo.svg" alt="Sprezza" className="h-12 w-auto self-start -ml-4" />
      <svg viewBox="0 0 620 420" className="w-full max-w-[620px] my-10" aria-hidden>
        {bars.slice(1).map((b, i) => {
          const a = bars[i]!;
          const x1 = a.x + a.w;
          const y1 = a.y + 14;
          return (
            <path
              key={`l${i}`}
              d={`M ${x1 - 14} ${y1} C ${x1 + 40} ${y1}, ${b.x - 40} ${b.y + 14}, ${b.x + 14} ${b.y + 14}`}
              fill="none"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="3"
              strokeLinecap="round"
              className="sz-draw"
              style={{ animationDelay: `${300 + i * 180}ms` }}
            />
          );
        })}
        {bars.map((b, i) => (
          <rect
            key={i}
            x={b.x}
            y={b.y}
            width={b.w}
            height={28}
            rx={14}
            fill={b.c}
            className="sz-grow"
            style={{ animationDelay: `${i * 180}ms`, transformOrigin: `${b.x}px ${b.y}px` }}
          />
        ))}
      </svg>
      <div className="flex flex-col gap-5 max-w-[46ch]">
        <p className="m-0 text-[30px] leading-[38px] font-bold tracking-[-0.025em]">{t.ui.login.tagline}</p>
        <ul className="m-0 p-0 list-none flex flex-col gap-2.5 text-on-ink/75">
          {t.ui.login.points.map((x) => (
            <li key={x} className="flex items-center gap-3">
              <span className="w-5 h-2 rounded-pill bg-brand shrink-0" aria-hidden />
              {x}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
