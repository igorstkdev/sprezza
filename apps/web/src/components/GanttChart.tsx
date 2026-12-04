import { useMemo } from "react";
import { dayNum, isoFromDay, withGroups, type TaskDto } from "../lib/tasks";
import { fmtDate, todayIso } from "../lib/format";
import { t } from "../i18n/pt-BR";

const ROW_H = 32;
const HEAD_H = 48;
const DAY_W = 22;
const BAR_H = 16;
const LABEL_W = 280;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

interface Dated {
  task: TaskDto;
  s: number; // dia inicial
  f: number; // dia final (inclusive)
}

/** Gantt em SVG: escala por dia, barras por grupo/fase, setas fim → início. Sem caminho crítico. */
export function GanttChart({ tasks }: { tasks: TaskDto[] }) {
  const model = useMemo(() => {
    const dated = new Map<string, Dated>();
    const undated: TaskDto[] = [];
    for (const task of tasks) {
      const a = task.plannedStart ?? task.plannedFinish;
      const b = task.plannedFinish ?? task.plannedStart;
      if (!a || !b) undated.push(task);
      else dated.set(task.id, { task, s: dayNum(a), f: Math.max(dayNum(a), dayNum(b)) });
    }
    const rows = withGroups(tasks.filter((x) => dated.has(x.id)));
    return { dated, undated, rows };
  }, [tasks]);

  const today = dayNum(todayIso());
  const all = [...model.dated.values()];
  if (all.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg">{t.simple.gantt.empty}</p>
        <Undated tasks={model.undated} />
      </div>
    );
  }

  // Início na segunda-feira anterior; folga de uma semana no fim e a linha de hoje sempre visível.
  const min = Math.min(...all.map((d) => d.s), today);
  const max = Math.max(...all.map((d) => d.f), today);
  const dow = (n: number) => (new Date(n * 86_400_000).getUTCDay() + 6) % 7; // 0 = segunda
  const origin = min - dow(min) - 7;
  const days = max + 14 - origin;
  const width = days * DAY_W;
  const x = (d: number) => (d - origin) * DAY_W;

  const y: Record<string, number> = {};
  model.rows.forEach((r, i) => {
    if (r.kind === "task") y[r.task.id] = HEAD_H + i * ROW_H;
  });
  const height = HEAD_H + model.rows.length * ROW_H;

  const months: { label: string; x: number }[] = [];
  const weeks: { label: string; x: number }[] = [];
  for (let d = origin; d < origin + days; d++) {
    const dt = new Date(d * 86_400_000);
    if (dt.getUTCDate() === 1 || d === origin) months.push({ label: `${MONTHS[dt.getUTCMonth()]}/${dt.getUTCFullYear()}`, x: x(d) });
    if (dow(d) === 0) weeks.push({ label: String(dt.getUTCDate()).padStart(2, "0"), x: x(d) });
  }

  const arrows: { key: string; d: string; head: string }[] = [];
  for (const succ of all) {
    for (const pid of succ.task.predecessorIds) {
      const pred = model.dated.get(pid);
      if (!pred) continue;
      const x1 = x(pred.f + 1);
      const y1 = y[pred.task.id]! + ROW_H / 2;
      const x2 = x(succ.s);
      const y2 = y[succ.task.id]! + ROW_H / 2;
      const xm = x1 + 8;
      const path =
        x2 - 8 >= xm
          ? `M${x1},${y1} H${xm} V${y2} H${x2 - 1}`
          : `M${x1},${y1} H${xm} V${y2 > y1 ? y1 + ROW_H / 2 : y1 - ROW_H / 2} H${x2 - 8} V${y2} H${x2 - 1}`;
      arrows.push({ key: `${pid}-${succ.task.id}`, d: path, head: `${x2},${y2} ${x2 - 6},${y2 - 3.5} ${x2 - 6},${y2 + 3.5}` });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="bg-surface border border-border rounded-lg flex overflow-hidden" role="group" aria-label={t.simple.gantt.label}>
        <div className="shrink-0 border-r border-border" style={{ width: LABEL_W }}>
          <div className="bg-surface-muted border-b border-border" style={{ height: HEAD_H }} />
          {model.rows.map((r) =>
            r.kind === "group" ? (
              <div key={r.key} className="flex items-center px-3 text-label font-semibold bg-surface-muted border-b border-border" style={{ height: ROW_H }}>
                {r.label}
              </div>
            ) : (
              <div key={r.key} className="flex items-center gap-2 px-3 text-label border-b border-border min-w-0" style={{ height: ROW_H }}>
                <span className="num text-text-muted shrink-0 w-8">{r.task.code}</span>
                <span className="truncate">{r.task.name}</span>
              </div>
            ),
          )}
        </div>
        <div className="overflow-x-auto grow min-w-0" tabIndex={0} aria-label={t.simple.gantt.label}>
          <svg width={width} height={height} role="img" aria-label={t.simple.gantt.label} className="block">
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

            {all.map(({ task, s, f }) => {
              const bx = x(s);
              const bw = Math.max((f - s + 1) * DAY_W, 6);
              const by = y[task.id]! + (ROW_H - BAR_H) / 2;
              const pct = Math.min(100, Math.max(0, Number(task.percentComplete ?? 0)));
              const done = task.status === "completed";
              const cancelled = task.status === "cancelled";
              const late = task.overdue;
              const base = late ? "fill-critical-soft stroke-critical" : task.status === "not_started" ? "fill-surface stroke-text-muted" : "fill-accent-soft stroke-accent";
              const fill = late ? "fill-critical" : "fill-accent";
              const title = `${task.name}: ${fmtDate(task.plannedStart)} – ${fmtDate(task.plannedFinish)} · ${t.simple.categories[task.status]}${late ? ` · ${t.simple.overdue}` : ""}`;
              return (
                <g key={task.id} data-testid="gantt-bar" data-task={task.name} opacity={cancelled ? 0.45 : done ? 0.6 : 1}>
                  <title>{title}</title>
                  <rect x={bx} y={by} width={bw} height={BAR_H} rx={4} className={base} strokeWidth={1} strokeDasharray={cancelled ? "3 2" : undefined} />
                  {(done ? 100 : pct) > 0 && <rect x={bx} y={by} width={(bw * (done ? 100 : pct)) / 100} height={BAR_H} rx={4} className={fill} />}
                </g>
              );
            })}

            {arrows.map((a) => (
              <g key={a.key} data-testid="gantt-dep" className="text-text-muted">
                <path d={a.d} fill="none" className="stroke-text-muted" strokeWidth={1.25} />
                <polygon points={a.head} className="fill-text-muted" />
              </g>
            ))}

            <g aria-label={t.simple.gantt.today}>
              <line x1={x(today) + DAY_W / 2} x2={x(today) + DAY_W / 2} y1={HEAD_H - 4} y2={height} className="stroke-accent" strokeWidth={1.5} strokeDasharray="4 3" />
              <text x={x(today) + DAY_W / 2 + 4} y={16} className="fill-accent text-[11px] font-medium">
                {t.simple.gantt.today} · {fmtDate(isoFromDay(today))}
              </text>
            </g>
          </svg>
        </div>
      </div>
      <Undated tasks={model.undated} />
    </div>
  );
}

function Undated({ tasks }: { tasks: TaskDto[] }) {
  if (tasks.length === 0) return null;
  return (
    <div className="bg-surface border border-border rounded-lg px-4 py-3 flex flex-col gap-2">
      <h3 className="m-0 text-card-title">{t.simple.gantt.noDates}</h3>
      <ul className="m-0 pl-5 flex flex-col gap-1 text-label">
        {tasks.map((x) => (
          <li key={x.id}>
            <span className="num text-text-muted">{x.code}</span> {x.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
