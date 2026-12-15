// Empresas do grupo no projeto (GRP-02): a líder e as participantes, e o diálogo do PMO do grupo.
import { useState } from "react";
import { Building2, Handshake } from "lucide-react";
import type { RuleErrorBody } from "@sprezza/shared";
import { companyLogoUrl, useCompanies, useSetProjectCompanies } from "../lib/workspace";
import { useSession } from "../lib/session";
import { asRuleError } from "../lib/format";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { SelectField } from "./TextField";
import { BlockedPanel } from "./BlockedPanel";
import { useToast } from "./Toast";
import { t } from "../i18n/pt-BR";

export interface CompanyRef {
  id: string;
  name: string;
  shortName: string;
}

/** Chip da empresa: logo pequena (se houver) e a sigla. */
export function CompanyChip({ company, lead = false }: { company: CompanyRef; lead?: boolean }) {
  const all = useCompanies().data ?? [];
  const full = all.find((c) => c.id === company.id);
  return (
    <span title={lead ? `${t.companies.lead}: ${company.name}` : `${t.companies.participants}: ${company.name}`}
      className={`inline-flex items-center gap-1.5 h-6 pl-1 pr-2.5 rounded-pill text-caption font-semibold whitespace-nowrap border ${lead ? "border-border-strong bg-surface text-text" : "border-dashed border-border-strong text-text-muted"}`}>
      {full?.hasLogo ? <img src={companyLogoUrl(full)} alt="" className="size-4 rounded-[4px] object-contain" />
        : <Building2 size={13} className="ml-0.5" aria-hidden />}
      {company.shortName}
    </span>
  );
}

/** Linha do projeto: empresa líder, participantes e, para o PMO do grupo, o ajuste. */
export function ProjectCompanies({ projectId, company, participants }: { projectId: string; company: CompanyRef | null; participants: CompanyRef[] }) {
  const { can } = useSession();
  const companies = useCompanies();
  const [open, setOpen] = useState(false);
  if (!companies.data?.length) return null;
  const manage = can("manageCompanies");
  if (!company && !manage) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-label">
      {company ? <CompanyChip company={company} lead /> : <span className="text-text-muted">{t.companies.group}</span>}
      {participants.length > 0 && (
        <>
          <Handshake size={15} className="text-text-muted" aria-label={t.companies.participants} />
          {participants.map((c) => <CompanyChip key={c.id} company={c} />)}
        </>
      )}
      {manage && <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>{t.companies.manage}</Button>}
      {open && <CompaniesDialog projectId={projectId} company={company} participants={participants} onClose={() => setOpen(false)} />}
    </div>
  );
}

function CompaniesDialog({ projectId, company, participants, onClose }: { projectId: string; company: CompanyRef | null; participants: CompanyRef[]; onClose: () => void }) {
  const companies = useCompanies().data ?? [];
  const save = useSetProjectCompanies(projectId);
  const toast = useToast();
  const [lead, setLead] = useState(company?.id ?? "");
  const [parts, setParts] = useState<string[]>(participants.map((c) => c.id));
  const [error, setError] = useState<RuleErrorBody | null>(null);
  return (
    <Dialog open onClose={onClose} title={t.companies.manage} width={480}>
      <form className="flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        try {
          await save.mutateAsync({ companyId: lead || null, participantIds: parts.filter((p) => p !== lead) });
          toast(t.companies.projectSaved);
          onClose();
        } catch (err) {
          setError(asRuleError(err));
        }
      }}>
        <SelectField label={t.companies.lead} value={lead} onChange={(e) => setLead(e.target.value)}
          options={[{ value: "", label: t.companies.group }, ...companies.map((c) => ({ value: c.id, label: c.name }))]} />
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          <legend className="text-label mb-1">{t.companies.participants}</legend>
          {companies.filter((c) => c.id !== lead).map((c) => (
            <label key={c.id} className="flex items-center gap-2.5 h-9 px-3 rounded-md border border-border cursor-pointer has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
              <input type="checkbox" checked={parts.includes(c.id)} onChange={(e) => setParts((xs) => (e.target.checked ? [...xs, c.id] : xs.filter((x) => x !== c.id)))} className="accent-[var(--accent)]" />
              <span className="flex-1">{c.name}</span>
              <span className="text-caption text-text-muted num">{c.shortName}</span>
            </label>
          ))}
          <span className="text-caption text-text-muted">{t.companies.participantsHint}</span>
        </fieldset>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>{t.common.save}</Button>
        </div>
      </form>
    </Dialog>
  );
}
