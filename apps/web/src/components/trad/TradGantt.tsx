import { useMemo } from "react";
import { dayNum, isoFromDay } from "../../lib/tasks";
import { fmtDate, todayIso } from "../../lib/format";
import type { DepType, Schedule, SchedTask, WbsNode } from "../../lib/traditional";
import { DEPENDENCY_TYPE_LABELS } from "@sprezza/shared";
import { t } from "../../i18n/pt-BR";

const ROW_H = 32;
const HEAD_H = 48;
const DAY_W = 22;
const BAR_H = 16;
const DIAMOND = 8;
const LABEL_W = 300;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

type Row = { kind: "group"; key: string; label: string; code: string } | { kind: "task"; key: string; task: SchedTask; s: number; f: number };

/** Gantt do Tradicional em SVG: barras, marcos em losango, setas por tipo de dependência e caminho crítico em vermelho. */
export function TradGantt({ schedule, nodes }: { schedule: Schedule; nodes: WbsNode[] }) {
  const model = useMemo(() => {
    const rows: Row[] = [];
    const dated = new Map<string, Extract<Row, { kind: "task" }>>();
    const pkgs = nodes.filter((n) => n.kind === "work_package");
    const known = new Set(pkgs.map((p) => p.id));
    const groups: { id: string; label: string; code: string }[] = [
      ...pkgs.map((p) => ({ id: p.id, label: p.name, code: p.code })),
      ...(schedule.tasks.some((x) => !known.has(x.wbsNodeId)) ? [{ id: "?", label: "", code: "" }] : []),
    ];
    for (const g of groups) {
      const list = schedule.tasks.filter((x) => (g.id === "?" ? !known.has(x.wbsNodeId) : x.wbsNodeId === g.id) && x.plannedStart);
      if (list.length === 0) continue;
      rows.push({ kind: "group", key: `g-${g.id}`, label: g.label, code: g.code });
      for (const task of list) {
        const a = dayNum(task.plannedStart!);
        const b = task.plannedFinish ? Math.max(a, dayNum(task.plannedFinish)) : a;
        const r = { kind: "task" as const, key: task.id, task, s: a, f: b };
        rows.push(r);
        dated.set(task.id, r);
      }
    }
    return { rows, dated };
  }, [schedule, nodes]);

  const all = [...model.dated.values()];
  if (all.length === 0) {
    return <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg">{t.trad.gantt.empty}</p>;
  }

  const today = dayNum(todayIso());
  // A escala segue as barras; a linha de hoje só aparece se cair dentro dela.
  const min = Math.min(...all.map((d) => d.s));
  const max = Math.max(...all.map((d) => d.f));
  const dow = (n: number) => (new Date(n * 86_400_000).getUTCDay() + 6) % 7;
  const origin = min - dow(min) - 7;
  const days = max + 14 - origin;
  const width = days * DAY_W;
  const x = (d: number) => (d - origin) * DAY_W;
  const showToday = today >= origin && today < origin + days;

  const y: Record<string, number> = {};
  model.rows.forEach((r, i) => {
    if (r.kind === "task") y[r.task.id] = HEAD_H + i * ROW_H;
  });
  const height = HEAD_H + model.rows.length * ROW_H;

  // Âncoras de início e fim de cada item (o marco é um losango centrado no dia).
  const startX = (r: Extract<Row, { kind: "task" }>) => (r.task.kind === "milestone" ? x(r.s) + DAY_W / 2 - DIAMOND : x(r.s));
  const endX = (r: Extract<Row, { kind: "task" }>) => (r.task.kind === "milestone" ? x(r.s) + DAY_W / 2 + DIAMOND : x(r.f + 1));

  const months: { label: string; x: number }[] = [];
  const weeks: { label: string; x: number }[] = [];
  for (let d = origin; d < origin + days; d++) {
    const dt = new Date(d * 86_400_000);
    if (dt.getUTCDate() === 1 || d === origin) months.push({ label: `${MONTHS[dt.getUTCMonth()]}/${dt.getUTCFullYear()}`, x: x(d) });
    if (dow(d) === 0) weeks.push({ label: String(dt.getUTCDate()).padStart(2, "0"), x: x(d) });
  }

  // TI: fim → início · II: início → início · TT: fim → fim · IT: início → fim.
  const geometry: Record<DepType, { fromEnd: boolean; toEnd: boolean }> = {
    fs: { fromEnd: true, toEnd: false },
    ss: { fromEnd: false, toEnd: false },
    ff: { fromEnd: true, toEnd: true },
    sf: { fromEnd: false, toEnd: true },
  };
  const arrows: { key: string; d: string; head: string; critical: boolean; title: string }[] = [];
  for (const dep of schedule.dependencies) {
    const pred = model.dated.get(dep.predecessorId);
    const succ = model.dated.get(dep.successorId);
    if (!pred || !succ) continue;
    const g = geometry[dep.type];
    const sx = g.fromEnd ? endX(pred) : startX(pred);
    const tx = g.toEnd ? endX(succ) : startX(succ);
    const sy = y[pred.task.id]! + ROW_H / 2;
    const ty = y[succ.task.id]! + ROW_H / 2;
    const eS = g.fromEnd ? 1 : -1; // direção de saída
    const eT = g.toEnd ? 1 : -1; // lado de chegada (-1: chega pela esquerda, seta para a direita)
    const p1 = sx + eS * 8;
    const p2 = tx + eT * 8;
    const ym = ty >= sy ? sy + ROW_H / 2 : sy - ROW_H / 2;
    const simple = dep.type === "fs" && p2 >= p1;
    const path = simple ? `M${sx},${sy} H${p1} V${ty} H${tx - eT * 1}` : `M${sx},${sy} H${p1} V${ym} H${p2} V${ty} H${tx - eT * 1}`;
    const head = eT === -1 ? `${tx},${ty} ${tx - 6},${ty - 3.5} ${tx - 6},${ty + 3.5}` : `${tx},${ty} ${tx + 6},${ty - 3.5} ${tx + 6},${ty + 3.5}`;
    arrows.push({
      key: dep.id,
      d: path,
      head,
      critical: pred.task.isCritical && succ.task.isCritical,
      title: `${pred.task.code} → ${succ.task.code} (${DEPENDENCY_TYPE_LABELS[dep.type]}${dep.lagDays ? (dep.lagDays > 0 ? `+${dep.lagDays}` : dep.lagDays) : ""})`,
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="m-0 p-0 list-none flex flex-wrap gap-x-5 gap-y-1 text-caption text-text-muted" aria-label="Legenda">
        <li className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-2.5 rounded-sm bg-critical" aria-hidden />
          {t.trad.gantt.criticalLegend}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-2.5 rounded-sm bg-accent-soft border border-accent" aria-hidden />
          {t.trad.gantt.normalLegend}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rotate-45 bg-accent" aria-hidden />
          {t.trad.gantt.milestoneLegend}
        </li>
      </ul>
      <div className="bg-surface border border-border rounded-lg flex overflow-hidden" role="group" aria-label={t.trad.gantt.label}>
        <div className="shrink-0 border-r border-border" style={{ width: LABEL_W }}>
          <div className="bg-surface-muted border-b border-border" style={{ height: HEAD_H }} />
          {model.rows.map((r) =>
            r.kind === "group" ? (
              <div key={r.key} className="flex items-center gap-2 px-3 text-label font-semibold bg-surface-muted border-b border-border min-w-0" style={{ height: ROW_H }}>
                <span className="num text-text-muted shrink-0">{r.code}</span>
                <span className="truncate">{r.label}</span>
              </div>
            ) : (
              <div key={r.key} className="flex items-center gap-2 px-3 text-label border-b border-border min-w-0" style={{ height: ROW_H }}>
                <span className="num text-text-muted shrink-0 w-10">{r.task.code}</span>
                <span className={`truncate ${r.task.isCritical ? "text-critical" : ""}`}>{r.task.name}</span>
              </div>
            ),
          )}
        </div>
        <div className="overflow-x-auto grow min-w-0" tabIndex={0} aria-label={t.trad.gantt.label}>
          <svg width={width} height={height} role="img" aria-label={t.trad.gantt.label} className="block">
            <rect x={0} y={0} width={width} height={HEAD_H} className="fill-surface-muted" />
            {months.map((m) => (
              <text key={m.x} x={m.x + 6} y={16} className="fill-text text-[12px] font-medium num">
                {m.label}
              </text>
            ))}
            {weeks.map((w) => (
              <g key={w.x}>
                <line x1={w.x} x2={w.x} y1={HEAD_H / 2} y2={height} className="stroke-border" strokeWidth={1} />
                <text x={w.x + 4} y={HEAD_H - 10} className="fill-text-muted text-[11px] num">
                  {w.label}
                </text>
              </g>
            ))}
            {months.map((m) => (
              <line key={`m${m.x}`} x1={m.x} x2={m.x} y1={0} y2={height} className="stroke-border-strong" strokeWidth={1} />
            ))}
            <line x1={0} x2={width} y1={HEAD_H} y2={HEAD_H} className="stroke-border" />
            {model.rows.map((r, i) => {
              const top = HEAD_H + i * ROW_H;
              return r.kind === "group" ? (
                <rect key={r.key} x={0} y={top} width={width} height={ROW_H} className="fill-surface-muted" opacity={0.6} />
              ) : (
                <line key={r.key} x1={0} x2={width} y1={top + ROW_H} y2={top + ROW_H} className="stroke-border" />
              );
            })}

            {all.map((r) => {
              const { task } = r;
              const cy = y[task.id]! + ROW_H / 2;
              const title = `${task.code} ${task.name}: ${fmtDate(task.plannedStart)} – ${fmtDate(task.plannedFinish)}${task.isCritical ? ` · ${t.trad.gantt.criticalLegend}` : ""}`;
              if (task.kind === "milestone") {
                const cx = x(r.s) + DAY_W / 2;
                return (
                  <g key={task.id} data-testid="gantt-bar" data-task={task.name} data-critical={task.isCritical}>
                    <title>{title}</title>
                    <polygon points={`${cx},${cy - DIAMOND} ${cx + DIAMOND},${cy} ${cx},${cy + DIAMOND} ${cx - DIAMOND},${cy}`} className={task.isCritical ? "fill-critical" : "fill-accent"} />
                  </g>
                );
              }
              const bw = Math.max((r.f - r.s + 1) * DAY_W, 6);
              return (
                <g key={task.id} data-testid="gantt-bar" data-task={task.name} data-critical={task.isCritical}>
                  <title>{title}</title>
                  <rect
                    x={x(r.s)}
                    y={cy - BAR_H / 2}
                    width={bw}
                    height={BAR_H}
                    rx={4}
                    className={task.isCritical ? "fill-critical stroke-critical" : "fill-accent-soft stroke-accent"}
                    strokeWidth={1}
                  />
                </g>
              );
            })}

            {arrows.map((a) => (
              <g key={a.key} data-testid="gantt-dep">
                <title>{a.title}</title>
                <path d={a.d} fill="none" className={a.critical ? "stroke-critical" : "stroke-text-muted"} strokeWidth={1.25} />
                <polygon points={a.head} className={a.critical ? "fill-critical" : "fill-text-muted"} />
              </g>
            ))}

            {showToday && (
            <g aria-label={t.trad.gantt.today}>
              <line x1={x(today) + DAY_W / 2} x2={x(today) + DAY_W / 2} y1={HEAD_H - 4} y2={height} className="stroke-accent" strokeWidth={1.5} strokeDasharray="4 3" />
              <text x={x(today) + DAY_W / 2 + 4} y={16} className="fill-accent text-[11px] font-medium">
                {t.trad.gantt.today} · {fmtDate(isoFromDay(today))}
              </text>
            </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}
