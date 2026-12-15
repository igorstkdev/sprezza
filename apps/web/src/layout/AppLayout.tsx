import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import {
  Bell, BellRing, ChevronUp, FileBarChart, Clock, Kanban, Layers, LayoutDashboard, FolderKanban, House, LogOut, Settings, UserCog,
  UserRound, Users, Wallet, Menu, X, type LucideIcon,
} from "lucide-react";
import type { Capability, Theme } from "@sprezza/shared";
import { api } from "../lib/api";
import { useSession } from "../lib/session";
import { applyTheme } from "../lib/theme";
import { ThemeSwitch } from "../components/ThemeSwitch";
import { LicenseBanner } from "../components/LicenseBanner";
import { NotificationBell } from "../components/NotificationBell";
import { Avatar, BrandBlock } from "../components/Identity";
import { SearchButton } from "../components/SearchPalette";
import { MenuItem, Popover } from "../components/Popover";
import { useInSettings } from "./settings-context";
import { t } from "../i18n/pt-BR";

// Menu lateral no marinho da marca. O marcador esmeralda do item ativo repete a barra do
// meio da logo e desliza de um item para outro (motion layoutId).
const item =
  "group relative flex items-center gap-3 h-9 pl-3 pr-3 rounded-[10px] text-sidebar-text no-underline transition-colors duration-150 ease-out " +
  "hover:bg-sidebar-hover hover:text-sidebar-text-strong " +
  "aria-[current=page]:text-sidebar-text-strong aria-[current=page]:font-medium";

interface Entry {
  to: string;
  label: string;
  Icon: LucideIcon;
  /** Gesto do ícone ao passar o ponteiro (styles/index.css). */
  motion: "lift" | "nudge" | "turn" | "spin" | "pop" | "ring";
  end?: boolean;
  show?: boolean;
}

/** Tudo o que mora em Configurações: o item aparece para quem tem ao menos uma das abas. */
export const SETTINGS_CAPS: Capability[] = [
  "manageSettings", "manageCompanies", "manageLicense", "manageBackup", "manageSmtp", "managePolicy", "manageSimpleStatuses",
];
const SETTINGS_PATHS = ["/configuracoes", "/licenca", "/backups", "/email", "/politica", "/status-simples"];

export function AppLayout() {
  const { session, can } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const reduce = useReducedMotion();
  const [menuOpen, setMenuOpen] = useState(false);
  const user = session!.user;

  useEffect(() => setMenuOpen(false), [location.pathname]);

  async function setTheme(theme: Theme) {
    applyTheme(theme);
    await api("PATCH", "/api/me/preferences", { theme });
    qc.setQueryData(["session"], { ...session, user: { ...user, theme } });
  }

  // Sair (pedido do Igor, 14/12/2026): encerra a sessão e abre a tela de entrada do mesmo
  // endereço (na instalação, https://localhost:8443/entrar) com recarga completa, sem
  // sobrar tela nem dado em memória da sessão que terminou.
  async function logout() {
    try {
      await api("POST", "/api/auth/logout");
    } finally {
      qc.clear();
      window.location.replace("/entrar");
    }
  }

  const groups: { label: string; entries: Entry[] }[] = [
    {
      label: t.ui.navGroups.work,
      entries: [
        { to: "/", label: t.nav.home, Icon: House, motion: "lift", end: true },
        { to: "/painel", label: t.nav.dashboard, Icon: LayoutDashboard, motion: "pop", show: can("viewDashboard") },
        { to: "/relatorio", label: t.nav.report, Icon: FileBarChart, motion: "lift", show: can("viewDashboard") },
        { to: "/projetos", label: t.nav.projects, Icon: FolderKanban, motion: "lift" },
        { to: "/quadros", label: t.nav.opsBoards, Icon: Kanban, motion: "nudge" },
        { to: "/horas", label: t.nav.myHours, Icon: Clock, motion: "spin" },
        { to: "/alertas", label: t.nav.alerts, Icon: Bell, motion: "ring" },
      ],
    },
    {
      label: t.ui.navGroups.manage,
      entries: [
        { to: "/pessoas", label: t.nav.persons, Icon: Users, motion: "pop" },
        { to: "/valores-hora", label: t.nav.rateCards, Icon: Wallet, motion: "nudge", show: can("viewCosts") },
        { to: "/portfolios", label: t.nav.portfolios, Icon: Layers, motion: "lift", show: can("managePortfolio") },
      ],
    },
    {
      label: t.ui.navGroups.admin,
      entries: [
        { to: "/usuarios", label: t.nav.users, Icon: UserCog, motion: "pop", show: can("manageUsers") },
        { to: "/configuracoes", label: t.settings.title, Icon: Settings, motion: "spin", show: SETTINGS_CAPS.some(can) },
      ],
    },
  ];
  const isActive = (to: string, end?: boolean) =>
    to === "/configuracoes"
      ? SETTINGS_PATHS.some((p) => location.pathname.startsWith(p))
      : end
        ? location.pathname === to
        : location.pathname === to || location.pathname.startsWith(`${to}/`);

  return (
    <div className="min-h-full lg:grid lg:grid-cols-[256px_1fr]">
      {menuOpen && <div className="fixed inset-0 z-30 bg-brand-ink/50 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[256px] bg-surface-sidebar flex flex-col px-3 pt-6 pb-4 gap-6 overflow-y-auto transition-transform duration-250 ease-standard lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-3 min-h-11">
          <NavLink to="/" aria-label={t.app.name} className="block min-w-0">
            <BrandBlock />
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
                {visible.map(({ to, label, Icon, end, motion: m }) => {
                  const active = isActive(to, end);
                  return (
                    <NavLink key={to} to={to} end={end} className={item} aria-current={active ? "page" : undefined}>
                      {active && (
                        <motion.span
                          layoutId="sz-nav-active"
                          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 40 }}
                          className="absolute inset-0 rounded-[10px] bg-sidebar-active before:absolute before:left-[-12px] before:top-2 before:bottom-2 before:w-1 before:rounded-r-full before:bg-brand"
                          aria-hidden
                        />
                      )}
                      <Icon size={17} strokeWidth={1.75} className={`relative sz-ico sz-ico-${m}`} aria-hidden />
                      <span className="relative">{label}</span>
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="mt-auto pt-4 border-t border-on-ink/10">
          <Popover
            label={t.userMenu.label}
            up
            align="start"
            width={232}
            trigger={({ open, toggle, id }) => (
              <button
                type="button"
                onClick={toggle}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                aria-label={`${t.userMenu.label}: ${user.personName}`}
                className="group w-full flex items-center gap-3 px-2 py-1.5 rounded-[10px] text-left cursor-pointer transition-colors duration-150 hover:bg-sidebar-hover aria-expanded:bg-sidebar-hover"
              >
                <Avatar name={user.personName} userId={user.id} hasAvatar={user.hasAvatar} version={user.avatarVersion} />
                <span className="flex flex-col min-w-0 flex-1">
                  <span className="text-label text-sidebar-text-strong truncate">{user.personName}</span>
                  <span className="text-caption text-sidebar-text truncate">{t.roles[user.globalRole]}</span>
                </span>
                <ChevronUp size={16} className="text-sidebar-text transition-transform duration-200 group-aria-expanded:rotate-180" aria-hidden />
              </button>
            )}
          >
            {(close) => (
              <>
                <MenuItem icon={<UserRound size={16} strokeWidth={1.75} className="sz-ico sz-ico-pop" aria-hidden />} onSelect={() => { close(); navigate("/perfil"); }}>
                  {t.userMenu.profile}
                </MenuItem>
                <MenuItem icon={<BellRing size={16} strokeWidth={1.75} className="sz-ico sz-ico-ring" aria-hidden />} onSelect={() => { close(); navigate("/notificacoes/preferencias"); }}>
                  {t.userMenu.notifications}
                </MenuItem>
                <div className="my-1 h-px bg-border" aria-hidden />
                <MenuItem danger icon={<LogOut size={16} strokeWidth={1.75} className="sz-ico sz-ico-nudge" aria-hidden />} onSelect={() => { close(); void logout(); }}>
                  {t.nav.logout}
                </MenuItem>
              </>
            )}
          </Popover>
        </div>
      </aside>
      <div className="flex flex-col min-w-0 min-h-screen">
        <header className="sticky top-0 z-20 h-16 flex items-center gap-4 px-5 lg:px-12 bg-bg/85 backdrop-blur border-b border-border">
          <button type="button" className="lg:hidden grid place-items-center size-9 shrink-0 rounded-md border border-border bg-surface cursor-pointer" onClick={() => setMenuOpen(true)} aria-label={t.ui.openMenu}>
            <Menu size={18} aria-hidden />
          </button>
          <SearchButton />
          <div className="ml-auto flex items-center gap-3">
            <NotificationBell />
            <ThemeSwitch value={user.theme} onChange={setTheme} />
          </div>
        </header>
        <motion.main
          key={location.pathname}
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
          className="flex-1 px-5 lg:px-12 py-8 flex flex-col gap-6 min-w-0"
        >
          <LicenseBanner />
          <Outlet />
        </motion.main>
        <footer className="px-5 lg:px-12 py-5 border-t border-border">
          <p className="m-0 text-caption text-text-muted">{t.footer}</p>
        </footer>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, before }: { title: string; subtitle?: string; actions?: React.ReactNode; before?: React.ReactNode }) {
  const nested = useInSettings();
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex flex-col gap-1.5 min-w-0">
        {before}
        {nested ? <h2 className="m-0 text-section-title">{title}</h2> : <h1 className="m-0 text-page-title tracking-[-0.025em]">{title}</h1>}
        {subtitle && <p className="m-0 text-text-muted max-w-[72ch]">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}
