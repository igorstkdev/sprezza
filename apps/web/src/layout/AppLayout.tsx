import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell, Clock, Kanban, Mail, Layers, KeyRound, DatabaseBackup, LayoutDashboard, Scale, FolderKanban, House,
  ListChecks, Wallet, LogOut, UserCog, Users, Menu, X, type LucideIcon,
} from "lucide-react";
import type { Theme } from "@sprezza/shared";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { applyTheme } from "../lib/theme";
import { ThemeSwitch } from "../components/ThemeSwitch";
import { LicenseBanner } from "../components/LicenseBanner";
import { NotificationBell } from "../components/NotificationBell";
import { initials } from "../components/brand";
import { t } from "../i18n/pt-BR";

// Menu lateral no marinho da marca. O marcador esmeralda do item ativo repete a barra do meio da logo.
const item =
  "relative flex items-center gap-3 h-9 pl-3 pr-3 rounded-[10px] text-sidebar-text no-underline transition-colors duration-150 ease-out " +
  "hover:bg-sidebar-hover hover:text-sidebar-text-strong " +
  "aria-[current=page]:bg-sidebar-active aria-[current=page]:text-sidebar-text-strong aria-[current=page]:font-medium " +
  "before:absolute before:left-[-12px] before:top-2 before:bottom-2 before:w-1 before:rounded-r-full before:bg-brand before:opacity-0 aria-[current=page]:before:opacity-100";

interface Entry {
  to: string;
  label: string;
  Icon: LucideIcon;
  end?: boolean;
  show?: boolean;
}

export function AppLayout() {
  const { session, can } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const user = session!.user;

  useEffect(() => setMenuOpen(false), [location.pathname]);

  async function setTheme(theme: Theme) {
    applyTheme(theme);
    await api("PATCH", "/api/me/preferences", { theme });
    qc.setQueryData(["session"], { ...session, user: { ...user, theme } });
  }

  async function logout() {
    await api("POST", "/api/auth/logout");
    qc.clear();
    navigate("/entrar");
  }

  const groups: { label: string; entries: Entry[] }[] = [
    {
      label: t.ui.navGroups.work,
      entries: [
        { to: "/", label: t.nav.home, Icon: House, end: true },
        { to: "/painel", label: t.nav.dashboard, Icon: LayoutDashboard, show: can("viewDashboard") },
        { to: "/projetos", label: t.nav.projects, Icon: FolderKanban },
        { to: "/quadros", label: t.nav.opsBoards, Icon: Kanban },
        { to: "/horas", label: t.nav.myHours, Icon: Clock },
        { to: "/alertas", label: t.nav.alerts, Icon: Bell },
      ],
    },
    {
      label: t.ui.navGroups.manage,
      entries: [
        { to: "/pessoas", label: t.nav.persons, Icon: Users },
        { to: "/valores-hora", label: t.nav.rateCards, Icon: Wallet, show: can("viewCosts") },
        { to: "/portfolios", label: t.nav.portfolios, Icon: Layers, show: can("managePortfolio") },
        { to: "/status-simples", label: t.nav.simpleStatuses, Icon: ListChecks, show: can("manageSimpleStatuses") },
      ],
    },
    {
      label: t.ui.navGroups.admin,
      entries: [
        { to: "/usuarios", label: t.nav.users, Icon: UserCog, show: can("manageUsers") },
        { to: "/email", label: t.nav.smtp, Icon: Mail, show: can("manageSmtp") },
        { to: "/licenca", label: t.nav.license, Icon: KeyRound, show: can("manageLicense") },
        { to: "/backups", label: t.nav.backups, Icon: DatabaseBackup, show: can("manageBackup") },
        { to: "/politica", label: t.nav.policy, Icon: Scale, show: can("managePolicy") },
      ],
    },
  ];

  return (
    <div className="min-h-full lg:grid lg:grid-cols-[256px_1fr]">
      {menuOpen && <div className="fixed inset-0 z-30 bg-brand-ink/50 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[256px] bg-surface-sidebar flex flex-col px-3 pt-6 pb-4 gap-6 overflow-y-auto transition-transform duration-250 ease-standard lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-3">
          <NavLink to="/" aria-label={t.app.name} className="block">
            <img src="/brand/sprezza-logo-negativo.svg" alt="Sprezza" className="h-11 w-auto -ml-3" />
          </NavLink>
          <button type="button" className="lg:hidden grid place-items-center size-8 rounded-md text-sidebar-text hover:text-on-ink cursor-pointer" onClick={() => setMenuOpen(false)} aria-label={t.ui.closeMenu}>
            <X size={18} aria-hidden />
          </button>
        </div>
        <nav className="flex flex-col gap-5" aria-label="Menu principal">
          {groups.map((g) => {
            const visible = g.entries.filter((e) => e.show !== false);
            if (visible.length === 0) return null;
            return (
              <div key={g.label} className="flex flex-col gap-0.5">
                <span className="px-3 pb-1.5 text-caption font-medium text-sidebar-text/70">{g.label}</span>
                {visible.map(({ to, label, Icon, end }) => (
                  <NavLink key={to} to={to} end={end} className={item}>
                    <Icon size={17} strokeWidth={1.75} aria-hidden />
                    {label}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="mt-auto flex items-center gap-3 px-2 pt-4 border-t border-on-ink/10">
          <span className="grid place-items-center size-9 shrink-0 rounded-full bg-brand text-brand-ink text-label font-bold" aria-hidden>
            {initials(user.personName)}
          </span>
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-label text-sidebar-text-strong truncate">{user.personName}</span>
            <span className="text-caption text-sidebar-text truncate">{t.roles[user.globalRole]}</span>
          </div>
          <button
            type="button"
            onClick={logout}
            title={t.nav.logout}
            aria-label={t.nav.logout}
            className="grid place-items-center size-8 shrink-0 rounded-md text-sidebar-text cursor-pointer transition-colors duration-150 hover:bg-sidebar-hover hover:text-on-ink"
          >
            <LogOut size={16} aria-hidden />
          </button>
        </div>
      </aside>
      <div className="flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 flex items-center justify-between gap-4 px-5 lg:px-12 bg-bg/85 backdrop-blur border-b border-border">
          <button type="button" className="lg:hidden grid place-items-center size-9 rounded-md border border-border bg-surface cursor-pointer" onClick={() => setMenuOpen(true)} aria-label={t.ui.openMenu}>
            <Menu size={18} aria-hidden />
          </button>
          <div className="ml-auto flex items-center gap-3">
            <NotificationBell />
            <ThemeSwitch value={user.theme} onChange={setTheme} />
          </div>
        </header>
        <main className="px-5 lg:px-12 py-8 flex flex-col gap-6 min-w-0">
          <LicenseBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, before }: { title: string; subtitle?: string; actions?: React.ReactNode; before?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex flex-col gap-1.5 min-w-0">
        {before}
        <h1 className="m-0 text-page-title tracking-[-0.025em]">{title}</h1>
        {subtitle && <p className="m-0 text-text-muted max-w-[72ch]">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}
