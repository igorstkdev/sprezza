import { useMemo } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { asRuleError, fmtBRL, fmtDate, fmtNum } from "../../lib/format";
import { useEvm, useEvmSnapshots, type EvmData, type SnapshotsData } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { BlockedPanel } from "../BlockedPanel";
import { KpiCard } from "../KpiCard";

/** SPI/CPI ≥ 0,95 verde · 0,90 a 0,95 âmbar · < 0,90 vermelho. Só status. */
function indexTone(v: number | null): "neutral" | "good" | "warn" | "critical" {
  if (v == null) return "neutral";
  return v >= 0.95 ? "good" : v >= 0.9 ? "warn" : "critical";
}
const money = (v: number | null) => (v == null ? "—" : fmtBRL(v));
const index = (v: number | null) => (v == null ? "—" : fmtNum(v, 4));

export function EvmTab({ projectId }: { projectId: string }) {
  const evm = useEvm(projectId);
  const snaps = useEvmSnapshots(projectId);
  const d = evm.data;
  const hasBaseline = d && d.baselineVersion !== null;

  return (
    <>
      <h2 className="m-0 text-subtitle">{t.trad.evm.title}</h2>
      {evm.error && <BlockedPanel error={asRuleError(evm.error)} />}
      {d && !hasBaseline && (
        <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg" data-testid="evm-empty">
          {t.trad.evm.empty}
        </p>
      )}
      {d && hasBaseline && <Cards d={d as EvmData} />}
      {snaps.error && <BlockedPanel error={asRuleError(snaps.error)} />}
      {hasBaseline && snaps.data && <SCurve data={snaps.data} />}
    </>
  );
}

function Cards({ d }: { d: EvmData }) {
  return (
    <>
      <p className="m-0 text-caption text-text-muted">
        {t.trad.evm.statusDate(fmtDate(d.statusDate), d.baselineVersion)} · {t.trad.evm.bac}: <span className="num text-text">{fmtBRL(d.bac)}</span>
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label={t.trad.evm.pv} value={fmtBRL(d.pv)} />
        <KpiCard label={t.trad.evm.ev} value={fmtBRL(d.ev)} />
        <KpiCard label={t.trad.evm.ac} value={fmtBRL(d.ac)} />
        <KpiCard label={t.trad.evm.etc} value={money(d.etc)} />
        <KpiCard label={t.trad.evm.spi} value={index(d.spi)} tone={indexTone(d.spi)} note={d.spi == null ? t.trad.evm.noIndex : t.trad.evm.spiHint(d.spi)} />
        <KpiCard label={t.trad.evm.cpi} value={index(d.cpi)} tone={indexTone(d.cpi)} note={d.cpi == null ? t.trad.evm.noIndex : t.trad.evm.cpiHint(d.cpi)} />
        <KpiCard label={t.trad.evm.eac} value={money(d.eacCpi)} />
        <KpiCard label={t.trad.evm.vac} value={money(d.vac)} />
        <KpiCard label={t.trad.evm.tcpi} value={index(d.tcpi)} />
        <div className="sm:col-span-2 lg:col-span-3">
          <KpiCard
            label={t.trad.evm.finish}
            value={t.trad.evm.finishPair(d.baselineFinish ? fmtDate(d.baselineFinish) : "—", d.forecastFinish ? fmtDate(d.forecastFinish) : "—")}
          />
        </div>
      </div>
    </>
  );
}

interface Point {
  week: string;
  pv?: number;
  ev?: number;
  ac?: number;
  late?: boolean;
}

function SCurve({ data }: { data: SnapshotsData }) {
  const points = useMemo<Point[]>(() => {
    const m = new Map<string, Point>();
    const at = (w: string) => {
      let p = m.get(w);
      if (!p) m.set(w, (p = { week: w }));
      return p;
    };
    for (const c of data.pvCurve) at(c.weekStart).pv = c.pvCumulative;
    for (const s of data.snapshots) {
      const p = at(s.weekStart);
      p.ev = s.ev;
      p.ac = s.ac;
      p.late = s.late;
    }
    return [...m.values()].sort((a, b) => a.week.localeCompare(b.week));
  }, [data]);

  const axis = { fill: "var(--text-muted)", fontSize: 12, fontFamily: "var(--sz-font-mono)" };
  const lateDot = (color: string) =>
    function Dot(props: { cx?: number; cy?: number; payload?: Point; index?: number }) {
      const { cx, cy, payload } = props;
      if (cx == null || cy == null) return <g />;
      return <circle cx={cx} cy={cy} r={4} fill={payload?.late ? "var(--surface)" : color} stroke={color} strokeWidth={1.5} />;
    };

  return (
    <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={t.trad.evm.curveTitle}>
      <h3 className="m-0 text-card-title">{t.trad.evm.curveTitle}</h3>
      {data.snapshots.length === 0 && <p className="m-0 text-caption text-text-muted">{t.trad.evm.curveEmpty}</p>}
      {points.length > 0 && (
        <div role="img" aria-label={t.trad.evm.curveLabel} style={{ width: "100%", height: 320 }} data-testid="scurve">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 16, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="week" tick={axis} tickFormatter={(v: string) => fmtDate(v).slice(0, 5)} stroke="var(--border-strong)" />
              <YAxis tick={axis} stroke="var(--border-strong)" width={84} tickFormatter={(v: number) => fmtNum(v, 0)} />
              <Tooltip
                labelFormatter={(v) => t.trad.evm.week(fmtDate(String(v)))}
                formatter={(v) => fmtBRL(Number(v))}
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text)", fontSize: 13 }}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }} />
              <Line type="monotone" dataKey="pv" name={t.trad.evm.plannedSeries} stroke="var(--chart-planned)" strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />
              <Line type="monotone" dataKey="ev" name={t.trad.evm.evSeries} stroke="var(--accent)" strokeWidth={2} dot={lateDot("var(--accent)")} connectNulls isAnimationActive={false} />
              <Line type="monotone" dataKey="ac" name={t.trad.evm.acSeries} stroke="var(--chart-cost)" strokeWidth={2} dot={lateDot("var(--chart-cost)")} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {data.snapshots.some((s) => s.late) && <p className="m-0 text-caption text-text-muted">{t.trad.evm.lateLegend}</p>}
    </section>
  );
}
