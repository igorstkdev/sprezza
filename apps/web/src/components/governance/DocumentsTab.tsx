import { Fragment, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Download, Plus } from "lucide-react";
import type { ProjectType, RuleErrorBody } from "@sprezza/shared";
import { api, apiUpload } from "../../lib/api";
import { asRuleError } from "../../lib/format";
import {
  downloadUrl,
  fmtInstantDate,
  fmtSize,
  useDocuments,
  useRefreshDocs,
  type DocLinkType,
  type DocumentDto,
  type GateDto,
} from "../../lib/documents";
import { useDecisions, type RisksData } from "../../lib/governance";
import type { WbsNode } from "../../lib/traditional";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextField } from "../TextField";
import { useToast } from "../Toast";

const MAX_BYTES = 50 * 1024 * 1024;
const linkClass =
  "inline-flex items-center gap-1 text-accent rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2";

/** Documentos do projeto (todos os tipos). Versionados: nunca se sobrescreve (FER-05). A API decide quem pode. */
export function DocumentsTab({ projectId, projectType }: { projectId: string; projectType: ProjectType }) {
  const q = useDocuments(projectId);
  const refresh = useRefreshDocs(projectId);
  const toast = useToast();
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit" | "version"; doc: DocumentDto } | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  async function archive(d: DocumentDto) {
    try {
      await api("POST", `/api/projects/${projectId}/documents/${d.id}/archive`);
      setError(null);
      toast(t.docs.archived);
    } catch (e) {
      setError(asRuleError(e));
    }
    refresh();
  }

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const groups = new Map<string, DocumentDto[]>();
  for (const d of q.data ?? []) {
    const k = d.folder?.trim() || "";
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  const folders = [...groups.keys()].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "pt-BR")));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="m-0 text-subtitle">{t.docs.title}</h2>
        <Button variant="primary" onClick={() => setDialog({ kind: "new" })}>
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          {t.docs.add}
        </Button>
      </div>
      <p className="m-0 text-caption text-text-muted">{t.docs.hint}</p>
      {error && <BlockedPanel error={error} />}
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && q.data.length === 0 && (
        <div className="bg-surface border border-border rounded-lg px-3 py-6 text-center text-text-muted">{t.docs.empty}</div>
      )}
      {folders.map((folder) => (
        <section key={folder || "_"} className="flex flex-col gap-2" aria-label={folder || t.docs.noFolder}>
          <h3 className="m-0 text-label font-semibold text-text-muted">{folder || t.docs.noFolder}</h3>
          <div className="bg-surface border border-border rounded-lg overflow-hidden">
            <table className="w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  {[t.docs.docTitle, t.docs.version, t.docs.link, t.docs.lastUpload, t.docs.size].map((h) => (
                    <th key={h} className="text-left text-caption font-medium text-text-muted bg-surface-muted px-3 py-2 border-b border-border">
                      {h}
                    </th>
                  ))}
                  <th className="bg-surface-muted px-3 py-2 border-b border-border">
                    <span className="sr-only">{t.common.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {groups.get(folder)!.map((d) => {
                  const cur = d.versions[0];
                  const expanded = open.has(d.id);
                  return (
                    <Fragment key={d.id}>
                      <tr className="group">
                        <td className="px-3 py-1.5 text-label border-b border-border group-hover:bg-surface-muted">
                          <button
                            type="button"
                            onClick={() => toggle(d.id)}
                            aria-expanded={expanded}
                            aria-label={`${expanded ? t.docs.collapse : t.docs.expand}: ${d.title}`}
                            className="inline-flex items-center gap-1.5 bg-transparent border-0 p-0 text-label text-text cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
                          >
                            {expanded ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden />}
                            {d.title}
                          </button>
                        </td>
                        <td className="px-3 py-1.5 text-label border-b border-border group-hover:bg-surface-muted">
                          <span className="num">v{d.currentVersion}</span>
                        </td>
                        <td className="px-3 py-1.5 text-label border-b border-border group-hover:bg-surface-muted">
                          {d.linkedLabel ? (
                            <span>
                              <span className="text-text-muted">{t.docs.linkTypes[d.linkedType ?? ""] ?? ""}: </span>
                              {d.linkedLabel}
                            </span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-label border-b border-border group-hover:bg-surface-muted">
                          {cur ? (
                            <>
                              <span className="num">{fmtInstantDate(cur.uploadedAt)}</span>
                              <span className="text-text-muted"> · {cur.uploadedByName ?? "—"}</span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-label border-b border-border group-hover:bg-surface-muted">
                          <span className="num">{cur ? fmtSize(cur.sizeBytes) : "—"}</span>
                        </td>
                        <td className="px-3 py-1.5 border-b border-border group-hover:bg-surface-muted">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "version", doc: d })} aria-label={`${t.docs.newVersion}: ${d.title}`}>
                              {t.docs.newVersion}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "edit", doc: d })} aria-label={`${t.docs.edit}: ${d.title}`}>
                              {t.common.edit}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => void archive(d)} aria-label={`${t.docs.archive}: ${d.title}`}>
                              {t.common.archive}
                            </Button>
                          </div>
                        </td>
                      </tr>
                      {expanded && (
                        <tr>
                          <td colSpan={6} className="px-3 py-3 bg-surface-muted border-b border-border">
                            <table className="w-full border-separate border-spacing-0" aria-label={`${t.docs.history}: ${d.title}`}>
                              <thead>
                                <tr>
                                  {[t.docs.version, t.docs.fileName, t.docs.uploadedAt, t.docs.uploadedBy, t.docs.size].map((h) => (
                                    <th key={h} className="text-left text-caption font-medium text-text-muted px-2 py-1">
                                      {h}
                                    </th>
                                  ))}
                                  <th className="px-2 py-1">
                                    <span className="sr-only">{t.common.actions}</span>
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {d.versions.map((v) => (
                                  <tr key={v.id}>
                                    <td className="px-2 py-1 text-label">
                                      <span className="num">v{v.version}</span>
                                    </td>
                                    <td className="px-2 py-1 text-label">{v.fileName}</td>
                                    <td className="px-2 py-1 text-label">
                                      <span className="num">{fmtInstantDate(v.uploadedAt)}</span>
                                    </td>
                                    <td className="px-2 py-1 text-label">{v.uploadedByName ?? "—"}</td>
                                    <td className="px-2 py-1 text-label">
                                      <span className="num">{fmtSize(v.sizeBytes)}</span>
                                    </td>
                                    <td className="px-2 py-1 text-right">
                                      <a
                                        href={downloadUrl(projectId, d.id, v.version)}
                                        download
                                        className={`${linkClass} text-label`}
                                        aria-label={t.docs.downloadVersion(d.title, v.version)}
                                      >
                                        <Download size={16} strokeWidth={1.5} aria-hidden />
                                        {t.docs.download}
                                      </a>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {dialog?.kind === "new" && (
        <DocumentDialog
          projectId={projectId}
          projectType={projectType}
          doc={null}
          onClose={() => setDialog(null)}
          onSaved={() => {
            toast(t.docs.saved);
            setError(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === "edit" && (
        <DocumentDialog
          projectId={projectId}
          projectType={projectType}
          doc={dialog.doc}
          onClose={() => setDialog(null)}
          onSaved={() => {
            toast(t.docs.saved);
            setError(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === "version" && (
        <VersionDialog
          projectId={projectId}
          doc={dialog.doc}
          onClose={() => setDialog(null)}
          onSaved={(v) => {
            toast(t.docs.versionSaved(v));
            setError(null);
            refresh();
          }}
        />
      )}
    </>
  );
}

/** Alvos possíveis do vínculo, carregados da API do tipo escolhido. */
function useLinkTargets(projectId: string, type: DocLinkType | "") {
  const wbs = useQuery({
    queryKey: ["wbs", projectId],
    queryFn: () => api<WbsNode[]>("GET", `/api/projects/${projectId}/wbs`),
    enabled: type === "deliverable",
    retry: false,
  });
  const gates = useQuery({
    queryKey: ["gates", projectId],
    queryFn: () => api<GateDto[]>("GET", `/api/projects/${projectId}/gates`),
    enabled: type === "gate",
    retry: false,
  });
  const decisions = useDecisions(projectId);
  const risks = useQuery({
    queryKey: ["risks", projectId, "default"],
    queryFn: () => api<RisksData>("GET", `/api/projects/${projectId}/risks`),
    enabled: type === "risk",
    retry: false,
  });
  if (type === "deliverable")
    return (wbs.data ?? []).filter((n) => n.kind === "deliverable" && n.deliverableStatus !== "cancelled").map((n) => ({ value: n.id, label: `${n.code} · ${n.name}` }));
  if (type === "gate") return (gates.data ?? []).map((g) => ({ value: g.gate, label: t.gates.names[g.gate] ?? g.gate }));
  if (type === "decision") return (decisions.data ?? []).map((d) => ({ value: d.id, label: `${d.code} · ${d.title}` }));
  if (type === "risk") return (risks.data?.risks ?? []).map((r) => ({ value: r.id, label: `${r.code} · ${r.title}` }));
  return [];
}

function FileField({ onPick }: { onPick: (f: File | null) => void }) {
  const [big, setBig] = useState(false);
  return (
    <TextField
      label={t.docs.file}
      type="file"
      required
      hint={big ? t.docs.tooBig : t.docs.fileHint}
      error={big ? t.docs.tooBig : null}
      onChange={(e) => {
        const f = e.target.files?.[0] ?? null;
        setBig(!!f && f.size > MAX_BYTES);
        onPick(f);
      }}
      className="[&_input]:h-auto [&_input]:py-2"
    />
  );
}

function DocumentDialog({
  projectId,
  projectType,
  doc,
  onClose,
  onSaved,
}: {
  projectId: string;
  projectType: ProjectType;
  doc: DocumentDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(doc?.title ?? "");
  const [folder, setFolder] = useState(doc?.folder ?? "");
  const [linkType, setLinkType] = useState<DocLinkType | "">(doc?.linkedType ?? "");
  const [linkId, setLinkId] = useState(doc?.linkedId ?? "");
  const [touched, setTouched] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const targets = useLinkTargets(projectId, linkType);
  const typeOptions = (["deliverable", "gate", "decision", "risk"] as const).filter((k) => k !== "deliverable" || projectType === "traditional" || projectType === "hybrid");
  const keepsExpense = doc?.linkedType === "expense" && !touched;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (doc) {
        await api("PATCH", `/api/projects/${projectId}/documents/${doc.id}`, {
          title,
          folder: folder.trim() || null,
          ...(keepsExpense ? {} : { linkedType: linkType || null, linkedId: linkType ? linkId || null : null }),
        });
      } else {
        const form = new FormData();
        form.append("title", title);
        if (folder.trim()) form.append("folder", folder.trim());
        if (linkType && linkId) {
          form.append("linkedType", linkType);
          form.append("linkedId", linkId);
        }
        if (file) form.append("file", file);
        await apiUpload("POST", `/api/projects/${projectId}/documents`, form);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={doc ? t.docs.edit : t.docs.add} description={doc ? undefined : t.docs.hint} width={560}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label={t.docs.docTitle} value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
        <TextField label={t.docs.folder} value={folder} onChange={(e) => setFolder(e.target.value)} />
        {!doc && <FileField onPick={setFile} />}
        {keepsExpense ? (
          <p className="m-0 text-label text-text-muted">
            {t.docs.link}: {t.docs.linkTypes.expense} · {doc?.linkedLabel}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              label={t.docs.linkType}
              value={linkType}
              onChange={(e) => {
                setTouched(true);
                setLinkType(e.target.value as DocLinkType | "");
                setLinkId("");
              }}
              options={[{ value: "", label: t.docs.noLink }, ...typeOptions.map((k) => ({ value: k, label: t.docs.linkTypes[k] ?? k }))]}
            />
            {linkType && (
              <SelectField
                label={t.docs.linkTarget}
                value={linkId}
                onChange={(e) => {
                  setTouched(true);
                  setLinkId(e.target.value);
                }}
                options={[{ value: "", label: t.docs.chooseTarget }, ...targets]}
              />
            )}
          </div>
        )}
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {t.common.save}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function VersionDialog({ projectId, doc, onClose, onSaved }: { projectId: string; doc: DocumentDto; onClose: () => void; onSaved: (v: number) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const out = await apiUpload<DocumentDto>("POST", `/api/projects/${projectId}/documents/${doc.id}/versions`, form);
      onSaved(out.currentVersion);
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={`${t.docs.newVersion}: ${doc.title}`} description={t.docs.newVersionHint}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="m-0 text-label text-text-muted">
          {t.docs.version}: <span className="num text-text">v{doc.currentVersion}</span>
        </p>
        <FileField onPick={setFile} />
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2.5">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button variant="primary" type="submit" disabled={busy}>
            {t.docs.newVersion}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
