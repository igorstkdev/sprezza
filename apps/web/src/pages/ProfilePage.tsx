// Meu perfil (pedido do Igor, 14/12/2026; USR-09): foto, contato, apresentação e preferências.
// Nome, cargo, empresa e perfil de acesso aparecem, mas quem mantém é o administrador.
import { useEffect, useRef, useState } from "react";
import { Camera, Mail, Phone, Trash2 } from "lucide-react";
import { HOME_PAGES, type Density, type RuleErrorBody, type Theme } from "@sprezza/shared";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "../layout/AppLayout";
import { useSession } from "../lib/session";
import { api } from "../lib/api";
import { applyTheme } from "../lib/theme";
import { imageToDataUrl, useProfile, useUpdateProfile } from "../lib/workspace";
import { asRuleError, fmtDate } from "../lib/format";
import { Avatar } from "../components/Identity";
import { Button } from "../components/Button";
import { SelectField, TextField } from "../components/TextField";
import { BlockedPanel } from "../components/BlockedPanel";
import { useToast } from "../components/Toast";
import { t } from "../i18n/pt-BR";

export function ProfilePage() {
  const { session } = useSession();
  const qc = useQueryClient();
  const profile = useProfile();
  const update = useUpdateProfile();
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");
  const [homePage, setHomePage] = useState("/");
  const [error, setError] = useState<RuleErrorBody | null>(null);
  const user = session!.user;

  useEffect(() => {
    const p = profile.data;
    if (!p) return;
    setEmail(p.email);
    setPhone(p.phone ?? "");
    setBio(p.bio ?? "");
    setHomePage(p.homePage ?? "/");
  }, [profile.data]);

  if (profile.error) return <BlockedPanel error={asRuleError(profile.error)} />;
  const p = profile.data;
  if (!p) return <p className="text-text-muted">{t.common.loading}</p>;

  async function photo(dataUrl: string | null) {
    setError(null);
    try {
      await update.mutateAsync({ avatar: dataUrl });
      toast(t.profile.photoSaved);
    } catch (e) {
      setError(asRuleError(e));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await update.mutateAsync({ email, phone: phone || null, bio: bio || null, homePage: homePage as (typeof HOME_PAGES)[number] });
      toast(t.profile.saved);
    } catch (err) {
      setError(asRuleError(err));
    }
  }

  async function pref(v: { theme?: Theme; density?: Density }) {
    if (v.theme) applyTheme(v.theme);
    const u = await api("PATCH", "/api/me/preferences", v);
    qc.setQueryData(["session"], { ...session, user: u });
  }

  return (
    <>
      <PageHeader title={t.profile.title} subtitle={t.profile.subtitle} />
      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] items-start">
        {/* Cartão de identidade: a foto é o centro; o resto situa a pessoa no Sprezza. */}
        <section className="relative overflow-hidden flex flex-col items-center gap-4 p-6 pt-0 bg-surface border border-border rounded-lg text-center">
          <div className="absolute inset-x-0 top-0 h-20 bg-surface-sidebar" aria-hidden>
            <svg className="absolute right-4 top-3 opacity-30" width="88" height="56" viewBox="0 0 88 56" aria-hidden>
              <rect x="30" y="4" width="54" height="12" rx="6" fill="var(--on-ink)" />
              <rect x="16" y="22" width="50" height="12" rx="6" fill="var(--brand)" />
              <rect x="2" y="40" width="54" height="12" rx="6" fill="var(--on-ink)" />
            </svg>
          </div>
          <div className="relative mt-8 group">
            <Avatar name={p.name} userId={p.userId} hasAvatar={p.hasAvatar} version={p.avatarVersion} size="lg" ring />
            <button type="button" onClick={() => file.current?.click()} aria-label={p.hasAvatar ? t.profile.changePhoto : t.profile.addPhoto}
              className="absolute -bottom-1 -right-1 grid place-items-center size-9 rounded-full bg-accent text-on-accent border-2 border-surface cursor-pointer transition-transform duration-200 hover:scale-110">
              <Camera size={16} aria-hidden />
            </button>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={t.profile.photo}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) await photo(await imageToDataUrl(f, { square: true, max: 256 }));
              }} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-section-title">{p.name}</span>
            <span className="text-text-muted">{[p.jobTitle, p.department].filter(Boolean).join(", ") || t.roles[user.globalRole]}</span>
          </div>
          <dl className="m-0 w-full grid grid-cols-2 gap-px rounded-md overflow-hidden border border-border bg-border text-left">
            {[
              [t.profile.role, t.roles[user.globalRole]],
              [t.profile.username, p.username],
              [t.profile.company, p.companyName ?? "—"],
              [t.ui.home.yourProjects, t.profile.activeProjects(p.projects)],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-col gap-0.5 p-3 bg-surface">
                <dt className="text-caption text-text-muted">{k}</dt>
                <dd className="m-0 text-label truncate">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="m-0 text-caption text-text-muted">{t.profile.memberSince(fmtDate(p.memberSince))}</p>
          {p.hasAvatar && (
            <Button size="sm" variant="ghost" onClick={() => photo(null)}><Trash2 size={14} aria-hidden /> {t.profile.removePhoto}</Button>
          )}
          <p className="m-0 text-caption text-text-muted">{t.profile.photoHint}</p>
        </section>

        <div className="flex flex-col gap-6">
          <form onSubmit={submit} className="flex flex-col gap-5 p-6 bg-surface border border-border rounded-lg">
            <h2 className="m-0 text-subtitle">{t.profile.contact}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label={t.profile.email} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
              <TextField label={t.profile.phone} type="tel" value={phone} placeholder={t.profile.phonePlaceholder} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sz-bio" className="text-label">{t.profile.about}</label>
              <textarea id="sz-bio" rows={4} maxLength={500} value={bio} placeholder={t.profile.aboutPlaceholder} onChange={(e) => setBio(e.target.value)}
                className="px-3 py-2 rounded-md border border-border-strong bg-surface text-text resize-y focus:outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft" />
              <span className="text-caption text-text-muted num">{t.profile.aboutHint(bio.length)}</span>
            </div>
            <SelectField label={t.profile.homePage} value={homePage} onChange={(e) => setHomePage(e.target.value)}
              options={HOME_PAGES.map((h) => ({ value: h, label: t.profile.homePages[h]! }))} />
            {error && <BlockedPanel error={error} />}
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" variant="primary" disabled={update.isPending}>{t.profile.save}</Button>
              <span className="flex items-center gap-4 text-caption text-text-muted">
                <span className="inline-flex items-center gap-1.5"><Mail size={13} aria-hidden /> {p.email}</span>
                {p.phone && <span className="inline-flex items-center gap-1.5"><Phone size={13} aria-hidden /> {p.phone}</span>}
              </span>
            </div>
          </form>

          <section className="flex flex-col gap-5 p-6 bg-surface border border-border rounded-lg">
            <h2 className="m-0 text-subtitle">{t.profile.preferences}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label={t.profile.theme} value={user.theme} onChange={(e) => void pref({ theme: e.target.value as Theme })}
                options={(["light", "dark", "system"] as const).map((v) => ({ value: v, label: t.theme[v] }))} />
              <SelectField label={t.profile.density} value={user.density} onChange={(e) => void pref({ density: e.target.value as Density })}
                options={(["compact", "comfortable"] as const).map((v) => ({ value: v, label: t.profile.densities[v]! }))} />
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
