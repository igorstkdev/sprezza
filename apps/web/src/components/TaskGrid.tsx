import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { Archive, ChevronDown, ChevronUp, GripVertical, Plus, Upload } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { api } from "../lib/api";
import { asRuleError } from "../lib/format";
import { adjustedMessage, withGroups, type SimpleStatus, type TaskDto, type TaskResult } from "../lib/tasks";
import type { Person } from "../pages/PersonsPage";
import { Button } from "./Button";
import { StatusPill } from "./StatusPill";
import { useToast } from "./Toast";
import { t } from "../i18n/pt-BR";

// Ordem das colunas da grade, usada ao colar do Excel a partir da coluna focada.
const PASTE_FIELDS = ["code", "name", "group", "responsible", "start", "finish", "status", "percent", "after", "notes"] as const;

const field =
  "w-full h-8 px-2 rounded-sm border border-transparent bg-transparent text-label text-text transition-colors duration-150 ease-out " +
  "hover:border-border focus:outline-none focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent-soft";
const iconBtn =
  "inline-flex items-center justify-center size-7 rounded-sm border border-transparent bg-transparent text-text-muted cursor-pointer " +
  "transition-colors duration-150 ease-out hover:enabled:bg-surface-muted hover:enabled:text-text disabled:opacity-40 disabled:cursor-not-allowed";

interface Props {
  projectId: string;
  tasks: TaskDto[];
  statuses: SimpleStatus[];
  persons: Person[];
  onError: (e: RuleErrorBody | null) => void;
  onWarning: (messages: string[]) => void;
  onImport: () => void;
}

export function TaskGrid({ projectId, tasks, statuses, persons, onError, onWarning, onImport }: Props) {
  const qc = useQueryClient();
  const toast = useToast();
  // Muda a cada recusa para devolver os campos ao valor gravado.
  const [version, setVersion] = useState(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["tasks", projectId] });
    void qc.invalidateQueries({ queryKey: ["alerts"] });
    void qc.invalidateQueries({ queryKey: ["projects"] });
  };
  const fail = (e: unknown) => {
    onError(asRuleError(e));
    setVersion((v) => v + 1);
    refresh();
  };
  const done = (r: { adjusted: TaskDto[] }) => {
    onError(null);
    const msg = adjustedMessage(tasks, r.adjusted);
    onWarning(msg ? [msg] : []);
    refresh();
  };

  const patch = useMutation({
    mutationFn: (v: { id: string; body: Record<string, unknown> }) => api<TaskResult>("PATCH", `/api/projects/${projectId}/tasks/${v.id}`, v.body),
    onSuccess: done,
    onError: fail,
  });
  const create = useMutation({
    mutationFn: (name: string) => api<TaskResult>("POST", `/api/projects/${projectId}/tasks`, { name }),
    onSuccess: (r) => {
      done(r);
      setNewName("");
      toast(t.simple.taskAdded);
    },
    onError: fail,
  });
  const move = useMutation({
    mutationFn: (v: { id: string; after: string | null }) => api<TaskDto>("POST", `/api/projects/${projectId}/tasks/${v.id}/move`, { afterTaskId: v.after }),
    onSuccess: () => {
      onError(null);
      refresh();
    },
    onError: fail,
  });
  const archive = useMutation({
    mutationFn: (id: string) => api("DELETE", `/api/projects/${projectId}/tasks/${id}`),
    onSuccess: () => {
      onError(null);
      onWarning([]);
      toast(t.common.archived);
      refresh();
    },
    onError: fail,
  });
  const paste = useMutation({
    mutationFn: (v: { rows: string[][]; mapping: Record<string, number> }) => api<{ created: number; adjusted: number }>("POST", `/api/projects/${projectId}/import`, v),
    onSuccess: (r) => {
      done({ adjusted: [] });
      if (r.adjusted > 0) onWarning([t.simple.adjustedCount(r.adjusted)]);
      toast(t.simple.imported(r.created));
    },
    onError: fail,
  });

  const save = (task: TaskDto, body: Record<string, unknown>) => patch.mutate({ id: task.id, body });

  function moveTo(from: number, to: number) {
    if (from === to || to < 0 || to >= tasks.length) return;
    const after = to > from ? tasks[to]!.id : to === 0 ? null : tasks[to - 1]!.id;
    move.mutate({ id: tasks[from]!.id, after });
  }

  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    if (!/[\t\n]/.test(text)) return; // uma célula só: colagem normal
    e.preventDefault();
    const origin = (e.target as HTMLElement).closest("[data-field]")?.getAttribute("data-field") ?? "name";
    const start = Math.max(0, PASTE_FIELDS.indexOf(origin as (typeof PASTE_FIELDS)[number]));
    const rows = text.split("\n").map((l) => l.split("\t"));
    const width = Math.max(...rows.map((r) => r.length));
    const mapping: Record<string, number> = {};
    for (let i = 0; i < width; i++) {
      const f = PASTE_FIELDS[start + i];
      if (f) mapping[f] = i;
    }
    paste.mutate({ rows, mapping });
  }

  const personOptions = (task: TaskDto) => {
    const list = persons.map((p) => ({ value: p.id, label: p.name }));
    if (task.responsiblePersonId && !persons.some((p) => p.id === task.responsiblePersonId)) {
      list.push({ value: task.responsiblePersonId, label: task.responsibleName ?? "" });
    }
    return [{ value: "", label: t.simple.none }, ...list];
  };

  const columns: ColumnDef<TaskDto, unknown>[] = [
    { id: "handle", size: 32, header: () => <span className="sr-only">{t.simple.drag}</span>, cell: () => null },
    {
      id: "code",
      size: 44,
      header: t.simple.number,
      cell: (c) => <span className="num text-text-muted px-1">{c.row.original.code}</span>,
    },
    {
      id: "name",
      size: 230,
      header: t.simple.task,
      cell: (c) => {
        const task = c.row.original;
        return (
          <div className="flex items-center gap-2">
            <input
              key={`${task.id}:name:${task.name}:${version}`}
              data-field="name"
              aria-label={`${t.simple.task} ${task.code}`}
              className={field}
              defaultValue={task.name}
              {...commitProps(task.name, (v) => v.trim() !== "" && save(task, { name: v }))}
            />
            {task.overdue && <StatusPill tone="critical">{t.simple.overdue}</StatusPill>}
          </div>
        );
      },
    },
    {
      id: "group",
      size: 130,
      header: t.simple.group,
      cell: (c) => {
        const task = c.row.original;
        return (
          <input
            key={`${task.id}:group:${task.groupName}:${version}`}
            data-field="group"
            aria-label={`${t.simple.group} ${task.code}`}
            className={field}
            defaultValue={task.groupName ?? ""}
            {...commitProps(task.groupName ?? "", (v) => save(task, { groupName: v.trim() || null }))}
          />
        );
      },
    },
    {
      id: "responsible",
      size: 150,
      header: t.simple.responsible,
      cell: (c) => {
        const task = c.row.original;
        return (
          <select
            data-field="responsible"
            aria-label={`${t.simple.responsible} ${task.code}`}
            className={field}
            value={task.responsiblePersonId ?? ""}
            onChange={(e) => save(task, { responsiblePersonId: e.target.value || null })}
          >
            {personOptions(task).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        );
      },
    },
    ...(["start", "finish"] as const).map(
      (f): ColumnDef<TaskDto, unknown> => ({
        id: f,
        size: 128,
        header: f === "start" ? t.simple.start : t.simple.finish,
        cell: (c) => {
          const task = c.row.original;
          const value = (f === "start" ? task.plannedStart : task.plannedFinish) ?? "";
          return (
            <input
              key={`${task.id}:${f}:${value}:${version}`}
              data-field={f}
              type="date"
              aria-label={`${f === "start" ? t.simple.start : t.simple.finish} ${task.code}`}
              className={`${field} num`}
              defaultValue={value}
              {...commitProps(value, (v) => save(task, { [f === "start" ? "plannedStart" : "plannedFinish"]: v || null }))}
            />
          );
        },
      }),
    ),
    {
      id: "status",
      size: 150,
      header: t.simple.status,
      cell: (c) => {
        const task = c.row.original;
        return (
          <select
            data-field="status"
            aria-label={`${t.simple.status} ${task.code}`}
            className={field}
            value={task.simpleStatusId ?? ""}
            onChange={(e) => save(task, { simpleStatusId: e.target.value })}
          >
            {!task.simpleStatusId && <option value="">{task.statusName ?? ""}</option>}
            {statuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        );
      },
    },
    {
      id: "percent",
      size: 76,
      header: () => <span className="block text-right">{t.simple.percent}</span>,
      cell: (c) => {
        const task = c.row.original;
        const value = task.percentComplete == null ? "" : String(Number(task.percentComplete));
        return (
          <input
            key={`${task.id}:percent:${value}:${version}`}
            data-field="percent"
            type="number"
            min={0}
            max={100}
            step={1}
            aria-label={`${t.simple.percent} ${task.code}`}
            className={`${field} num text-right`}
            defaultValue={value}
            {...commitProps(value, (v) => save(task, { percentComplete: v === "" ? null : Number(v) }))}
          />
        );
      },
    },
    {
      id: "after",
      size: 160,
      header: t.simple.after,
      cell: (c) => {
        const task = c.row.original;
        return (
          <PredecessorCell
            key={`${task.id}:after:${task.predecessorIds.join(",")}:${version}`}
            task={task}
            others={tasks.filter((x) => x.id !== task.id)}
            onCommit={(ids) => save(task, { predecessorIds: ids })}
          />
        );
      },
    },
    {
      id: "notes",
      size: 180,
      header: t.simple.notes,
      cell: (c) => {
        const task = c.row.original;
        return (
          <input
            key={`${task.id}:notes:${task.notes}:${version}`}
            data-field="notes"
            aria-label={`${t.simple.notes} ${task.code}`}
            className={field}
            defaultValue={task.notes ?? ""}
            {...commitProps(task.notes ?? "", (v) => save(task, { notes: v.trim() || null }))}
          />
        );
      },
    },
    {
      id: "actions",
      size: 80,
      header: () => <span className="sr-only">{t.common.actions}</span>,
      cell: () => null,
    },
  ];

  const table = useReactTable({ data: tasks, columns, getCoreRowModel: getCoreRowModel(), getRowId: (r) => r.id });
  const rowById = new Map(table.getRowModel().rows.map((r) => [r.id, r]));
  const total = table.getAllLeafColumns().reduce((s, c) => s + c.getSize(), 0);

  function onRowKey(e: KeyboardEvent<HTMLTableRowElement>, index: number) {
    if (!e.altKey) return;
    if (e.key === "ArrowUp") {
      e.preventDefault();
      moveTo(index, index - 1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      moveTo(index, index + 1);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <p className="m-0 text-caption text-text-muted">{t.simple.pasteHint}</p>
        <Button size="sm" onClick={onImport}>
          <Upload size={14} strokeWidth={1.5} aria-hidden /> {t.simple.importSheet}
        </Button>
      </div>
      <div onPaste={onPaste} className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table aria-label={t.simple.gridLabel} className="border-separate border-spacing-0 table-fixed" style={{ width: total, minWidth: "100%" }}>
          <colgroup>
            {table.getAllLeafColumns().map((c) => (
              <col key={c.id} style={{ width: c.getSize() }} />
            ))}
          </colgroup>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => (
                  <th key={h.id} className="text-left text-caption font-medium text-text-muted bg-surface-muted px-2 py-2 border-b border-border">
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {tasks.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-3 py-6 text-center text-text-muted border-b border-border">
                  {t.simple.empty}
                </td>
              </tr>
            )}
            {withGroups(tasks).map((row) => {
              if (row.kind === "group") {
                return (
                  <tr key={row.key}>
                    <th scope="colgroup" colSpan={columns.length} className="text-left text-label font-semibold bg-surface-muted px-3 py-1.5 border-b border-border">
                      {row.label}
                    </th>
                  </tr>
                );
              }
              const r = rowById.get(row.task.id);
              if (!r) return null;
              const task = row.task;
              return (
                <tr
                  key={row.key}
                  ref={(el) => {
                    if (el) rowRefs.current.set(task.id, el);
                    else rowRefs.current.delete(task.id);
                  }}
                  data-task-id={task.id}
                  onKeyDown={(e) => onRowKey(e, row.index)}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setOverId(task.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = tasks.findIndex((x) => x.id === dragId);
                    setDragId(null);
                    setOverId(null);
                    if (from >= 0) moveTo(from, row.index);
                  }}
                  className={`group ${overId === task.id && dragId !== task.id ? "bg-accent-soft" : ""} ${dragId === task.id ? "opacity-50" : ""}`}
                >
                  {r.getVisibleCells().map((c) => (
                    <td key={c.id} className="px-1 py-0.5 border-b border-border align-middle group-hover:bg-surface-muted transition-colors duration-150">
                      {c.column.id === "handle" ? (
                        <span
                          draggable
                          title={t.simple.drag}
                          aria-label={t.simple.drag}
                          className="inline-flex items-center justify-center size-7 text-text-muted cursor-grab"
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", task.id);
                            const el = rowRefs.current.get(task.id);
                            if (el) e.dataTransfer.setDragImage(el, 0, 0);
                            setDragId(task.id);
                          }}
                          onDragEnd={() => {
                            setDragId(null);
                            setOverId(null);
                          }}
                        >
                          <GripVertical size={14} strokeWidth={1.5} aria-hidden />
                        </span>
                      ) : c.column.id === "actions" ? (
                        <div className="flex justify-end gap-0.5">
                          <button type="button" className={iconBtn} aria-label={`${t.simple.moveUp} ${task.code}`} disabled={row.index === 0} onClick={() => moveTo(row.index, row.index - 1)}>
                            <ChevronUp size={16} strokeWidth={1.5} aria-hidden />
                          </button>
                          <button type="button" className={iconBtn} aria-label={`${t.simple.moveDown} ${task.code}`} disabled={row.index === tasks.length - 1} onClick={() => moveTo(row.index, row.index + 1)}>
                            <ChevronDown size={16} strokeWidth={1.5} aria-hidden />
                          </button>
                          <button type="button" className={`${iconBtn} hover:enabled:text-critical`} aria-label={`${t.simple.archiveTask} ${task.code}`} onClick={() => archive.mutate(task.id)}>
                            <Archive size={16} strokeWidth={1.5} aria-hidden />
                          </button>
                        </div>
                      ) : (
                        flexRender(c.column.columnDef.cell, c.getContext())
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
            <tr>
              <td />
              <td className="px-1 py-1.5 text-text-muted">
                <Plus size={14} strokeWidth={1.5} aria-hidden className="mx-1" />
              </td>
              <td colSpan={columns.length - 2} className="px-1 py-1.5">
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newName.trim()) create.mutate(newName.trim());
                  }}
                >
                  <input
                    data-field="name"
                    aria-label={t.simple.addTaskPlaceholder}
                    placeholder={t.simple.addTaskPlaceholder}
                    className={`${field} max-w-[260px]`}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                  <Button size="sm" type="submit" disabled={!newName.trim() || create.isPending}>
                    {t.simple.addTask}
                  </Button>
                </form>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Salva ao sair do campo ou no Enter; Esc devolve o valor gravado. */
function commitProps(current: string, commit: (value: string) => void) {
  return {
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
      if (e.target.value !== current) commit(e.target.value);
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") e.currentTarget.blur();
      if (e.key === "Escape") {
        e.currentTarget.value = current;
        e.currentTarget.blur();
      }
    },
  };
}

/** Multisseleção das tarefas anteriores ("Depois de"); grava ao fechar. */
function PredecessorCell({ task, others, onCommit }: { task: TaskDto; others: TaskDto[]; onCommit: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>(task.predecessorIds);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const close = (commit: boolean) => {
    setOpen(false);
    const same = picked.length === task.predecessorIds.length && picked.every((p) => task.predecessorIds.includes(p));
    if (commit && !same) onCommit(picked);
    else setPicked(task.predecessorIds);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const n = e.target as Node;
      if (!panel.current?.contains(n) && !btn.current?.contains(n)) close(true);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  });

  const label = others
    .filter((o) => picked.includes(o.id))
    .map((o) => o.code)
    .join(", ");
  return (
    <>
      <button
        ref={btn}
        type="button"
        data-field="after"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${t.simple.after} ${task.code}`}
        className={`${field} num text-left cursor-pointer truncate`}
        onClick={() => {
          if (open) return close(true);
          const r = btn.current!.getBoundingClientRect();
          setPos({ top: r.bottom + 4, left: r.left });
          setOpen(true);
        }}
      >
        {label || <span className="text-text-muted">—</span>}
      </button>
      {open && (
        <div
          ref={panel}
          role="dialog"
          aria-label={t.simple.choosePredecessors}
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-30 w-72 max-h-64 overflow-auto bg-surface border border-border rounded-md shadow-float p-1"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              close(false);
              btn.current?.focus();
            }
            if (e.key === "Enter") {
              e.preventDefault();
              close(true);
              btn.current?.focus();
            }
          }}
        >
          {others.length === 0 && <p className="m-0 px-2 py-2 text-label text-text-muted">{t.simple.noOtherTasks}</p>}
          {others.map((o) => (
            <label key={o.id} className="flex items-center gap-2 px-2 py-1.5 rounded-sm text-label cursor-pointer hover:bg-surface-muted">
              <input
                type="checkbox"
                className="accent-accent"
                checked={picked.includes(o.id)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.id] : p.filter((x) => x !== o.id)))}
              />
              <span className="num text-text-muted">{o.code}</span>
              <span className="truncate">{o.name}</span>
            </label>
          ))}
        </div>
      )}
    </>
  );
}
