// Configurações (pedido do Igor, 14/12/2026): uma área em abas para o que é do ambiente.
// Geral (nome, modo Pessoal/Colab e logo), Empresas do grupo, e as telas que já existiam
// (Licença, Backups, E-mail, Política, Status do Simples) passam a ser abas daqui.
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import { Building2, ImageUp, Pencil, Plus, Trash2, User, Users } from "lucide-react";
import type { Capability, RuleErrorBody } from "@sprezza/shared";
import { useSession } from "../lib/session";
import {
  companyLogoUrl, imageToDataUrl, orgLogoUrl, useArchiveCompany, useCompanies, useSaveCompany, useSettings, useUpdateSettings,
  type Company,
} from "../lib/workspace";
import { asRuleError } from "../lib/format";
import { Button } from "../components/Button";
import { TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { Dialog } from "../components/Dialog";
import { useToast } from "../components/Toast";
import { InSettings } from "../layout/settings-context";
import { t } from "../i18n/pt-BR";


const TABS: { to: string; key: string; cap: Capability; end?: boolean }[] = [
  { to: "/configuracoes", key: "general", cap: "manageSettings", end: true },
  { to: "/configuracoes/empresas", key: "companies", cap: "manageCompanies" },
  { to: "/licenca", key: "license", cap: "manageLicense" },
  { to: "/backups", key: "backups", cap: "manageBackup" },
  { to: "/email", key: "smtp", cap: "manageSmtp" },
  { to: "/politica", key: "policy", cap: "managePolicy" },
  { to: "/status-simples", key: "simple", cap: "manageSimpleStatuses" },
];

export function SettingsShell() {
  const { can } = useSession();
  const location = useLocation();
  const reduce = useReducedMotion();
  // A aba Geral é vista por todos que chegam aqui; só Admin/Proprietário edita (CFG-01).
  const tabs = TABS.filter((x) => x.key === "general" || can(x.cap));
  return (
    <InSettings.Provider value={true}>
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-page-title tracking-[-0.025em]">{t.settings.title}</h1>
        <p className="m-0 text-text-muted max-w-[72ch]">{t.settings.subtitle}</p>
      </div>
      <nav aria-label={t.settings.title} className="flex flex-wrap gap-1 p-1 self-start rounded-md bg-surface-muted border border-border">
        {tabs.map((x) => {
          const active = x.end ? location.pathname === x.to : location.pathname.startsWith(x.to);
          return (
            <NavLink key={x.to} to={x.to} end={x.end} aria-current={active ? "page" : undefined}
              className="relative h-8 px-3 grid place-items-center rounded-[8px] text-label text-text-muted no-underline transition-colors duration-150 hover:text-text aria-[current=page]:text-text">
              {active && (
                <motion.span layoutId="sz-settings-tab" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 42 }}
                  className="absolute inset-0 rounded-[8px] bg-surface border border-border shadow-[0_1px_2px_rgba(22,26,54,0.08)]" aria-hidden />
              )}
              <span className="relative">{t.settings.tabs[x.key]}</span>
            </NavLink>
          );
        })}
      </nav>
      <Outlet />
    </InSettings.Provider>
  );
}

// ---------------------------------------------------------------- Geral

export function GeneralSettings() {
  const { can } = useSession();
  const settings = useSettings();
  const save = useUpdateSettings();
  const toast = useToast();
  const editable = can("manageSettings");
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"personal" | "colab">("personal");
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settings.data) {
      setName(settings.data.name);
      setMode(settings.data.mode);
    }
  }, [settings.data]);

  if (settings.error) return <BlockedPanel error={asRuleError(settings.error)} />;
  if (!settings.data) return <p className="text-text-muted">{t.common.loading}</p>;
  const s = settings.data;
  const previewLogo = logo === undefined ? (s.hasLogo ? orgLogoUrl(s) : null) : logo;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await save.mutateAsync({ name, mode, ...(logo === undefined ? {} : { logo }) });
      setLogo(undefined);
      toast(t.settings.saved);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
      <section className="flex flex-col gap-6 p-6 bg-surface border border-border rounded-lg">
        <h2 className="m-0 text-subtitle">{t.settings.environment}</h2>
        {!editable && <p className="m-0 text-text-muted">{t.settings.onlyAdmin}</p>}
        <TextField label={t.settings.name} hint={t.settings.nameHint} value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} required maxLength={120} />
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2" disabled={!editable}>
          <legend className="text-label mb-1.5">{t.settings.mode}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["personal", "colab"] as const).map((m) => {
              const Icon = m === "personal" ? User : Users;
              return (
                <label key={m} className="group relative flex gap-3 p-4 rounded-md border border-border-strong bg-surface cursor-pointer transition-colors duration-150 hover:border-accent has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:disabled]:cursor-default">
                  <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
                  <span className="grid place-items-center size-9 shrink-0 rounded-full bg-surface-muted text-text-muted group-has-[:checked]:bg-accent group-has-[:checked]:text-on-accent transition-colors duration-200">
                    <Icon size={17} strokeWidth={1.75} className="sz-ico sz-ico-pop" aria-hidden />
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-card-title">{t.settings.modes[m].title}</span>
                    <span className="text-caption text-text-muted">{t.settings.modes[m].text}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {mode === "colab" && (
          <div className="flex flex-col gap-2">
            <span className="text-label">{t.settings.logo}</span>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" aria-label={t.settings.sendLogo}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setLogo(await imageToDataUrl(f, { square: false, max: 512 }));
                  e.target.value = "";
                }} />
              <Button size="sm" onClick={() => file.current?.click()} disabled={!editable} className="group">
                <ImageUp size={15} className="sz-ico sz-ico-lift" aria-hidden /> {t.settings.sendLogo}
              </Button>
              {previewLogo && (
                <Button size="sm" variant="ghost" onClick={() => setLogo(null)} disabled={!editable}>
                  {t.settings.removeLogo}
                </Button>
              )}
            </div>
            <span className="text-caption text-text-muted">{t.settings.logoHint}</span>
          </div>
        )}
        {error && <BlockedPanel error={error} />}
        {editable && (
          <div>
            <Button type="submit" variant="primary" disabled={save.isPending}>{t.settings.save}</Button>
          </div>
        )}
      </section>
      <aside className="flex flex-col gap-3 lg:sticky lg:top-24">
        <span className="text-label text-text-muted">{t.settings.preview}</span>
        <div className="p-5 rounded-lg bg-surface-sidebar">
          {mode === "colab" ? (
            <div className="flex items-center gap-3">
              {previewLogo ? <img src={previewLogo} alt="" className="h-9 max-w-[110px] object-contain" />
                : <span className="max-w-[110px] text-label font-bold text-on-ink line-clamp-2">{name}</span>}
              <span className="h-8 w-px bg-on-ink/25" aria-hidden />
              <img src="/brand/sprezza-logo-negativo.svg" alt="" className="h-10 -ml-2.5" />
            </div>
          ) : (
            <img src="/brand/sprezza-logo-negativo.svg" alt="" className="h-14 -ml-4" />
          )}
          <div className="mt-5 flex flex-col gap-1.5" aria-hidden>
            {[0.9, 0.6, 0.75].map((w, i) => (
              <span key={i} className={`h-7 rounded-[8px] ${i === 0 ? "bg-sidebar-active" : ""} flex items-center px-3`}>
                <span className="h-2 rounded-full bg-sidebar-text/40" style={{ width: `${w * 100}%` }} />
              </span>
            ))}
          </div>
        </div>
      </aside>
    </form>
  );
}

// ---------------------------------------------------------------- Empresas

export function CompaniesSettings() {
  const companies = useCompanies();
  const archive = useArchiveCompany();
  const toast = useToast();
  const [editing, setEditing] = useState<Company | "new" | null>(null);
  const [archiving, setArchiving] = useState<Company | null>(null);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const list = companies.data ?? [];
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-section-title">{t.companies.title}</h2>
          <p className="m-0 text-text-muted max-w-[72ch]">{t.companies.subtitle}</p>
        </div>
        <Button variant="primary" onClick={() => setEditing("new")} className="group">
          <Plus size={16} className="sz-ico sz-ico-spin" aria-hidden /> {t.companies.add}
        </Button>
      </div>
      {companies.error && <BlockedPanel error={asRuleError(companies.error)} />}
      {error && <BlockedPanel error={error} />}
      {list.length === 0 && !companies.isLoading && (
        <div className="p-8 rounded-lg border border-dashed border-border-strong text-center text-text-muted">{t.companies.empty}</div>
      )}
      <ul className="m-0 p-0 list-none grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((c) => (
          <li key={c.id} className="group flex flex-col gap-4 p-5 bg-surface border border-border rounded-lg transition-shadow duration-200 hover:shadow-lift">
            <div className="flex items-center gap-3">
              {c.hasLogo ? <img src={companyLogoUrl(c)} alt="" className="size-11 rounded-[10px] object-contain bg-surface-muted" />
                : <span className="grid place-items-center size-11 rounded-[10px] bg-surface-muted text-text-muted"><Building2 size={20} aria-hidden /></span>}
              <div className="flex flex-col min-w-0">
                <span className="text-card-title truncate">{c.name}</span>
                <span className="text-caption text-text-muted num">{c.shortName}</span>
              </div>
            </div>
            <p className="m-0 text-caption text-text-muted">{t.companies.counts(c.activeProjects, c.activeBoards, c.people)}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setEditing(c)}><Pencil size={14} aria-hidden /> {t.companies.edit}</Button>
              <Button size="sm" variant="ghost" onClick={() => { setError(null); setArchiving(c); }}><Trash2 size={14} aria-hidden /> {t.companies.archive}</Button>
            </div>
          </li>
        ))}
      </ul>
      {editing && <CompanyDialog company={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <Dialog open={!!archiving} onClose={() => setArchiving(null)} title={archiving ? t.companies.archiveTitle(archiving.name) : ""} description={t.companies.archiveText}>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setArchiving(null)}>{t.common.cancel}</Button>
          <Button variant="danger" onClick={async () => {
            try {
              await archive.mutateAsync(archiving!.id);
              toast(t.companies.archived);
            } catch (e) {
              setError(asRuleError(e));
            }
            setArchiving(null);
          }}>{t.companies.archive}</Button>
        </div>
      </Dialog>
    </section>
  );
}

function CompanyDialog({ company, onClose }: { company: Company | null; onClose: () => void }) {
  const save = useSaveCompany();
  const toast = useToast();
  const [name, setName] = useState(company?.name ?? "");
  const [shortName, setShortName] = useState(company?.shortName ?? "");
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const preview = logo === undefined ? (company?.hasLogo ? companyLogoUrl(company) : null) : logo;
  return (
    <Dialog open onClose={onClose} title={company ? t.companies.edit : t.companies.add} width={480}>
      <form className="flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        try {
          await save.mutateAsync({ ...(company ? { id: company.id } : {}), name, shortName, ...(logo === undefined ? {} : { logo }) });
          toast(t.companies.saved);
          onClose();
        } catch (err) {
          setError(asRuleError(err));
        }
      }}>
        <TextField label={t.companies.name} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
        <TextField label={t.companies.shortName} hint={t.companies.shortNameHint} value={shortName} onChange={(e) => setShortName(e.target.value.toUpperCase())} required maxLength={24} />
        <div className="flex items-center gap-3">
          {preview ? <img src={preview} alt="" className="size-14 rounded-[12px] object-contain bg-surface-muted" />
            : <span className="grid place-items-center size-14 rounded-[12px] bg-surface-muted text-text-muted"><Building2 size={22} aria-hidden /></span>}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" aria-label={t.companies.logo}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setLogo(await imageToDataUrl(f, { square: false, max: 512 }));
              e.target.value = "";
            }} />
          <Button size="sm" onClick={() => file.current?.click()} className="group"><ImageUp size={14} className="sz-ico sz-ico-lift" aria-hidden /> {t.companies.logo}</Button>
          {preview && <Button size="sm" variant="ghost" onClick={() => setLogo(null)}>{t.settings.removeLogo}</Button>}
        </div>
        {error && <BlockedPanel error={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>{t.companies.save}</Button>
        </div>
      </form>
    </Dialog>
  );
}
