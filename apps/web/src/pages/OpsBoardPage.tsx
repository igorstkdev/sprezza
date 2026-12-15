// Fatia 11: um Quadro Operacional (§6.2): Kanban, cartão, GUT, conversão em
// projeto, métricas e configuração. Tudo que é regra (WIP, papel, métricas)
// vem do servidor; recusas aparecem no BlockedPanel.
import { isPmoRole } from "@sprezza/shared";
import { useState, type DragEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ISSUE_PRIORITY_LABELS,
  OPS_BOARD_ROLES,
  OPS_BOARD_ROLE_LABELS,
  OPS_CARD_PRIORITIES,
  type OpsBoardRole,
  type OpsCardPriority,
  type RuleErrorBody,
} from "@sprezza/shared";
import { ChevronLeft, ChevronRight, FolderKanban } from "lucide-react";
import { BackButton } from "../components/BackButton";
import { TypeChip } from "../components/brand";
import { ProjectLinkField } from "./OpsBoardsPage";
import type { Project } from "./ProjectsPage";
import { PageHeader } from "../layout/AppLayout";
import { api } from "../lib/api";
import { asRuleError, fmtDate } from "../lib/format";
import { useSession } from "../lib/session";
import { useOpsBoard, useOpsMetrics, useOpsMutation, type OpsBoard, type OpsCard, type OpsColumn } from "../lib/ops";
import { Button } from "../components/Button";
import { BlockedPanel } from "../components/BlockedPanel";
import { Dialog } from "../components/Dialog";
import { KpiCard } from "../components/KpiCard";
import { StatusPill } from "../components/StatusPill";
import { SelectField, TextField } from "../components/TextField";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";
import type { Person } from "./PersonsPage";

const o = t.ops;
type Tab = "board" | "metrics" | "settings";
const priorityTone: Record<OpsCardPriority, "neutral" | "accent" | "warn" | "critical"> = {
  low: "neutral",
  medium: "accent",
  high: "warn",
  critical: "critical",
};
const priorityOptions = OPS_CARD_PRIORITIES.map((p) => ({ value: p, label: ISSUE_PRIORITY_LABELS[p] }));

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const splitTags = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function OpsBoardPage() {
  const { id = "" } = useParams();
  const board = useOpsBoard(id);
  const [tab, setTab] = useState<Tab>("board");
  const b = board.data;
  const tabs: Tab[] = b?.canConfigure ? ["board", "metrics", "settings"] : ["board", "metrics"];
  const label = { board: o.tabBoard, metrics: o.tabMetrics, settings: o.tabSettings };

  return (
    <>
      <BackButton fallback="/quadros" label={o.back} />
      {board.error && <BlockedPanel error={asRuleError(board.error)} />}
      {board.isLoading && <p className="m-0 text-text-muted">{t.common.loading}</p>}
      {b && (
        <>
          <PageHeader
            title={b.name}
            before={
              <div className="flex flex-wrap items-center gap-2">
                <TypeChip type="ops" />
                {b.project ? (
                  <Link
                    to={`/projetos/${b.project.id}`}
                    className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-pill bg-surface-muted text-caption font-medium text-text no-underline hover:underline"
                    title={t.ui.boards.openProject}
                  >
                    <FolderKanban size={13} aria-hidden className="text-text-muted" />
                    {t.ui.boards.linkedTo} <span className="num">{b.project.code}</span> {b.project.name}
                  </Link>
                ) : (
                  <span className="text-caption text-text-muted">{t.ui.boards.independent}</span>
                )}
              </div>
            }
            subtitle={[b.department, b.wipEffective ? (b.policyWip ? o.wipByPolicy : o.wipOn) : o.wipOff].filter(Boolean).join(" · ")}
          />
          {!b.canWork && <p className="m-0 text-caption text-text-muted">{o.readOnly}</p>}
          <div role="tablist" aria-label={b.name} className="flex gap-1 border-b border-border">
            {tabs.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className="h-10 px-4 -mb-px bg-transparent border-0 border-b-2 border-transparent text-body text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:text-text aria-selected:text-accent aria-selected:border-accent aria-selected:font-medium"
              >
                {label[k]}
              </button>
            ))}
          </div>
          {tab === "board" && <BoardView board={b} />}
          {tab === "metrics" && <MetricsView boardId={b.id} />}
          {tab === "settings" && b.canConfigure && <SettingsView board={b} />}
        </>
      )}
    </>
  );
}

// ---------- Kanban ----------

function BoardView({ board }: { board: OpsBoard }) {
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [open, setOpen] = useState<OpsCard | "new" | null>(null);
  const move = useOpsMutation(board.id, (v: { cardId: string; columnId: string }) =>
    api("POST", `/api/ops-cards/${v.cardId}/move`, { columnId: v.columnId }),
  );

  async function moveTo(cardId: string, column: OpsColumn) {
    setError(null);
    try {
      await move.mutateAsync({ cardId, columnId: column.id });
      toast(o.moved(column.name));
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  function onDrop(e: DragEvent, column: OpsColumn) {
    e.preventDefault();
    setOver(null);
    const cardId = e.dataTransfer.getData("text/plain");
    setDragging(null);
    const card = board.columns.flatMap((c) => c.cards).find((c) => c.id === cardId);
    if (card && card.columnId !== column.id) void moveTo(cardId, column);
  }

  const today = localToday();
  return (
    <div className="flex flex-col gap-3">
      {board.canWork && (
        <div>
          <Button variant="primary" onClick={() => setOpen("new")}>
            {o.newCard}
          </Button>
        </div>
      )}
      {error && <BlockedPanel error={error} />}
      <div className="flex gap-3 overflow-x-auto pb-2 items-start" data-testid="ops-board">
        {board.columns.map((col) => (
          <section
            key={col.id}
            aria-label={col.name}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              setOver(col.id);
            }}
            onDragLeave={() => setOver((x) => (x === col.id ? null : x))}
            onDrop={(e) => onDrop(e, col)}
            className={
              "flex flex-col gap-2 w-[280px] shrink-0 rounded-lg border p-2.5 transition-colors duration-200 ease-out " +
              (over === col.id ? "border-accent bg-accent-soft" : "border-border bg-surface-muted")
            }
          >
            <header className="flex items-center justify-between gap-2 px-1 pb-1">
              <h2 className="m-0 text-card-title truncate">{col.name}</h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {col.isDone && <span className="text-caption text-text-muted">{o.doneTag}</span>}
                <span
                  className={`text-label num ${col.overLimit ? "text-critical" : col.atLimit ? "text-warn" : "text-text-muted"}`}
                  title={col.overLimit ? o.overLimit : undefined}
                  data-testid="col-count"
                >
                  {o.columnCount(col.count, col.wipLimit)}
                </span>
              </div>
            </header>
            {col.overLimit && <StatusPill tone="critical">{o.overLimit}</StatusPill>}
            <ul className="m-0 p-0 list-none flex flex-col gap-2 min-h-12">
              {col.cards.map((card) => (
                <CardTile
                  key={card.id}
                  card={card}
                  board={board}
                  today={today}
                  onOpen={() => setOpen(card)}
                  onMove={(c) => void moveTo(card.id, c)}
                  onDragStart={() => setDragging(card.id)}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {open === "new" && <CardDialog board={board} card={null} onClose={() => setOpen(null)} />}
      {open && open !== "new" && <CardDialog board={board} card={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function CardTile({
  card,
  board,
  today,
  onOpen,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  card: OpsCard;
  board: OpsBoard;
  today: string;
  onOpen: () => void;
  onMove: (c: OpsColumn) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const movable = board.canWork && !card.convertedProject;
  const overdue = !!card.dueDate && card.dueDate < today && !board.columns.find((c) => c.id === card.columnId)?.isDone;
  return (
    <li
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", card.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      data-testid="ops-card"
      className={
        "flex flex-col gap-1.5 bg-surface border border-border rounded-md px-3 py-2.5 " +
        (movable ? "cursor-grab active:cursor-grabbing" : "") +
        (card.convertedProject ? " opacity-70" : "")
      }
    >
      <button
        type="button"
        onClick={onOpen}
        className="text-left bg-transparent border-0 p-0 text-body font-medium text-text cursor-pointer rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
      >
        {card.title}
      </button>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusPill tone={priorityTone[card.priority]}>{ISSUE_PRIORITY_LABELS[card.priority]}</StatusPill>
        {card.gut !== null && (
          <span className="text-caption num text-text-muted">
            {o.gut} {card.gut}
          </span>
        )}
        {card.dueDate && (
          <span className={`text-caption num ${overdue ? "text-critical" : "text-text-muted"}`}>
            {fmtDate(card.dueDate)}
            {overdue && ` · ${o.overdue}`}
          </span>
        )}
      </div>
      {(card.ownerName || card.requester) && (
        <span className="text-caption text-text-muted">
          {[card.ownerName, card.requester && `${o.requester}: ${card.requester}`].filter(Boolean).join(" · ")}
        </span>
      )}
      {card.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {card.tags.map((tag) => (
            <span key={tag} className="px-1.5 h-5 inline-flex items-center rounded-sm bg-surface-muted text-caption text-text-muted">
              {tag}
            </span>
          ))}
        </div>
      )}
      {card.convertedProject && (
        <Link to={`/projetos/${card.convertedProject.id}`} className="text-caption text-accent">
          {o.convertedTo(card.convertedProject.code)}
        </Link>
      )}
      {movable && (
        <select
          aria-label={`${o.moveTo}: ${card.title}`}
          value=""
          onChange={(e) => {
            const c = board.columns.find((x) => x.id === e.target.value);
            if (c) onMove(c);
          }}
          className="h-7 px-1.5 rounded-sm border border-border bg-surface text-caption text-text-muted focus:outline-none focus:border-accent"
        >
          <option value="">{o.moveTo}…</option>
          {board.columns
            .filter((c) => c.id !== card.columnId)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
      )}
    </li>
  );
}

// ---------- cartão ----------

function CardDialog({ board, card, onClose }: { board: OpsBoard; card: OpsCard | null; onClose: () => void }) {
  const toast = useToast();
  const { can } = useSession();
  const editable = board.canWork && !card?.convertedProject;
  const [title, setTitle] = useState(card?.title ?? "");
  const [requester, setRequester] = useState(card?.requester ?? "");
  const [ownerId, setOwnerId] = useState(card?.ownerPersonId ?? "");
  const [priority, setPriority] = useState<OpsCardPriority>(card?.priority ?? "medium");
  const [due, setDue] = useState(card?.dueDate ?? "");
  const [tags, setTags] = useState((card?.tags ?? []).join(", "));
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [mode, setMode] = useState<"edit" | "archive" | "convert">("edit");
  const save = useOpsMutation(board.id, (body: object) =>
    card ? api("PATCH", `/api/ops-cards/${card.id}`, body) : api("POST", `/api/ops-boards/${board.id}/cards`, body),
  );
  const archive = useOpsMutation(board.id, () => api("DELETE", `/api/ops-cards/${card!.id}`));
  const members = board.members.filter((m) => m.active);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await save.mutateAsync({
        title,
        requester: requester.trim() || null,
        ownerPersonId: ownerId || null,
        priority,
        dueDate: due || null,
        tags: splitTags(tags),
      });
      toast(o.saved);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  if (mode === "convert" && card) return <ConvertDialog board={board} card={card} onClose={onClose} />;
  if (mode === "archive" && card) {
    return (
      <Dialog open onClose={onClose} title={o.archiveCard} description={o.archiveCardConfirm(card.title)}>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={() => setMode("edit")}>{t.common.cancel}</Button>
          <Button
            variant="danger"
            disabled={archive.isPending}
            onClick={async () => {
              try {
                await archive.mutateAsync(undefined);
                toast(o.archived);
                onClose();
              } catch (err) {
                setError(asRuleError(err));
              }
            }}
          >
            {o.archiveCard}
          </Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title={card ? (editable ? o.editCard : card.title) : o.newCard} width={560}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {card?.convertedProject && (
          <p className="m-0 text-caption text-text-muted">
            <Link to={`/projetos/${card.convertedProject.id}`} className="text-accent">
              {o.convertedTo(card.convertedProject.code)}
            </Link>
          </p>
        )}
        <fieldset disabled={!editable} className="m-0 p-0 border-0 flex flex-col gap-4">
          <TextField label={o.cardTitle} value={title} onChange={(e) => setTitle(e.target.value)} required />
          <div className="grid grid-cols-2 gap-4">
            <TextField label={o.requester} value={requester} onChange={(e) => setRequester(e.target.value)} />
            <SelectField
              label={o.cardOwner}
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              options={[{ value: "", label: o.noOwner }, ...members.map((m) => ({ value: m.personId, label: m.name }))]}
            />
            <SelectField
              label={o.priority}
              value={priority}
              onChange={(e) => setPriority(e.target.value as OpsCardPriority)}
              options={priorityOptions}
            />
            <TextField label={o.dueDate} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
          <TextField label={o.tags} hint={o.tagsHint} value={tags} onChange={(e) => setTags(e.target.value)} />
        </fieldset>
        {error && <BlockedPanel error={error} />}
        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex gap-2">
            {card && editable && (
              <Button variant="danger" size="sm" onClick={() => setMode("archive")}>
                {o.archiveCard}
              </Button>
            )}
            {card && !card.convertedProject && can("createProject") && (
              <Button size="sm" onClick={() => setMode("convert")}>
                {o.convert}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button onClick={onClose}>{t.common.cancel}</Button>
            {editable && (
              <Button type="submit" variant="primary" disabled={save.isPending}>
                {card ? t.common.save : o.newCard}
              </Button>
            )}
          </div>
        </div>
      </form>
      {card && <GutSection board={board} card={card} editable={editable} />}
    </Dialog>
  );
}

function GutSection({ board, card, editable }: { board: OpsBoard; card: OpsCard; editable: boolean }) {
  const toast = useToast();
  const [g, setG] = useState(card.gutDetail ?? { gravity: 3, urgency: 3, trend: 3 });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const save = useOpsMutation(board.id, (body: object) => api<{ score: number }>("POST", `/api/ops-cards/${card.id}/gut`, body));
  const levels = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4" aria-label={o.gutTitle}>
      <div className="flex items-baseline justify-between">
        <h3 className="m-0 text-label">{o.gutTitle}</h3>
        <span className="text-label num">{card.gut === null ? "—" : `${o.gut} ${card.gut}`}</span>
      </div>
      <fieldset disabled={!editable} className="m-0 p-0 border-0 grid grid-cols-3 gap-3">
        {(["gravity", "urgency", "trend"] as const).map((k) => (
          <SelectField key={k} label={o[k]} value={String(g[k])} onChange={(e) => setG({ ...g, [k]: Number(e.target.value) })} options={levels} />
        ))}
      </fieldset>
      {error && <BlockedPanel error={error} />}
      {editable && (
        <div className="flex justify-end">
          <Button
            size="sm"
            disabled={save.isPending}
            onClick={async () => {
              setError(null);
              try {
                await save.mutateAsync(g);
                toast(o.saved);
              } catch (err) {
                setError(asRuleError(err));
              }
            }}
          >
            {o.saveGut}
          </Button>
        </div>
      )}
    </section>
  );
}

function ConvertDialog({ board, card, onClose }: { board: OpsBoard; card: OpsCard; onClose: () => void }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { session } = useSession();
  const isPmo = isPmoRole(session?.user.globalRole ?? "viewer");
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const [kind, setKind] = useState<"simple" | "traditional">("simple");
  const [code, setCode] = useState("");
  const [name, setName] = useState(card.title);
  const [responsibleId, setResponsibleId] = useState(card.ownerPersonId ?? "");
  const [sponsorId, setSponsorId] = useState("");
  const [start, setStart] = useState("");
  const [tags, setTags] = useState(card.tags.join(", "));
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const convert = useOpsMutation(board.id, (body: object) => api<{ id: string }>("POST", `/api/ops-cards/${card.id}/convert`, body));
  const people = (persons.data ?? []).map((p) => ({ value: p.id, label: p.name }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const common = { code, name, type: kind, department: board.department, tags: splitTags(tags) };
    const body =
      kind === "simple"
        ? { ...common, ...(isPmo && responsibleId ? { responsiblePersonId: responsibleId } : {}) }
        : {
            ...common,
            sponsorPersonId: sponsorId || null,
            startDate: start || null,
            ...(isPmo && responsibleId ? { managerPersonId: responsibleId } : {}),
          };
    try {
      const p = await convert.mutateAsync(body);
      toast(o.converted);
      navigate(`/projetos/${p.id}`);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={o.convertTitle} description={o.convertHint} width={560}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset className="m-0 p-0 border-0 grid grid-cols-2 gap-3">
          <legend className="p-0 mb-1.5 text-label">{t.newProject.type}</legend>
          {(["simple", "traditional"] as const).map((k) => (
            <label
              key={k}
              className={
                "flex flex-col gap-0.5 p-3 rounded-md border cursor-pointer transition-colors duration-150 ease-out has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent " +
                (kind === k ? "border-accent bg-accent-soft" : "border-border-strong bg-surface hover:bg-surface-muted")
              }
            >
              <input type="radio" name="convert-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              <span className="font-medium">{t.newProject[k]}</span>
              <span className="text-caption text-text-muted">{t.newProject[`${k}Hint` as const]}</span>
            </label>
          ))}
        </fieldset>
        <div className="grid grid-cols-[1fr_2fr] gap-4">
          <TextField label={t.projects3.code} value={code} onChange={(e) => setCode(e.target.value)} required />
          <TextField label={t.projects3.name} value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        {isPmo && (
          <SelectField
            label={kind === "traditional" ? t.newProject.manager : t.projects3.responsible}
            value={responsibleId}
            onChange={(e) => setResponsibleId(e.target.value)}
            required
            options={[{ value: "", label: kind === "traditional" ? t.newProject.chooseManager : t.projects3.chooseResponsible }, ...people]}
          />
        )}
        {kind === "traditional" && (
          <div className="grid grid-cols-2 gap-4">
            <SelectField
              label={t.newProject.sponsor}
              value={sponsorId}
              onChange={(e) => setSponsorId(e.target.value)}
              required
              options={[{ value: "", label: t.newProject.chooseSponsor }, ...people]}
            />
            <TextField label={t.newProject.startDate} type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
          </div>
        )}
        <TextField label={o.tags} hint={o.tagsHint} value={tags} onChange={(e) => setTags(e.target.value)} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={convert.isPending}>
            {o.convert}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------- métricas ----------

function MetricsView({ boardId }: { boardId: string }) {
  const m = useOpsMetrics(boardId);
  if (m.error) return <BlockedPanel error={asRuleError(m.error)} />;
  if (!m.data) return <p className="m-0 text-text-muted">{t.common.loading}</p>;
  const d = m.data;
  const max = Math.max(1, ...d.throughput.map((w) => w.count));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4" data-testid="ops-metrics">
        <KpiCard label={`${o.lead} (${o.average})`} value={o.days(d.lead.average)} note={`${o.leadHint} ${o.statsNote(d.lead, o.days)}`} />
        <KpiCard label={`${o.cycle} (${o.average})`} value={o.days(d.cycle.average)} note={`${o.cycleHint} ${o.statsNote(d.cycle, o.days)}`} />
      </div>
      <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={o.throughput}>
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 text-card-title">{o.throughput}</h2>
          <span className="text-caption text-text-muted">{o.throughputHint}</span>
        </div>
        <ol className="m-0 p-0 list-none grid grid-cols-12 gap-2 items-end h-36">
          {d.throughput.map((w) => (
            <li key={w.weekStart} className="flex flex-col items-center justify-end gap-1 h-full" title={o.weekOf(fmtDate(w.weekStart))}>
              <span className="text-caption num">{w.count}</span>
              <span
                className="w-full rounded-sm bg-accent transition-[height] duration-200 ease-out"
                style={{ height: `${(w.count / max) * 100}%`, minHeight: w.count ? 4 : 1 }}
                aria-hidden
              />
              <span className="text-caption num text-text-muted">{fmtDate(w.weekStart).slice(0, 5)}</span>
            </li>
          ))}
        </ol>
      </section>
      <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-2" aria-label={o.aging}>
        <h2 className="m-0 text-card-title">{o.aging}</h2>
        {d.aging.length === 0 ? (
          <span className="text-caption text-text-muted">{o.agingEmpty}</span>
        ) : (
          <table className="w-full border-collapse text-body">
            <thead>
              <tr className="text-left text-label text-text-muted">
                <th className="py-1.5 font-medium">{o.cardTitle}</th>
                <th className="py-1.5 font-medium">{o.column}</th>
                <th className="py-1.5 font-medium text-right">{o.age}</th>
              </tr>
            </thead>
            <tbody>
              {d.aging.map((a) => (
                <tr key={a.cardId} className="border-t border-border">
                  <td className="py-1.5">{a.title}</td>
                  <td className="py-1.5 text-text-muted">{a.columnName}</td>
                  <td className="py-1.5 text-right num">{o.days(a.ageDays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

// ---------- configuração ----------

function SettingsView({ board }: { board: OpsBoard }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [name, setName] = useState(board.name);
  const [department, setDepartment] = useState(board.department ?? "");
  const [newCol, setNewCol] = useState("");
  const [personId, setPersonId] = useState("");
  const [role, setRole] = useState<OpsBoardRole>("member");
  const [archiving, setArchiving] = useState(false);
  const [projectId, setProjectId] = useState(board.project?.id ?? "");
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("GET", "/api/projects"), retry: false });
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => api<Person[]>("GET", "/api/persons"), retry: false });
  const run = useOpsMutation(board.id, (f: () => Promise<unknown>) => f());

  async function act(f: () => Promise<unknown>, done = o.saved) {
    setError(null);
    try {
      await run.mutateAsync(f);
      toast(done);
      return true;
    } catch (err) {
      setError(asRuleError(err));
      return false;
    }
  }
  const ids = board.columns.map((c) => c.id);
  const swap = (i: number, j: number) => {
    const next = [...ids];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return act(() => api("POST", `/api/ops-boards/${board.id}/columns/order`, { columnIds: next }));
  };
  const memberIds = new Set(board.members.map((m) => m.personId));

  return (
    <div className="flex flex-col gap-4 max-w-[880px]">
      {error && <BlockedPanel error={error} />}
      <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={o.board}>
        <h2 className="m-0 text-card-title">{o.board}</h2>
        <div className="grid grid-cols-2 gap-4">
          <TextField label={o.name} value={name} onChange={(e) => setName(e.target.value)} />
          <TextField label={o.department} value={department} onChange={(e) => setDepartment(e.target.value)} />
        </div>
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5 accent-[var(--accent)]"
            checked={board.wipEnforced || board.policyWip}
            disabled={board.policyWip}
            onChange={(e) => void act(() => api("PATCH", `/api/ops-boards/${board.id}`, { wipEnforced: e.target.checked }))}
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-label">{o.wip}</span>
            <span className="text-caption text-text-muted">{board.policyWip ? o.wipByPolicy : o.wipHint}</span>
          </span>
        </label>
        <div className="flex justify-between gap-2">
          <Button variant="danger" size="sm" onClick={() => setArchiving(true)}>
            {o.archiveBoard}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => void act(() => api("PATCH", `/api/ops-boards/${board.id}`, { name, department: department.trim() || null }))}
          >
            {t.common.save}
          </Button>
        </div>
      </section>

      <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={t.ui.boards.project}>
        <h2 className="m-0 text-card-title">{t.ui.boards.project}</h2>
        <ProjectLinkField projects={projects.data ?? []} value={projectId} onChange={setProjectId} />
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="primary"
            disabled={projectId === (board.project?.id ?? "")}
            onClick={() => void act(() => api("PATCH", `/api/ops-boards/${board.id}`, { projectId: projectId || null }), t.ui.boards.linkSaved)}
          >
            {t.ui.boards.saveLink}
          </Button>
        </div>
      </section>

      <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={o.columns}>
        <h2 className="m-0 text-card-title">{o.columns}</h2>
        <ul className="m-0 p-0 list-none flex flex-col">
          {board.columns.map((c, i) => (
            <ColumnRow
              key={`${c.id}-${c.name}-${c.wipLimit}-${c.isDone}`}
              column={c}
              first={i === 0}
              last={i === board.columns.length - 1}
              onLeft={() => void swap(i, i - 1)}
              onRight={() => void swap(i, i + 1)}
              onSave={(body) => act(() => api("PATCH", `/api/ops-columns/${c.id}`, body))}
              onArchive={() => void act(() => api("DELETE", `/api/ops-columns/${c.id}`), o.archived)}
            />
          ))}
        </ul>
        <form
          className="flex items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api("POST", `/api/ops-boards/${board.id}/columns`, { name: newCol }))) setNewCol("");
          }}
        >
          <div className="flex-1">
            <TextField label={o.columnName} value={newCol} onChange={(e) => setNewCol(e.target.value)} required />
          </div>
          <Button type="submit">{o.addColumn}</Button>
        </form>
      </section>

      <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={o.members}>
        <h2 className="m-0 text-card-title">{o.members}</h2>
        <ul className="m-0 p-0 list-none flex flex-col">
          {board.members.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-1.5 border-b border-border last:border-b-0">
              <span>{m.name}</span>
              <div className="flex items-center gap-2">
                <select
                  aria-label={`${o.role}: ${m.name}`}
                  value={m.role}
                  onChange={(e) => void act(() => api("PATCH", `/api/ops-boards/${board.id}/members/${m.id}`, { role: e.target.value }))}
                  className="h-8 px-2 rounded-md border border-border-strong bg-surface text-label"
                >
                  {OPS_BOARD_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {OPS_BOARD_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                <Button size="sm" variant="ghost" onClick={() => void act(() => api("DELETE", `/api/ops-boards/${board.id}/members/${m.id}`))}>
                  {o.remove}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <form
          className="grid grid-cols-[2fr_1fr_auto] items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api("POST", `/api/ops-boards/${board.id}/members`, { personId, role }))) setPersonId("");
          }}
        >
          <SelectField
            label={o.addMember}
            value={personId}
            onChange={(e) => setPersonId(e.target.value)}
            required
            options={[
              { value: "", label: o.choosePerson },
              ...(persons.data ?? []).filter((p) => !memberIds.has(p.id)).map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <SelectField
            label={o.role}
            value={role}
            onChange={(e) => setRole(e.target.value as OpsBoardRole)}
            options={OPS_BOARD_ROLES.map((r) => ({ value: r, label: OPS_BOARD_ROLE_LABELS[r] }))}
          />
          <Button type="submit">{o.addMember}</Button>
        </form>
      </section>

      {archiving && (
        <Dialog open onClose={() => setArchiving(false)} title={o.archiveBoard} description={o.archiveBoardConfirm(board.name)}>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setArchiving(false)}>{t.common.cancel}</Button>
            <Button
              variant="danger"
              onClick={async () => {
                setArchiving(false);
                if (await act(() => api("DELETE", `/api/ops-boards/${board.id}`), o.archived)) navigate("/quadros");
              }}
            >
              {o.archiveBoard}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function ColumnRow({
  column,
  first,
  last,
  onLeft,
  onRight,
  onSave,
  onArchive,
}: {
  column: OpsColumn;
  first: boolean;
  last: boolean;
  onLeft: () => void;
  onRight: () => void;
  onSave: (body: object) => Promise<boolean>;
  onArchive: () => void;
}) {
  const [name, setName] = useState(column.name);
  const [limit, setLimit] = useState(column.wipLimit === null ? "" : String(column.wipLimit));
  const [isDone, setIsDone] = useState(column.isDone);
  const dirty = name !== column.name || limit !== (column.wipLimit === null ? "" : String(column.wipLimit)) || isDone !== column.isDone;
  return (
    <li className="grid grid-cols-[auto_2fr_1fr_auto_auto] items-end gap-3 py-2 border-b border-border last:border-b-0" aria-label={column.name}>
      <div className="flex gap-1 pb-1">
        <Button size="sm" variant="ghost" disabled={first} onClick={onLeft} aria-label={`${o.moveLeft}: ${column.name}`}>
          <ChevronLeft size={16} aria-hidden />
        </Button>
        <Button size="sm" variant="ghost" disabled={last} onClick={onRight} aria-label={`${o.moveRight}: ${column.name}`}>
          <ChevronRight size={16} aria-hidden />
        </Button>
      </div>
      <TextField label={o.columnName} value={name} onChange={(e) => setName(e.target.value)} />
      <TextField label={o.wipLimit} hint={o.wipLimitHint} type="number" min={1} value={limit} onChange={(e) => setLimit(e.target.value)} />
      <label className="flex items-center gap-2 h-10 cursor-pointer text-label">
        <input type="checkbox" className="accent-[var(--accent)]" checked={isDone} onChange={(e) => setIsDone(e.target.checked)} />
        {o.isDone}
      </label>
      <div className="flex gap-1 pb-1">
        <Button
          size="sm"
          variant="primary"
          disabled={!dirty}
          onClick={() => void onSave({ name, wipLimit: limit === "" ? null : Number(limit), isDone })}
        >
          {t.common.save}
        </Button>
        <Button size="sm" variant="ghost" onClick={onArchive}>
          {o.archiveColumn}
        </Button>
      </div>
    </li>
  );
}
