import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { asRuleError, fmtDate, fmtNum } from "../../lib/format";
import { useBurndown } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { BlockedPanel } from "../BlockedPanel";

/** Burndown calculado no servidor: linha ideal tracejada e restante em acento. Números em Geist Mono. */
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
            <LineChart data={d.days} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" tick={axis} tickFormatter={(v: string) => fmtDate(v).slice(0, 5)} stroke="var(--border-strong)" />
              <YAxis tick={axis} stroke="var(--border-strong)" width={44} tickFormatter={(v: number) => num(v)} />
              <Tooltip
                labelFormatter={(v) => fmtDate(String(v))}
                formatter={(v) => `${num(Number(v))} ${unit}`}
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text)", fontSize: 13, fontFamily: "var(--sz-font-mono)" }}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }} />
              <Line type="linear" dataKey="ideal" name={t.scrum.ideal} stroke="var(--chart-planned)" strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
              <Line type="linear" dataKey="remaining" name={t.scrum.remaining} stroke="var(--accent)" strokeWidth={2} dot={{ r: 3, fill: "var(--accent)", stroke: "var(--accent)" }} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
