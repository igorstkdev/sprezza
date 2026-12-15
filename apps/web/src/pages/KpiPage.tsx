// Painel de KPIs (pedido do Igor, 15/12/2026). Quatro grupos, cada um responde a uma decisão:
// onde intervir (saúde e prazo), se o portfólio cabe no orçamento (EVM), se os times entregam
// o que prometem (entrega ágil) e onde falta gente ou sobra demanda (operação e equipe).
// Os números vêm prontos do servidor (/api/portfolio/kpis); a tela só desenha.
import type { ReactNode } from "react";
import { Link } from "react-router";
import {
  Bar, BarChart, Cell, CartesianGrid, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { PageHeader } from "../layout/AppLayout";
import { useKpis, type Kpis } from "../lib/portfolio";
import { asRuleError, fmtBRL, fmtDate, fmtNum } from "../lib/format";
import { BlockedPanel } from "../components/BlockedPanel";
import { asKind, kindStyle } from "../components/brand";
import { DashboardFilterBar, useSharedFilter } from "./DashboardPage";
import { t } from "../i18n/pt-BR";

const k = t.kpi;
const axis = { fill: "var(--text-muted)", fontSize: 12, fontFamily: "var(--sz-font-mono)" };
const tip = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text)", fontSize: 13, fontFamily: "var(--sz-font-mono)" };
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const idx = (v: number | null) => (v === null ? "—" : fmtNum(v, 2));
/** Faixas da saúde (§8.1) para CPI/SPI: verde ≥ 0,95, âmbar 0,90–0,95, vermelho < 0,90. */
const indexTone = (v: number | null) => (v === null ? "text-text-muted" : v >= 0.95 ? "text-good" : v >= 0.9 ? "text-warn" : "text-critical");
const rateTone = (v: number | null) => (v === null ? "var(--chart-planned)" : v >= 0.9 ? "var(--good)" : v >= 0.7 ? "var(--warn)" : "var(--critical)");

export function KpiPage() {
  const [filter, setFilter] = useSharedFilter();
  const q = useKpis(filter);
  const data = q.data;
  return (
    <>
      <PageHeader title={k.title} subtitle={k.subtitle} />
      <DashboardFilterBar filter={filter} setFilter={setFilter} />
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.isLoading && <p className="m-0 text-text-muted">{t.common.loading}</p>}
      {data && (
        <>
          <Group title={k.healthGroup} question={k.healthQuestion}>
            <HealthDonut h={data.health} />
            <OnTime s={data.schedule} />
            <Worst s={data.schedule} />
          </Group>
          <Group title={k.costGroup} question={k.costQuestion}>
            <IndexGauges c={data.cost} />
            <BudgetCard c={data.cost} />
            <CostTrend c={data.cost} />
          </Group>
          <Group title={k.agileGroup} question={k.agileQuestion}>
            {data.agile.projects.length === 0 ? <Empty text={k.agileEmpty} /> : data.agile.projects.map((p) => <AgileCard key={p.projectId} p={p} />)}
          </Group>
          <Group title={k.opsGroup} question={k.opsQuestion}>
            <TeamCard o={data.operations} />
            {data.operations.boards.length === 0 ? <Empty text={k.boardsEmpty} /> : data.operations.boards.map((b) => <BoardCard key={b.boardId} b={b} />)}
          </Group>
        </>
      )}
    </>
  );
}

function Group({ title, question, children }: { title: string; question: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="m-0 text-subtitle">{title}</h2>
        <span className="text-text-muted">{question}</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>
    </section>
  );
}

function Card({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <article className={`flex flex-col gap-3 p-5 bg-surface border border-border rounded-lg min-w-0 ${wide ? "xl:col-span-2" : ""}`}>
      <h3 className="m-0 text-card-title">{title}</h3>
      {children}
    </article>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="m-0 p-5 rounded-lg border border-dashed border-border-strong text-text-muted">{text}</p>;
}

function Big({ value, tone = "text-text", note }: { value: string; tone?: string; note?: string }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className={`text-[44px] leading-[48px] font-semibold tracking-[-0.03em] num ${tone}`}>{value}</span>
      {note && <span className="text-label text-text-muted max-w-[22ch]">{note}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- saúde e prazo

const HEALTH = [
  { key: "green", color: "var(--good)" },
  { key: "amber", color: "var(--warn)" },
  { key: "red", color: "var(--critical)" },
  { key: "n_a", color: "var(--chart-planned)" },
] as const;

function HealthDonut({ h }: { h: Kpis["health"] }) {
  const data = HEALTH.map((x) => ({ ...x, value: h[x.key], label: k.health[x.key]! })).filter((x) => x.value > 0);
  return (
    <Card title={k.healthTitle}>
      {h.total === 0 ? <p className="m-0 text-text-muted">{k.noProjects}</p> : (
        <div className="flex items-center gap-5">
          <div className="relative size-36 shrink-0" role="img" aria-label={data.map((d) => `${d.label}: ${d.value}`).join(", ")}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data} dataKey="value" innerRadius="68%" outerRadius="100%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                  {data.map((d) => <Cell key={d.key} fill={d.color} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <span className="absolute inset-0 grid place-items-center text-center">
              <span className="flex flex-col"><span className="text-section-title num">{h.total}</span><span className="text-caption text-text-muted">{k.active}</span></span>
            </span>
          </div>
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {HEALTH.map((x) => (
              <li key={x.key} className="flex items-center gap-2 text-label">
                <span className="size-2.5 rounded-full" style={{ background: x.color }} aria-hidden />
                <span className="num w-5">{h[x.key]}</span>
                <span className="text-text-muted">{k.health[x.key]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function OnTime({ s }: { s: Kpis["schedule"] }) {
  const tone = s.onTimeRate === null ? "text-text" : s.onTimeRate >= 0.8 ? "text-good" : s.onTimeRate >= 0.6 ? "text-warn" : "text-critical";
  return (
    <Card title={k.onTimeTitle}>
      <Big value={pct(s.onTimeRate)} tone={tone} note={k.onTimeNote(s.onTime, s.withForecast)} />
      <div className="h-2.5 rounded-full bg-surface-muted overflow-hidden" aria-hidden>
        <span className="block h-full bg-good sz-grow origin-left" style={{ width: `${Math.round((s.onTimeRate ?? 0) * 100)}%` }} />
      </div>
      <p className="m-0 text-caption text-text-muted">{s.averageDelay === null ? k.noDelay : k.averageDelay(fmtNum(s.averageDelay, 1))}</p>
    </Card>
  );
}

function Worst({ s }: { s: Kpis["schedule"] }) {
  const max = Math.max(1, ...s.worst.map((w) => w.days));
  return (
    <Card title={k.worstTitle}>
      {s.worst.length === 0 ? <p className="m-0 text-good font-medium">{k.noLate}</p> : (
        <ul className="m-0 p-0 list-none flex flex-col gap-2.5">
          {s.worst.map((w) => (
            <li key={w.projectId} className="flex flex-col gap-1">
              <span className="flex items-center gap-2 min-w-0 text-label">
                <span className={`size-2 shrink-0 rounded-full ${kindStyle[asKind(w.type)].fill}`} aria-hidden />
                <Link to={`/projetos/${w.projectId}`} className="truncate text-text no-underline hover:underline">{w.code} {w.name}</Link>
                <span className="ml-auto num text-critical shrink-0">{k.days(w.days)}</span>
              </span>
              <span className="h-1.5 rounded-full bg-surface-muted overflow-hidden" aria-hidden>
                <span className="block h-full rounded-full bg-critical sz-grow origin-left" style={{ width: `${(w.days / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- custo (EVM)

/** Meio círculo de 0 a 1,5 com as faixas da saúde; o ponteiro marca o índice. */
function Gauge({ label, value }: { label: string; value: number | null }) {
  const R = 56;
  const cx = 70;
  const cy = 66;
  const at = (v: number) => {
    const a = Math.PI * (1 - Math.min(1.5, Math.max(0, v)) / 1.5);
    return [cx + R * Math.cos(a), cy - R * Math.sin(a)] as const;
  };
  const arc = (from: number, to: number) => {
    const [x1, y1] = at(from);
    const [x2, y2] = at(to);
    return `M ${x1} ${y1} A ${R} ${R} 0 0 1 ${x2} ${y2}`;
  };
  const [nx, ny] = at(value ?? 0);
  return (
    <figure className="m-0 flex flex-col items-center gap-1">
      <svg width="140" height="78" viewBox="0 0 140 78" role="img" aria-label={`${label}: ${idx(value)}`}>
        <path d={arc(0, 0.9)} stroke="var(--critical)" strokeWidth="10" fill="none" opacity="0.85" />
        <path d={arc(0.9, 0.95)} stroke="var(--warn)" strokeWidth="10" fill="none" opacity="0.85" />
        <path d={arc(0.95, 1.5)} stroke="var(--good)" strokeWidth="10" fill="none" opacity="0.85" />
        {value !== null && (
          <>
            <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="var(--text)" strokeWidth="3" strokeLinecap="round" />
            <circle cx={cx} cy={cy} r="5" fill="var(--text)" />
          </>
        )}
      </svg>
      <figcaption className="flex flex-col items-center">
        <span className={`text-section-title num ${indexTone(value)}`}>{idx(value)}</span>
        <span className="text-caption text-text-muted">{label}</span>
      </figcaption>
    </figure>
  );
}

function IndexGauges({ c }: { c: Kpis["cost"] }) {
  return (
    <Card title={k.indexTitle}>
      {c.projects === 0 ? <p className="m-0 text-text-muted">{k.noEvm}</p> : (
        <>
          <div className="flex justify-around gap-2">
            <Gauge label={k.cpi} value={c.cpi} />
            <Gauge label={k.spi} value={c.spi} />
          </div>
          <p className="m-0 text-caption text-text-muted">{k.indexNote(c.projects)}</p>
        </>
      )}
    </Card>
  );
}

function BudgetCard({ c }: { c: Kpis["cost"] }) {
  const max = Math.max(c.bac, c.eac ?? 0, 1);
  const over = c.eac !== null && c.eac > c.bac;
  const rows = [
    { label: k.bac, value: c.bac, color: "var(--chart-planned)" },
    { label: k.eac, value: c.eac, color: over ? "var(--critical)" : "var(--good)" },
    { label: k.ac, value: c.ac, color: "var(--accent)" },
  ];
  return (
    <Card title={k.budgetTitle}>
      {c.projects === 0 ? <p className="m-0 text-text-muted">{k.noEvm}</p> : (
        <>
          <ul className="m-0 p-0 list-none flex flex-col gap-3">
            {rows.map((r) => (
              <li key={r.label} className="flex flex-col gap-1">
                <span className="flex justify-between text-label"><span className="text-text-muted">{r.label}</span><span className="num">{r.value === null ? "—" : fmtBRL(r.value)}</span></span>
                <span className="h-2 rounded-full bg-surface-muted overflow-hidden" aria-hidden>
                  <span className="block h-full rounded-full sz-grow origin-left" style={{ width: `${((r.value ?? 0) / max) * 100}%`, background: r.color }} />
                </span>
              </li>
            ))}
          </ul>
          <p className={`m-0 text-label font-medium ${over ? "text-critical" : "text-good"}`}>
            {c.eac === null ? k.noEac : over ? k.overBudget(fmtBRL(c.eac - c.bac)) : k.withinBudget(fmtBRL(c.bac - c.eac))}
          </p>
        </>
      )}
    </Card>
  );
}

function CostTrend({ c }: { c: Kpis["cost"] }) {
  const data = c.trend.map((x) => ({ ...x, label: fmtDate(x.weekStart).slice(0, 5) }));
  return (
    <Card title={k.trendTitle}>
      {data.length < 2 ? <p className="m-0 text-text-muted">{k.trendEmpty}</p> : (
        <div style={{ width: "100%", height: 170 }} role="img" aria-label={k.trendTitle}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tick={axis} stroke="var(--border-strong)" />
              <YAxis tick={axis} stroke="var(--border-strong)" width={36} domain={[0.6, 1.3]} tickFormatter={(v: number) => fmtNum(v, 1)} />
              <ReferenceLine y={1} stroke="var(--text-muted)" strokeDasharray="4 4" />
              <Tooltip contentStyle={tip} formatter={(v) => idx(Number(v))} />
              <Line type="monotone" dataKey="cpi" name={k.cpi} stroke="var(--accent)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="spi" name={k.spi} stroke="var(--type-traditional)" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- entrega ágil

function AgileCard({ p }: { p: Kpis["agile"]["projects"][number] }) {
  const unit = p.unit === "items" ? k.items : (t.scrum.units[p.unit] ?? "");
  const data = p.sprints.map((s) => ({ ...s, label: `S${s.number}` }));
  return (
    <Card title={`${p.code} ${p.name}`}>
      {data.length === 0 ? <p className="m-0 text-text-muted">{k.noSprints}</p> : (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <Big value={pct(p.averageCommitment)} tone={p.averageCommitment === null ? "text-text" : p.averageCommitment >= 0.9 ? "text-good" : p.averageCommitment >= 0.7 ? "text-warn" : "text-critical"} note={k.commitmentNote} />
          </div>
          <div style={{ width: "100%", height: 130 }} role="img" aria-label={data.map((d) => `${d.label}: ${fmtNum(d.velocity, 0)} ${unit}, ${pct(d.commitmentRate)}`).join("; ")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <XAxis dataKey="label" tick={axis} stroke="var(--border-strong)" />
                <YAxis tick={axis} stroke="var(--border-strong)" width={30} />
                <Tooltip cursor={{ fill: "var(--surface-muted)" }} contentStyle={tip} formatter={(v) => `${fmtNum(Number(v), 0)} ${unit}`} />
                <Bar dataKey="velocity" name={k.velocity} radius={[6, 6, 6, 6]} isAnimationActive={false}>
                  {data.map((d) => <Cell key={d.number} fill={rateTone(d.commitmentRate)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="m-0 text-caption text-text-muted">
            {k.velocityLegend} {p.forecast ? k.forecast(fmtDate(p.forecast.p50), p.forecast.p85 ? fmtDate(p.forecast.p85) : "—") : k.noForecast}
          </p>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- operação e equipe

function TeamCard({ o }: { o: Kpis["operations"] }) {
  const load = o.capacity.averageLoad;
  return (
    <Card title={k.teamTitle}>
      <Big value={load === null ? "—" : `${Math.round(load)}%`} tone={load === null ? "text-text" : load > 100 ? "text-critical" : load >= 85 ? "text-warn" : "text-good"} note={k.loadNote(o.capacity.people)} />
      <div className="h-2.5 rounded-full bg-surface-muted overflow-hidden" aria-hidden>
        <span className={`block h-full sz-grow origin-left ${load !== null && load > 100 ? "bg-critical" : "bg-good"}`} style={{ width: `${Math.min(100, load ?? 0)}%` }} />
      </div>
      <dl className="m-0 grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-0.5 p-3 rounded-md bg-surface-muted">
          <dt className="text-caption text-text-muted">{k.overloaded}</dt>
          <dd className={`m-0 text-card-title num ${o.capacity.overloaded > 0 ? "text-critical" : ""}`}>{o.capacity.overloaded}</dd>
        </div>
        <div className="flex flex-col gap-0.5 p-3 rounded-md bg-surface-muted">
          <dt className="text-caption text-text-muted">{k.adherence}</dt>
          <dd className="m-0 text-card-title num">{o.adherence === null ? "—" : `${Math.round(o.adherence)}%`}</dd>
        </div>
      </dl>
    </Card>
  );
}

function BoardCard({ b }: { b: Kpis["operations"]["boards"][number] }) {
  const data = b.throughput.map((x) => ({ ...x, label: fmtDate(x.weekStart).slice(0, 5) }));
  return (
    <Card title={b.name}>
      <dl className="m-0 grid grid-cols-3 gap-3">
        {[
          [k.lead, b.leadAverage === null ? "—" : k.days(b.leadAverage)],
          [k.leadP85, b.leadP85 === null ? "—" : k.days(b.leadP85)],
          [k.wip, String(b.wip)],
        ].map(([label, v]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-caption text-text-muted">{label}</dt>
            <dd className="m-0 text-card-title num">{v}</dd>
          </div>
        ))}
      </dl>
      <div style={{ width: "100%", height: 110 }} role="img" aria-label={`${k.throughput}: ${data.map((d) => `${d.label} ${d.count}`).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <XAxis dataKey="label" tick={axis} stroke="var(--border-strong)" />
            <YAxis tick={axis} stroke="var(--border-strong)" width={24} allowDecimals={false} />
            <Tooltip cursor={{ fill: "var(--surface-muted)" }} contentStyle={tip} />
            <Bar dataKey="count" name={k.throughput} fill="var(--type-ops)" radius={[5, 5, 5, 5]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="m-0 text-caption text-text-muted">{k.throughputNote}</p>
    </Card>
  );
}
