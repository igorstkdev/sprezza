import { NavLink, Outlet, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Clock, Kanban, Mail, Layers, KeyRound, DatabaseBackup, LayoutDashboard, Scale, FolderKanban, House, ListChecks, Wallet, LogOut, UserCog, Users } from "lucide-react";
import type { Theme } from "@sprezza/shared";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { applyTheme } from "../lib/theme";
import { ThemeSwitch } from "../components/ThemeSwitch";
import { LicenseBanner } from "../components/LicenseBanner";
import { NotificationBell } from "../components/NotificationBell";
import { t } from "../i18n/pt-BR";

const item =
  "flex items-center gap-2.5 h-9 px-3 rounded-md text-text-muted transition-colors duration-150 ease-out " +
  "hover:bg-surface-muted hover:text-text aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent aria-[current=page]:font-medium";

export function AppLayout() {
  const { session, can } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const user = session!.user;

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

  const icon = { size: 16, strokeWidth: 1.5, "aria-hidden": true } as const;
  return (
    <div className="min-h-full grid grid-cols-[240px_1fr]">
      <aside className="bg-surface-sidebar border-r border-border flex flex-col px-4 py-6 gap-6">
        <div className="px-3 text-subtitle tracking-[-0.01em]">{t.app.name}</div>
        <nav className="flex flex-col gap-0.5" aria-label="Menu principal">
          <NavLink to="/" end className={item}>
            <House {...icon} /> {t.nav.home}
          </NavLink>
          {can("viewDashboard") && (
            <NavLink to="/painel" className={item}>
              <LayoutDashboard {...icon} /> {t.nav.dashboard}
            </NavLink>
          )}
          <NavLink to="/projetos" className={item}>
            <FolderKanban {...icon} /> {t.nav.projects}
          </NavLink>
          <NavLink to="/quadros" className={item}>
            <Kanban {...icon} /> {t.nav.opsBoards}
          </NavLink>
          <NavLink to="/pessoas" className={item}>
            <Users {...icon} /> {t.nav.persons}
          </NavLink>
          <NavLink to="/horas" className={item}>
            <Clock {...icon} /> {t.nav.myHours}
          </NavLink>
          <NavLink to="/alertas" className={item}>
            <Bell {...icon} /> {t.nav.alerts}
          </NavLink>
          {can("viewCosts") && (
            <NavLink to="/valores-hora" className={item}>
              <Wallet {...icon} /> {t.nav.rateCards}
            </NavLink>
          )}
          {can("managePortfolio") && (
            <NavLink to="/portfolios" className={item}>
              <Layers {...icon} /> {t.nav.portfolios}
            </NavLink>
          )}
          {can("manageSimpleStatuses") && (
            <NavLink to="/status-simples" className={item}>
              <ListChecks {...icon} /> {t.nav.simpleStatuses}
            </NavLink>
          )}
          {can("manageSmtp") && (
            <NavLink to="/email" className={item}>
              <Mail {...icon} /> {t.nav.smtp}
            </NavLink>
          )}
          {can("manageLicense") && (
            <NavLink to="/licenca" className={item}>
              <KeyRound {...icon} /> {t.nav.license}
            </NavLink>
          )}
          {can("manageBackup") && (
            <NavLink to="/backups" className={item}>
              <DatabaseBackup {...icon} /> {t.nav.backups}
            </NavLink>
          )}
          {can("managePolicy") && (
            <NavLink to="/politica" className={item}>
              <Scale {...icon} /> {t.nav.policy}
            </NavLink>
          )}
          {can("manageUsers") && (
            <NavLink to="/usuarios" className={item}>
              <UserCog {...icon} /> {t.nav.users}
            </NavLink>
          )}
        </nav>
        <div className="mt-auto flex flex-col gap-3 px-3">
          <div>
            <div className="text-label">{user.personName}</div>
            <div className="text-caption text-text-muted">{t.roles[user.globalRole]}</div>
          </div>
          <button type="button" onClick={logout} className={`${item} -mx-3 cursor-pointer`}>
            <LogOut {...icon} /> {t.nav.logout}
          </button>
        </div>
      </aside>
      <div className="flex flex-col min-w-0">
        <header className="h-14 border-b border-border flex items-center justify-end px-12 bg-bg">
          <div className="flex items-center gap-3">
            <NotificationBell />
            <ThemeSwitch value={user.theme} onChange={setTheme} />
          </div>
        </header>
        <main className="px-12 py-8 flex flex-col gap-6 min-w-0">
          <LicenseBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-page-title tracking-[-0.015em]">{title}</h1>
        {subtitle && <p className="m-0 text-text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}
