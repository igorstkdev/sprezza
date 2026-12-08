import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ESTIMATION_MODES, SPRINT_LENGTH_MAX_DAYS, SPRINT_LENGTH_MIN_DAYS, type EstimationMode, type RuleErrorBody } from "@sprezza/shared";
import { api } from "../../lib/api";
import { asRuleError, fmtDate, fmtNum } from "../../lib/format";
import { usePackages, useRefreshTrad, type AgilePackage } from "../../lib/traditional";
import { packageScope, useScrum } from "../../lib/scrum";
import { t } from "../../i18n/pt-BR";
import { Button } from "../Button";
import { BlockedPanel } from "../BlockedPanel";
import { Dialog } from "../Dialog";
import { SelectField, TextAreaField, TextField } from "../TextField";
import { StatusPill } from "../StatusPill";
import { WarningPanel } from "../WarningPanel";
import { useToast } from "../Toast";
import { BacklogTab } from "../scrum/BacklogTab";
import { GoalDodTab } from "../scrum/GoalDodTab";
import { ImpedimentsTab } from "../scrum/ImpedimentsTab";
import { SprintTab } from "../scrum/SprintTab";

type Sub = "sprint" | "backlog" | "goal" | "impediments";
const SUBS: Sub[] = ["sprint", "backlog", "goal", "impediments"];

interface Member {
  personId: string;
  personName: string;
}

/** Aba "Pacotes ágeis" do Híbrido: cartão do pacote, time e as telas do Scrum com a chave de escopo do pacote. */
export function PackagesTab({ projectId, onOpenBaseline }: { projectId: string; onOpenBaseline: (nodeId: string) => void }) {
  const q = usePackages(projectId);
  const [selected, setSelected] = useState("");
  const [sub, setSub] = useState<Sub>("sprint");
  const [team, setTeam] = useState(false);
  const pkgs = q.data ?? [];
  const pkg = pkgs.find((p) => p.wbsNodeId === selected) ?? pkgs[0];
  const scope = pkg ? packageScope(projectId, pkg.wbsNodeId) : "";
  const overview = useScrum(scope, !!pkg);

  useEffect(() => {
    if (!selected && pkgs[0]) setSelected(pkgs[0].wbsNodeId);
  }, [selected, pkgs]);

  const o = pkg ? overview.data : undefined;
  return (
    <div className="flex flex-col gap-6" data-testid="packages-tab">
      <h2 className="m-0 text-subtitle">{t.hybrid.title}</h2>
      {q.error && <BlockedPanel error={asRuleError(q.error)} />}
      {q.data && pkgs.length === 0 && (
        <p className="m-0 px-3 py-6 text-center text-text-muted bg-surface border border-border rounded-lg" data-testid="packages-empty">
          {t.hybrid.none}
        </p>
      )}
      {pkg && (
        <>
          <div className="max-w-md">
            <SelectField
              label={t.hybrid.selectPackage}
              value={pkg.wbsNodeId}
              onChange={(e) => setSelected(e.target.value)}
              options={pkgs.map((p) => ({ value: p.wbsNodeId, label: `${p.code} · ${p.name}` }))}
            />
          </div>
          <section className="bg-surface border border-border rounded-lg px-5 py-4 flex flex-col gap-3" aria-label={`${pkg.code} ${pkg.name}`} data-testid="package-card">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="num text-text-muted">{pkg.code}</span>
              <h3 className="m-0 text-card-title grow">{pkg.name}</h3>
              <StatusPill tone="accent">{t.trad.wbs.agile}</StatusPill>
              <Button onClick={() => setTeam(true)} data-testid="package-team-open">
                {t.hybrid.teamAction}
              </Button>
            </div>
            <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2 text-label">
              <Item label={t.hybrid.percent}>
                <span className="font-mono" data-testid="package-percent">
                  {pkg.percentComplete == null ? "—" : `${fmtNum(pkg.percentComplete, 0)}%`}
                </span>
              </Item>
              <Item label={t.hybrid.status}>{t.simple.categories[pkg.status] ?? pkg.status}</Item>
              <Item label={t.hybrid.plannedFinish}>
                <span className="num">{pkg.plannedFinish ? fmtDate(pkg.plannedFinish) : "—"}</span>
              </Item>
              <Item label={t.hybrid.baselineFinish}>
                <span className="num">{pkg.baselineFinish ? fmtDate(pkg.baselineFinish) : "—"}</span>
              </Item>
              <Item label={t.hybrid.productOwner}>
                <span data-testid="package-po">{pkg.productOwner?.name ?? <span className="text-text-muted">{t.hybrid.noTeam}</span>}</span>
              </Item>
              <Item label={t.hybrid.scrumMaster}>
                <span data-testid="package-sm">{pkg.scrumMaster?.name ?? <span className="text-text-muted">{t.hybrid.noTeam}</span>}</span>
              </Item>
              <Item label={t.hybrid.developers}>
                <span data-testid="package-devs">{pkg.developers.length ? pkg.developers.map((d) => d.name).join(", ") : <span className="text-text-muted">{t.hybrid.noTeam}</span>}</span>
              </Item>
            </dl>
            <WarningPanel messages={pkg.warnings.map((w) => w.message)} />
            {pkg.warnings.length > 0 && (
              <div>
                <Button onClick={() => onOpenBaseline(pkg.wbsNodeId)} data-testid="package-open-cr">
                  {t.hybrid.openCr}
                </Button>
              </div>
            )}
          </section>

          <div role="tablist" aria-label={t.hybrid.subtabsLabel} className="flex gap-1 border-b border-border">
            {SUBS.map((k, i) => (
              <button
                key={k}
                id={`ptab-${k}`}
                type="button"
                role="tab"
                aria-selected={sub === k}
                aria-controls={`ppanel-${k}`}
                tabIndex={sub === k ? 0 : -1}
                onClick={() => setSub(k)}
                onKeyDown={(e) => {
                  const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                  if (!d) return;
                  const next = SUBS[(i + d + SUBS.length) % SUBS.length]!;
                  setSub(next);
                  document.getElementById(`ptab-${next}`)?.focus();
                }}
                className="h-10 px-4 -mb-px bg-transparent border-0 border-b-2 border-transparent text-body text-text-muted cursor-pointer transition-colors duration-150 ease-out hover:text-text aria-selected:text-accent aria-selected:border-accent aria-selected:font-medium"
              >
                {t.hybrid.subtabs[k]}
              </button>
            ))}
          </div>
          {overview.error && <BlockedPanel error={asRuleError(overview.error)} />}
          <div role="tabpanel" id={`ppanel-${sub}`} aria-labelledby={`ptab-${sub}`} className="flex flex-col gap-6">
            {o && sub === "sprint" && <SprintTab projectId={scope} overview={o} goImpediments={() => setSub("impediments")} />}
            {o && sub === "backlog" && <BacklogTab projectId={scope} overview={o} />}
            {o && sub === "goal" && <GoalDodTab projectId={scope} overview={o} />}
            {o && sub === "impediments" && <ImpedimentsTab projectId={scope} overview={o} />}
          </div>
          {team && <TeamDialog projectId={projectId} pkg={pkg} onClose={() => setTeam(false)} />}
        </>
      )}
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-caption text-text-muted">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

/** Time do pacote: PO, SM, Developers, duração da sprint e estimativa. O servidor decide (HIB-02, troca depois da 1ª sprint). */
function TeamDialog({ projectId, pkg, onClose }: { projectId: string; pkg: AgilePackage; onClose: () => void }) {
  const refresh = useRefreshTrad(projectId);
  const toast = useToast();
  const members = useQuery({ queryKey: ["members", projectId], queryFn: () => api<Member[]>("GET", `/api/projects/${projectId}/members`) });
  const [po, setPo] = useState(pkg.productOwner?.personId ?? "");
  const [sm, setSm] = useState(pkg.scrumMaster?.personId ?? "");
  const [devs, setDevs] = useState<string[]>(pkg.developers.map((d) => d.personId));
  const [days, setDays] = useState(String(pkg.sprintLengthDays));
  const [estimation, setEstimation] = useState(pkg.estimation);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const [busy, setBusy] = useState(false);

  const people: { personId: string; name: string }[] = [];
  for (const m of members.data ?? []) if (!people.some((x) => x.personId === m.personId)) people.push({ personId: m.personId, name: m.personName });
  const opts = [{ value: "", label: t.hybrid.choose }, ...people.map((x) => ({ value: x.personId, label: x.name }))];

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", `/api/projects/${projectId}/packages/${pkg.wbsNodeId}/team`, {
        ...(po && po !== pkg.productOwner?.personId ? { productOwnerPersonId: po } : {}),
        ...(sm && sm !== pkg.scrumMaster?.personId ? { scrumMasterPersonId: sm } : {}),
        developerPersonIds: devs,
        sprintLengthDays: Number(days),
        estimation,
        ...(reason.trim() ? { reason } : {}),
      });
      toast(t.hybrid.teamSaved);
      refresh();
      onClose();
    } catch (err) {
      setError(asRuleError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={t.hybrid.teamTitle} description={`${pkg.code} ${pkg.name} · ${t.hybrid.teamHint}`} width={560}>
      <form onSubmit={save} noValidate className="flex flex-col gap-4" data-testid="package-team-dialog">
        <SelectField label={t.hybrid.productOwner} value={po} onChange={(e) => setPo(e.target.value)} options={opts} />
        <SelectField label={t.hybrid.scrumMaster} value={sm} onChange={(e) => setSm(e.target.value)} options={opts} />
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5">
          <legend className="p-0 mb-1.5 text-label">{t.hybrid.developers}</legend>
          <div className="max-h-40 overflow-y-auto flex flex-col gap-0.5 border border-border rounded-md p-2 bg-surface">
            {people
              .filter((x) => x.personId !== po && x.personId !== sm)
              .map((x) => (
                <label key={x.personId} className="flex items-center gap-2 px-1 py-0.5 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--accent)]"
                    checked={devs.includes(x.personId)}
                    onChange={(e) => setDevs(e.target.checked ? [...devs, x.personId] : devs.filter((i) => i !== x.personId))}
                  />
                  {x.name}
                </label>
              ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t.hybrid.sprintLength}
            type="number"
            min={SPRINT_LENGTH_MIN_DAYS}
            max={SPRINT_LENGTH_MAX_DAYS}
            step={1}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="[&_input]:font-mono"
          />
          <SelectField
            label={t.hybrid.estimation}
            value={estimation}
            onChange={(e) => setEstimation(e.target.value)}
            options={ESTIMATION_MODES.map((m: EstimationMode) => ({ value: m, label: t.scrum.estimationModes[m]! }))}
          />
        </div>
        <TextAreaField label={t.hybrid.reason} value={reason} onChange={(e) => setReason(e.target.value)} />
        <span className="text-caption text-text-muted -mt-2">{t.hybrid.reasonHint}</span>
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
