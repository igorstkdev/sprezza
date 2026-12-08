import { useMemo, useState, type FormEvent } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { BACKLOG_ITEM_KINDS, BACKLOG_ITEM_KIND_LABELS, BACKLOG_ITEM_STATUS_LABELS, SPRINT_ITEM_OUTCOMES, type BacklogItemStatus } from "@sprezza/shared";
import { api } from "../../lib/api";
import { fmtNum } from "../../lib/format";
import { scrumUrl, useBacklog, useBacklogItem, useScrumAction, type BacklogItem, type ScrumOverview } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";

const STATUS_TONE: Record<BacklogItemStatus, "neutral" | "accent" | "good"> = {
  new: "neutral",
  refined: "accent",
  todo: "neutral",
  in_progress: "accent",
  done: "good",
  discarded: "neutral",
};
const OPEN_STATUSES: BacklogItemStatus[] = ["new", "refined", "todo", "in_progress"];

export const fmtEstimate = (v: number | null) => (v == null ? "—" : fmtNum(v, Number.isInteger(v) ? 0 : 1));

export function BacklogTab({ projectId, overview }: { projectId: string; overview: ScrumOverview }) {
  const q = useBacklog(projectId);
  const act = useScrumAction(projectId);
  const toast = useToast();
  const [editing, setEditing] = useState<BacklogItem | "new" | null>(null);
  const [defectOf, setDefectOf] = useState<BacklogItem | null>(null);
  const [filter, setFilter] = useState<"all" | "open">("all");
  const isPo = overview.myRoles.includes("po");
  const mode = overview.practices.estimation;

  const rows = useMemo(() => (q.data ?? []).filter((i) => filter === "all" || OPEN_STATUSES.includes(i.status)), [q.data, filter]);

  async function move(id: string, afterItemId: string | null) {
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/backlog/${id}/move`, { afterItemId }));
    if (r.ok) toast(t.scrum.itemMoved);
  }
  async function simple(id: string, path: "refine" | "discard", done: string) {
    if (path === "discard" && !window.confirm(t.scrum.confirmDiscard)) return;
    const r = await act.run(() => api("POST", `${scrumUrl(projectId)}/backlog/${id}/${path}`));
    if (r.ok) toast(done);
  }

  const columns: ColumnDef<BacklogItem, unknown>[] = [
      {
        header: t.scrum.colCode,
        accessorKey: "code",
        cell: (c) => <span className="num text-text-muted">{c.row.original.code}</span>,
      },
      {
        header: t.scrum.colTitle,
        accessorKey: "title",
        cell: (c) => {
          const i = c.row.original;
          const parent = i.defectOfItemId ? q.data?.find((x) => x.id === i.defectOfItemId) : null;
          return (
            <span className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setEditing(i)}
                className="bg-transparent border-0 p-0 text-left text-text cursor-pointer hover:text-accent transition-colors duration-150 ease-out"
              >
                {i.title}
              </button>
              <StatusPill>{BACKLOG_ITEM_KIND_LABELS[i.kind as keyof typeof BACKLOG_ITEM_KIND_LABELS] ?? i.kind}</StatusPill>
              {i.returnedCount > 0 && <StatusPill tone="warn">{t.scrum.returned(i.returnedCount)}</StatusPill>}
              {parent && <span className="text-caption text-text-muted">{t.scrum.defectOf(parent.code)}</span>}
            </span>
          );
        },
      },
      {
        header: t.scrum.colStatus,
        accessorKey: "status",
        cell: (c) => <StatusPill tone={STATUS_TONE[c.row.original.status]}>{BACKLOG_ITEM_STATUS_LABELS[c.row.original.status]}</StatusPill>,
      },
      ...(mode !== "none"
        ? [
            {
              header: () => <span className="block text-right">{t.scrum.colEstimate}</span>,
              id: "estimate",
              cell: (c) => <span className="num block text-right">{fmtEstimate(c.row.original.estimate)}</span>,
            } satisfies ColumnDef<BacklogItem, unknown>,
          ]
        : []),
      {
        header: t.scrum.colSprint,
        id: "sprint",
        cell: (c) => (c.row.original.sprintNumber ? <span className="num">{c.row.original.sprintNumber}</span> : <span className="text-text-muted">—</span>),
      },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => {
          const i = c.row.original;
          const idx = rows.findIndex((r) => r.id === i.id);
          return (
            <div className="flex justify-end gap-1">
              {isPo && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t.scrum.moveUp}: ${i.code}`}
                    disabled={idx <= 0 || act.busy}
                    onClick={() => void move(i.id, rows[idx - 2]?.id ?? null)}
                  >
                    <ArrowUp size={16} strokeWidth={1.5} aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t.scrum.moveDown}: ${i.code}`}
                    disabled={idx < 0 || idx >= rows.length - 1 || act.busy}
                    onClick={() => void move(i.id, rows[idx + 1]!.id)}
                  >
                    <ArrowDown size={16} strokeWidth={1.5} aria-hidden />
                  </Button>
                  {i.status === "new" && (
                    <Button size="sm" variant="ghost" aria-label={`${t.scrum.refine}: ${i.code}`} onClick={() => void simple(i.id, "refine", t.scrum.itemRefined)}>
                      {t.scrum.refine}
                    </Button>
                  )}
                  {(i.status === "new" || i.status === "refined") && (
                    <Button size="sm" variant="ghost" aria-label={`${t.scrum.discard}: ${i.code}`} onClick={() => void simple(i.id, "discard", t.scrum.itemDiscarded)}>
                      {t.scrum.discard}
                    </Button>
                  )}
                </>
              )}
              {i.status === "done" && (
                <Button size="sm" variant="ghost" aria-label={`${t.scrum.newDefect}: ${i.code}`} onClick={() => setDefectOf(i)}>
                  {t.scrum.newDefect}
                </Button>
              )}
              <Button size="sm" variant="ghost" aria-label={`${t.common.edit}: ${i.code}`} onClick={() => setEditing(i)}>
                {t.common.edit}
              </Button>
            </div>
          );
        },
      },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.scrum.backlogTitle}</h2>
        <div className="flex items-end gap-3">
          <SelectField
            label={t.scrum.filter}
            value={filter}
            onChange={(e) => setFilter(e.target.value as "all" | "open")}
            options={[
              { value: "all", label: t.scrum.filterAll },
              { value: "open", label: t.scrum.filterOpen },
            ]}
          />
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            {t.scrum.newItem}
          </Button>
        </div>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.scrum.backlogHint}</p>
      {act.error && <BlockedPanel error={act.error} />}
      {q.data && <DataGrid data={rows} columns={columns} empty={t.scrum.emptyBacklog} />}
      {editing && (
        <ItemDialog
          projectId={projectId}
          overview={overview}
          items={q.data ?? []}
          item={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {defectOf && <ItemDialog projectId={projectId} overview={overview} items={q.data ?? []} item={null} defectOf={defectOf} onClose={() => setDefectOf(null)} />}
    </>
  );
}

/** Item novo, edição ou defeito de um item Feito (SCR-19). O servidor valida tudo. */
function ItemDialog({
  projectId,
  overview,
  items,
  item,
  defectOf,
  onClose,
}: {
  projectId: string;
  overview: ScrumOverview;
  items: BacklogItem[];
  item: BacklogItem | null;
  defectOf?: BacklogItem;
  onClose: () => void;
}) {
  const act = useScrumAction(projectId);
  const toast = useToast();
  const detail = useBacklogItem(projectId, item?.id ?? null);
  const mode = overview.practices.estimation;
  const [f, setF] = useState({
    title: item?.title ?? "",
    kind: item?.kind ?? (defectOf ? "bug" : "story"),
    description: item?.description ?? "",
    criteria: item?.acceptanceCriteria ?? "",
    estimate: item?.estimate == null ? "" : String(item.estimate),
    parentId: item?.parentId ?? "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const estimate = f.estimate === "" ? null : Number(f.estimate);
    const body = {
      title: f.title,
      kind: f.kind,
      description: f.description || null,
      acceptanceCriteria: f.criteria || null,
      estimate,
      parentId: f.parentId || null,
    };
    const r = await act.run(() =>
      item
        ? api("PATCH", `${scrumUrl(projectId)}/backlog/${item.id}`, body)
        : api("POST", `${scrumUrl(projectId)}/backlog`, { ...body, ...(defectOf ? { defectOfItemId: defectOf.id } : {}) }),
    );
    if (r.ok) {
      toast(t.scrum.itemSaved);
      onClose();
    }
  }

  const title = item ? t.scrum.editItem : defectOf ? t.scrum.defectTitle : t.scrum.newItem;
  return (
    <Dialog open onClose={onClose} title={title} description={defectOf ? t.scrum.defectHint(defectOf.code) : undefined} width={560}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.scrum.itemTitle} value={f.title} onChange={set("title")} required />
        <div className="grid grid-cols-2 gap-4">
          <SelectField
            label={t.scrum.itemKind}
            value={f.kind}
            onChange={set("kind")}
            options={BACKLOG_ITEM_KINDS.map((k) => ({ value: k, label: BACKLOG_ITEM_KIND_LABELS[k] }))}
          />
          {mode === "points" && (
            <SelectField
              label={t.scrum.estimatePoints}
              value={f.estimate}
              onChange={set("estimate")}
              options={[{ value: "", label: t.scrum.noEstimate }, ...overview.practices.pointsSequence.map((p) => ({ value: String(p), label: String(p) }))]}
            />
          )}
          {mode === "hours" && <TextField label={t.scrum.estimateHours} type="number" min="0" step="0.5" value={f.estimate} onChange={set("estimate")} />}
        </div>
        <TextAreaField label={t.scrum.itemDescription} value={f.description} onChange={set("description")} />
        <TextAreaField label={t.scrum.itemCriteria} value={f.criteria} onChange={set("criteria")} />
        <SelectField
          label={t.scrum.itemParent}
          value={f.parentId}
          onChange={set("parentId")}
          options={[
            { value: "", label: t.scrum.noParent },
            ...items.filter((i) => i.id !== item?.id && i.status !== "discarded").map((i) => ({ value: i.id, label: `${i.code} · ${i.title}` })),
          ]}
        />
        {item && (
          <div className="flex flex-col gap-1">
            <span className="text-label">{t.scrum.history}</span>
            {detail.data && detail.data.history.length === 0 && <span className="text-caption text-text-muted">{t.scrum.noHistory}</span>}
            <ul className="m-0 pl-5 flex flex-col gap-0.5 text-caption text-text-muted">
              {(detail.data?.history ?? []).map((h) => (
                <li key={h.sprintId}>
                  {t.scrum.historyLine(
                    h.sprintNumber,
                    h.outcome && (SPRINT_ITEM_OUTCOMES as readonly string[]).includes(h.outcome) ? t.scrum.outcomes[h.outcome]! : t.scrum.inProgress,
                    h.addedMidSprint,
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {act.error && <BlockedPanel error={act.error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.scrum.cancel}</Button>
          <Button variant="primary" type="submit" disabled={act.busy}>
            {t.scrum.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
