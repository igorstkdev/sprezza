import { useMemo, useState, type FormEvent } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { PROJECT_PHASES, PROJECT_PHASE_LABELS, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import { useLessons, useLessonSuggestions, useRefreshGov, type Lesson, type LessonSuggestion } from "../../lib/governance";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { DataGrid } from "../DataGrid";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { useToast } from "../Toast";

const phaseLabel = (p: string) => (PROJECT_PHASE_LABELS as Record<string, string>)[p] ?? p;

export function LessonsTab({ projectId }: { projectId: string }) {
  const q = useLessons(projectId);
  const refresh = useRefreshGov(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [editing, setEditing] = useState<Lesson | "new" | null>(null);

  async function archive(l: Lesson) {
    try {
      await api("DELETE", `/api/projects/${projectId}/lessons/${l.id}`);
      setError(null);
      toast(t.trad.lessons.archived);
    } catch (e) {
      setError(asRuleError(e));
    }
    refresh();
  }

  const columns = useMemo<ColumnDef<Lesson, unknown>[]>(
    () => [
      { header: t.trad.lessons.code, accessorKey: "code", cell: (c) => <span className="num text-text-muted">{String(c.getValue())}</span> },
      { header: t.trad.lessons.situation, accessorKey: "situation" },
      { header: t.trad.lessons.impact, accessorKey: "impact" },
      { header: t.trad.lessons.recommendation, accessorKey: "recommendation" },
      { header: t.trad.lessons.category, accessorKey: "category", cell: (c) => c.row.original.category ?? "—" },
      { header: t.trad.lessons.phase, accessorKey: "phase", cell: (c) => (c.row.original.phase ? phaseLabel(c.row.original.phase) : "—") },
      {
        header: t.trad.lessons.tags,
        id: "tags",
        cell: (c) => (
          <span className="flex flex-wrap gap-1">
            {c.row.original.tags.map((x) => (
              <StatusPill key={x}>{x}</StatusPill>
            ))}
          </span>
        ),
      },
      {
        header: () => <span className="sr-only">{t.common.actions}</span>,
        id: "actions",
        cell: (c) => (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(c.row.original)} aria-label={`${t.trad.lessons.edit}: ${c.row.original.code}`}>
              {t.common.edit}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void archive(c.row.original)} aria-label={`${t.trad.lessons.archive}: ${c.row.original.code}`}>
              {t.common.archive}
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.trad.lessons.title}</h2>
        <Button variant="primary" onClick={() => setEditing("new")}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t.trad.lessons.add}
        </Button>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.trad.lessons.hint}</p>
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.trad.lessons.empty} />}
      <section aria-labelledby="lesson-suggestions-title" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 id="lesson-suggestions-title" className="m-0 text-body font-semibold">
            {t.gov.lessons.suggestionsTitle}
          </h3>
          <p className="m-0 text-caption text-text-muted">{t.gov.lessons.suggestionsHint}</p>
        </div>
        <LessonSuggestions projectId={projectId} />
      </section>
      {editing && (
        <LessonDialog
          projectId={projectId}
          lesson={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast(t.trad.lessons.saved);
            refresh();
          }}
        />
      )}
    </>
  );
}

function LessonDialog({ projectId, lesson, onClose, onSaved }: { projectId: string; lesson: Lesson | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    situation: lesson?.situation ?? "",
    impact: lesson?.impact ?? "",
    recommendation: lesson?.recommendation ?? "",
    category: lesson?.category ?? "",
    phase: lesson?.phase ?? "",
    tags: (lesson?.tags ?? []).join(", "),
  });
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      situation: f.situation,
      impact: f.impact,
      recommendation: f.recommendation,
      category: f.category || null,
      phase: f.phase || null,
      tags: f.tags.split(",").map((x) => x.trim()).filter(Boolean),
    };
    try {
      if (lesson) await api("PATCH", `/api/projects/${projectId}/lessons/${lesson.id}`, body);
      else await api("POST", `/api/projects/${projectId}/lessons`, body);
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <Dialog open onClose={onClose} title={lesson ? t.trad.lessons.edit : t.trad.lessons.add} description={lesson?.code} width={640}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextAreaField label={t.trad.lessons.situation} value={f.situation} onChange={set("situation")} required autoFocus />
        <TextAreaField label={t.trad.lessons.impact} value={f.impact} onChange={set("impact")} required />
        <TextAreaField label={t.trad.lessons.recommendation} value={f.recommendation} onChange={set("recommendation")} required />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <TextField label={t.trad.lessons.category} value={f.category} onChange={set("category")} />
          <SelectField
            label={t.trad.lessons.phase}
            value={f.phase}
            onChange={set("phase")}
            options={[{ value: "", label: t.trad.lessons.noPhase }, ...PROJECT_PHASES.map((p) => ({ value: p, label: PROJECT_PHASE_LABELS[p] }))]}
          />
        </div>
        <TextField label={t.trad.lessons.tags} hint={t.trad.lessons.tagsHint} value={f.tags} onChange={set("tags")} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit">
            {t.common.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** FER-07: lições de outros projetos parecidos (mesmo tipo, departamento ou etiquetas). Só lista o que o servidor devolve. */
export function LessonSuggestions({ projectId }: { projectId: string }) {
  const q = useLessonSuggestions(projectId);
  const columns = useMemo<ColumnDef<LessonSuggestion, unknown>[]>(
    () => [
      {
        header: t.gov.lessons.origin,
        id: "origin",
        cell: (c) => (
          <span className="flex flex-col">
            <span className="num text-text-muted">{c.row.original.projectCode}</span>
            <span>{c.row.original.projectName}</span>
          </span>
        ),
      },
      { header: t.trad.lessons.situation, accessorKey: "situation" },
      { header: t.trad.lessons.recommendation, accessorKey: "recommendation" },
      {
        header: t.trad.lessons.tags,
        id: "tags",
        cell: (c) => (
          <span className="flex flex-wrap gap-1">
            {c.row.original.tags.map((x) => (
              <StatusPill key={x}>{x}</StatusPill>
            ))}
          </span>
        ),
      },
      {
        header: t.gov.lessons.matchesColumn,
        id: "matches",
        cell: (c) => (
          <span className="flex flex-wrap gap-1">
            {c.row.original.matches.map((m) => (
              <StatusPill key={m} tone="accent">
                {t.gov.lessons.matchLabels[m] ?? m}
              </StatusPill>
            ))}
          </span>
        ),
      },
    ],
    [],
  );
  return (
    <>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && <DataGrid data={q.data} columns={columns} empty={t.gov.lessons.suggestionsEmpty} />}
    </>
  );
}
