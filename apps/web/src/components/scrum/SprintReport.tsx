// Resultado da sprint (pedido do Igor, 14/12/2026): como a sprint performou, também
// depois de encerrada. Todos os números vêm calculados do servidor (indicador nunca é digitado).
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CheckCircle2, Clock, CornerDownLeft, Hourglass, PlusCircle, Target } from "lucide-react";
import { api } from "../../lib/api";
import { asRuleError, fmtNum } from "../../lib/format";
import { scrumUrl } from "../../lib/scrum";
import { useScrumForecast } from "../../lib/portfolio";
import { t } from "../../i18n/pt-BR";
import { BlockedPanel } from "../BlockedPanel";
import { BurndownChart } from "./BurndownChart";

export interface SprintReport {
  sprintId: string;
  number: number;
  goal: string | null;
  state: string;
  unit: "items" | "points" | "hours";
  committed: { items: number; value: number };
  added: { items: number; value: number };
  done: { items: number; value: number };
  doneLate: { items: number; value: number };
  remainingAtEnd: number | null;
  returned: { items: number; value: number };
  commitmentRate: number | null;
  velocity: number | null;
  previousAverage: number | null;
  dailies: number;
  impediments: { opened: number; resolved: number };
  retroActions: { open: number; done: number };
  review: { feedback: string | null; backlogAdjustments: string | null } | null;
  retro: { wentWell: string | null; toImprove: string | null } | null;
}

const num = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 1);

export function SprintReportPanel({ projectId, sprintId }: { projectId: string; sprintId: string }) {
  const q = useQuery({
    queryKey: ["scrum", projectId, "report", sprintId],
    queryFn: () => api<SprintReport>("GET", `${scrumUrl(projectId)}/sprints/${sprintId}/report`),
  });
  const r = q.data;
  if (q.error) return <BlockedPanel error={asRuleError(q.error)} />;
  if (!r) return null;
  const s = t.sprintReport;
  const unit = r.unit === "items" ? "" : ` ${t.scrum.units[r.unit] ?? ""}`;
  const val = (x: { items: number; value: number }) => (r.unit === "items" ? s.items(x.items) : `${num(x.value)}${unit}`);
  const rate = r.commitmentRate === null ? null : Math.round(r.commitmentRate * 100);
  const tone = rate === null ? "text-text" : rate >= 90 ? "text-good" : rate >= 70 ? "text-warn" : "text-critical";
  const delta = r.velocity !== null && r.previousAverage !== null ? r.velocity - r.previousAverage : null;

  return (
    <section className="flex flex-col gap-4" aria-label={s.title(r.number)} data-testid="sprint-report">
      <h3 className="m-0 text-subtitle">{s.title(r.number)}</h3>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* A resposta principal: quanto do compromisso virou entrega. */}
        <div className="flex flex-col gap-5 p-5 bg-surface border border-border rounded-lg">
          <div className="flex items-end gap-4">
            <span className={`text-[56px] leading-[56px] font-semibold tracking-[-0.03em] num ${tone}`}>{rate === null ? "—" : `${rate}%`}</span>
            <span className="pb-1.5 text-label text-text-muted max-w-[16ch]">{s.commitment}</span>
          </div>
          <div className="h-2.5 rounded-full bg-surface-muted overflow-hidden flex" aria-hidden>
            <span className="h-full bg-brand sz-grow origin-left" style={{ width: `${Math.min(100, rate ?? 0)}%` }} />
          </div>
          <ul className="m-0 p-0 list-none grid grid-cols-2 gap-3">
            {[
              { Icon: Target, label: s.committed, v: val(r.committed) },
              { Icon: CheckCircle2, label: s.delivered, v: val({ items: r.done.items - r.doneLate.items, value: r.done.value - r.doneLate.value }) },
              ...(r.remainingAtEnd !== null ? [{ Icon: Hourglass, label: s.remainingAtEnd, v: r.unit === "items" ? s.items(r.remainingAtEnd) : `${num(r.remainingAtEnd)}${unit}` }] : []),
              ...(r.doneLate.items > 0 ? [{ Icon: Clock, label: s.doneLate, v: val(r.doneLate) }] : []),
              { Icon: CornerDownLeft, label: s.returned, v: val(r.returned) },
              { Icon: PlusCircle, label: s.added, v: val(r.added) },
            ].map(({ Icon, label, v }) => (
              <li key={label} className="flex flex-col gap-0.5 p-3 rounded-md bg-surface-muted">
                <span className="flex items-center gap-1.5 text-caption text-text-muted"><Icon size={13} aria-hidden /> {label}</span>
                <span className="text-card-title num">{v}</span>
              </li>
            ))}
          </ul>
          {r.velocity !== null && (
            <div className="flex flex-wrap items-baseline justify-between gap-2 pt-4 border-t border-border">
              <span className="text-label">{s.velocity}</span>
              <span className="flex items-baseline gap-2">
                <span className="text-section-title num">{num(r.velocity)}</span>
                {delta !== null && (
                  <span className={`text-caption font-semibold num ${delta >= 0 ? "text-good" : "text-critical"}`}>
                    {delta >= 0 ? "+" : ""}{num(Math.round(delta * 10) / 10)}
                  </span>
                )}
              </span>
              <span className="basis-full text-caption text-text-muted">
                {r.previousAverage === null ? s.firstSprint : s.vsAverage(num(Math.round(r.previousAverage * 10) / 10))}
                {r.doneLate.items > 0 && r.unit !== "items" ? ` ${s.velocityLate(num(r.doneLate.value))}` : ""}
              </span>
            </div>
          )}
        </div>
        <BurndownChart projectId={projectId} sprintId={sprintId} />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Fact title={s.dailies} value={String(r.dailies)} />
        <Fact title={s.impedimentsTitle} value={s.impediments(r.impediments.opened, r.impediments.resolved)} />
        <Fact title={s.retroTitle} value={s.retroActions(r.retroActions.open, r.retroActions.done)} />
      </div>
      {(r.review?.feedback || r.retro?.wentWell || r.retro?.toImprove) && (
        <div className="grid gap-4 md:grid-cols-3">
          {r.review?.feedback && <Quote title={s.feedback} text={r.review.feedback} />}
          {r.retro?.wentWell && <Quote title={s.wentWell} text={r.retro.wentWell} />}
          {r.retro?.toImprove && <Quote title={s.toImprove} text={r.retro.toImprove} />}
        </div>
      )}
    </section>
  );
}

function Fact({ title, value }: { title: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 bg-surface border border-border rounded-lg">
      <span className="text-caption text-text-muted">{title}</span>
      <span className="text-label num">{value}</span>
    </div>
  );
}

function Quote({ title, text }: { title: string; text: string }) {
  return (
    <figure className="m-0 flex flex-col gap-1.5 px-4 py-3 bg-surface border border-border rounded-lg">
      <figcaption className="text-caption text-text-muted">{title}</figcaption>
      <blockquote className="m-0 text-body">{text}</blockquote>
    </figure>
  );
}

/** Velocity de cada sprint encerrada, a selecionada em destaque. */
export function VelocityTrend({ projectId, selected }: { projectId: string; selected: string | null }) {
  const f = useScrumForecast(scrumUrl(projectId)).data;
  if (!f || f.status === "estimation_off" || f.velocities.length < 2) return null;
  const data = [...f.velocities].sort((a, b) => a.number - b.number).map((v) => ({ ...v, label: `S${v.number}` }));
  const axis = { fill: "var(--text-muted)", fontSize: 12, fontFamily: "var(--sz-font-mono)" };
  return (
    <section className="flex flex-col gap-3 px-5 py-4 bg-surface border border-border rounded-lg" aria-label={t.sprintReport.velocityTrend}>
      <h3 className="m-0 text-card-title">{t.sprintReport.velocityTrend}</h3>
      <div style={{ width: "100%", height: 180 }} role="img" aria-label={data.map((d) => `${d.label}: ${num(d.value)}`).join(", ")}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <XAxis dataKey="label" tick={axis} stroke="var(--border-strong)" />
            <YAxis tick={axis} stroke="var(--border-strong)" width={36} />
            <Tooltip cursor={{ fill: "var(--surface-muted)" }} formatter={(v) => num(Number(v))}
              contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text)", fontSize: 13, fontFamily: "var(--sz-font-mono)" }} />
            <Bar dataKey="value" name={t.sprintReport.velocity} radius={[6, 6, 6, 6]} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.sprintId} fill={d.sprintId === selected ? "var(--brand)" : "var(--chart-planned)"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
