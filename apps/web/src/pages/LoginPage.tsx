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
 * Lado da marca (pedido do Igor, 15/12/2026): um cronograma de Gantt se monta uma vez —
 * grade das semanas, barras crescendo em sequência, dependências desenhadas, avanço
 * preenchendo, o marco e a linha de hoje. Sem repetição; respeita reduced-motion.
 */
const GANTT = {
  left: 24,
  top: 44,
  week: 72,
  row: 50,
  weeks: 8,
  rows: [
    { start: 0, len: 2, done: 1, brand: false },
    { start: 1.5, len: 2.5, done: 0.8, brand: true },
    { start: 3.5, len: 1.5, done: 0.6, brand: false },
    { start: 3.5, len: 2.5, done: 0.3, brand: false },
    { start: 5.5, len: 2, done: 0, brand: true },
  ],
  deps: [[0, 1], [1, 2], [1, 3], [3, 4]] as [number, number][],
  today: 4.2,
};

function BrandPanel() {
  const g = GANTT;
  const X = (w: number) => g.left + w * g.week;
  const Y = (r: number) => g.top + r * g.row;
  const barH = 24;
  const width = X(g.weeks) + 24;
  const height = Y(g.rows.length) + 30;
  const barDelay = (i: number) => 500 + i * 260;
  const after = barDelay(g.rows.length - 1) + 600;
  return (
    <aside className="hidden lg:flex relative overflow-hidden bg-brand-ink text-on-ink flex-col justify-between p-12">
      <img src="/brand/sprezza-logo-negativo.svg" alt="Sprezza" className="h-16 w-auto self-start -ml-5" />
      <svg viewBox={`0 0 ${width} ${height}`} className="sz-motion-ok w-full max-w-[640px] my-8" aria-hidden>
        {/* Grade das semanas */}
        {Array.from({ length: g.weeks + 1 }, (_, w) => (
          <line key={`v${w}`} x1={X(w)} x2={X(w)} y1={g.top - 26} y2={height - 8} stroke="rgba(255,255,255,0.08)" strokeWidth="1"
            className="sz-fade" style={{ animationDelay: `${w * 40}ms` }} />
        ))}
        {Array.from({ length: g.weeks }, (_, w) => (
          <text key={`t${w}`} x={X(w) + g.week / 2} y={g.top - 14} textAnchor="middle" fontSize="11" fill="rgba(255,255,255,0.45)"
            fontFamily="var(--sz-font-mono)" className="sz-fade" style={{ animationDelay: `${120 + w * 40}ms` }}>
            S{w + 1}
          </text>
        ))}
        {/* Dependências: do fim de uma barra ao começo da seguinte */}
        {g.deps.map(([a, b], i) => {
          const ra = g.rows[a]!;
          const rb = g.rows[b]!;
          const x1 = X(ra.start + ra.len) - 6;
          const y1 = Y(a) + barH / 2;
          const x2 = X(rb.start) + 6;
          const y2 = Y(b) + barH / 2;
          return (
            <path key={`d${i}`} d={`M ${x1} ${y1} C ${x1 + 34} ${y1}, ${x2 - 34} ${y2}, ${x2} ${y2}`} fill="none"
              stroke="rgba(255,255,255,0.35)" strokeWidth="2" strokeLinecap="round" className="sz-draw"
              style={{ animationDelay: `${barDelay(b) - 120}ms` }} />
          );
        })}
        {/* Barras: o planejado cresce, depois o avanço preenche */}
        {g.rows.map((r, i) => {
          const x = X(r.start);
          const w = r.len * g.week;
          const y = Y(i);
          return (
            <g key={`b${i}`}>
              <rect x={x} y={y} width={w} height={barH} rx={barH / 2} fill={r.brand ? "rgba(16,185,129,0.28)" : "rgba(255,255,255,0.22)"}
                className="sz-grow" style={{ animationDelay: `${barDelay(i)}ms`, transformOrigin: `${x}px ${y}px` }} />
              {r.done > 0 && (
                <rect x={x} y={y} width={w * r.done} height={barH} rx={barH / 2} fill={r.brand ? "var(--brand)" : "#FFFFFF"}
                  className="sz-grow" style={{ animationDelay: `${after + i * 140}ms`, animationDuration: "900ms", transformOrigin: `${x}px ${y}px` }} />
              )}
            </g>
          );
        })}
        {/* Marco no fim do cronograma */}
        <g className="sz-pop-in" style={{ animationDelay: `${after + 700}ms`, transformOrigin: `${X(7.5) + 22}px ${Y(4) + barH / 2}px` }}>
          <rect x={X(7.5) + 14} y={Y(4) + barH / 2 - 8} width="16" height="16" rx="3" fill="var(--brand)"
            transform={`rotate(45 ${X(7.5) + 22} ${Y(4) + barH / 2})`} />
        </g>
        {/* Linha de hoje desliza até o lugar */}
        <g className="sz-sweep" style={{ animationDelay: `${after + 300}ms`, ["--sz-sweep-from" as string]: `${-(X(g.today) - g.left)}px` }}>
          <line x1={X(g.today)} x2={X(g.today)} y1={g.top - 30} y2={height - 6} stroke="var(--brand)" strokeWidth="2" strokeDasharray="4 4" />
          <rect x={X(g.today) - 22} y={g.top - 44} width="44" height="18" rx="9" fill="var(--brand)" />
          <text x={X(g.today)} y={g.top - 31} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--brand-ink)">Hoje</text>
        </g>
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
