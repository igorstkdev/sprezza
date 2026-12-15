import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { asRuleError, fmtDate, fmtNum } from "../../lib/format";
import { useBurndown } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { BlockedPanel } from "../BlockedPanel";

// Pedido do Igor (15/12/2026): o restante muda de cor conforme a linha ideal — acima do ideal
// (atrasado) vermelho, abaixo (adiantado) verde, igual azul. Cada trecho leva a cor do dia em
// que termina; os pontos levam a cor do próprio dia.
type Status = "above" | "below" | "on";
const COLORS: Record<Status, string> = { above: "var(--critical)", below: "var(--good)", on: "var(--type-simple)" };
const statusOf = (remaining: number, ideal: number): Status =>
  Math.abs(remaining - ideal) < 0.005 ? "on" : remaining > ideal ? "above" : "below";

/** Uma série por cor, com os dois pontos de cada trecho daquela cor (o resto fica nulo). */
function segmented(days: { date: string; ideal: number; remaining: number | null }[]) {
  const rows = days.map((d) => ({ ...d, status: d.remaining === null ? null : statusOf(d.remaining, d.ideal), above: null as number | null, below: null as number | null, on: null as number | null }));
  rows.forEach((r, i) => {
    if (r.status === null || r.remaining === null) return;
    r[r.status] = r.remaining;
    const prev = rows[i - 1];
    if (i > 0 && prev && prev.remaining !== null) prev[r.status] = prev.remaining;
  });
  return rows;
}

/** Burndown calculado no servidor: linha ideal tracejada e restante colorido pela posição em relação ao ideal. */
export function BurndownChart({ projectId, sprintId }: { projectId: string; sprintId: string }) {
  const q = useBurndown(projectId, sprintId);
  const d = q.data;
  const axis = { fill: "var(--text-muted)", fontSize: 12, fontFamily: "var(--sz-font-mono)" };
  const unit = d ? (t.scrum.units[d.unit] ?? "") : "";
  const num = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 1);

  return (
    <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={t.scrum.burndown}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-card-title">{t.scrum.burndown}</h3>
        {d && <span className="text-caption text-text-muted num">{t.scrum.unitTotal(num(d.total), unit)}</span>}
      </div>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {d && d.total === 0 && <p className="m-0 text-caption text-text-muted">{t.scrum.burndownEmpty}</p>}
      {d && d.total > 0 && (
        <div role="img" aria-label={t.scrum.burndownLabel} style={{ width: "100%", height: 280 }} data-testid="burndown">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={segmented(d.days)} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" tick={axis} tickFormatter={(v: string) => fmtDate(v).slice(0, 5)} stroke="var(--border-strong)" />
              <YAxis tick={axis} stroke="var(--border-strong)" width={44} tickFormatter={(v: number) => num(v)} />
              <Tooltip
                labelFormatter={(v) => fmtDate(String(v))}
                formatter={(v) => `${num(Number(v))} ${unit}`}
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text)", fontSize: 13, fontFamily: "var(--sz-font-mono)" }}
              />
              <Line type="linear" dataKey="ideal" name={t.scrum.ideal} stroke="var(--chart-planned)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
              {(["above", "on", "below"] as const).map((k) => (
                <Line key={k} type="linear" dataKey={k} stroke={COLORS[k]} strokeWidth={2.5} dot={false} activeDot={false}
                  connectNulls={false} isAnimationActive={false} legendType="none" tooltipType="none" />
              ))}
              <Line type="linear" dataKey="remaining" name={t.scrum.remaining} stroke="transparent" strokeWidth={0} isAnimationActive={false}
                dot={(p: { cx?: number; cy?: number; index?: number; payload?: { status: Status | null } }) =>
                  p.payload?.status ? <circle key={p.index} cx={p.cx} cy={p.cy} r={3.5} fill={COLORS[p.payload.status]} stroke="var(--surface)" strokeWidth={1.5} /> : <g key={p.index} />}
                activeDot={{ r: 5 }} legendType="circle" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {d && d.total > 0 && (
        <ul className="m-0 p-0 list-none flex flex-wrap justify-center gap-x-5 gap-y-1 text-caption text-text-muted">
          <li className="flex items-center gap-1.5">
            <svg width="18" height="4" aria-hidden><line x1="0" y1="2" x2="18" y2="2" stroke="var(--chart-planned)" strokeWidth="2" strokeDasharray="5 3" /></svg>
            {t.scrum.ideal}
          </li>
          {(["above", "on", "below"] as const).map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: COLORS[k] }} aria-hidden />
              {t.burndownLegend[k]}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
