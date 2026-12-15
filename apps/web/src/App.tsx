import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { useSession } from "./lib/session";
import { applyTheme } from "./lib/theme";
import { AppLayout } from "./layout/AppLayout";
import { LoginPage } from "./pages/LoginPage";
import { ChangePasswordPage } from "./pages/ChangePasswordPage";
import { HomePage } from "./pages/HomePage";
import { ReportPage } from "./pages/DashboardPage";
import { KpiPage } from "./pages/KpiPage";
import { PortfoliosPage } from "./pages/PortfoliosPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { PersonsPage } from "./pages/PersonsPage";
import { PersonDetailPage } from "./pages/PersonDetailPage";
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { RateCardsPage } from "./pages/RateCardsPage";
import { MyHoursPage } from "./pages/MyHoursPage";
import { UsersPage } from "./pages/UsersPage";
import { SimpleStatusesPage } from "./pages/SimpleStatusesPage";
import { AlertsPage } from "./pages/AlertsPage";
import { PolicyPage } from "./pages/PolicyPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { NotificationPrefsPage } from "./pages/NotificationPrefsPage";
import { SmtpPage } from "./pages/SmtpPage";
import { OpsBoardsPage } from "./pages/OpsBoardsPage";
import { OpsBoardPage } from "./pages/OpsBoardPage";
import { LicensePage } from "./pages/LicensePage";
import { BackupsPage } from "./pages/BackupsPage";
import { MaintenanceNotice } from "./components/MaintenanceNotice";
import { ProfilePage } from "./pages/ProfilePage";
import { CompaniesSettings, GeneralSettings, SettingsShell } from "./pages/SettingsPage";
import { t } from "./i18n/pt-BR";

export function App() {
  const { session, loading, can } = useSession();

  useEffect(() => {
    if (session) applyTheme(session.user.theme);
  }, [session]);

  if (loading) return <div className="p-12 text-text-muted">{t.common.loading}</div>;

  return (
    <BrowserRouter>
      <MaintenanceNotice />
      <Routes>
        {!session ? (
          <>
            <Route path="/entrar" element={<LoginPage />} />
            <Route path="*" element={<Navigate to="/entrar" replace />} />
          </>
        ) : session.user.mustChangePassword ? (
          <>
            <Route path="/trocar-senha" element={<ChangePasswordPage />} />
            <Route path="*" element={<Navigate to="/trocar-senha" replace />} />
          </>
        ) : (
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            {can("viewDashboard") && <Route path="painel" element={<KpiPage />} />}
            {can("viewDashboard") && <Route path="relatorio" element={<ReportPage />} />}
            {can("managePortfolio") && <Route path="portfolios" element={<PortfoliosPage />} />}
            <Route path="projetos" element={<ProjectsPage />} />
            <Route path="projetos/:id" element={<ProjectDetailPage />} />
            <Route path="quadros" element={<OpsBoardsPage />} />
            <Route path="quadros/:id" element={<OpsBoardPage />} />
            <Route path="pessoas" element={<PersonsPage />} />
            <Route path="pessoas/:id" element={<PersonDetailPage />} />
            <Route path="horas" element={<MyHoursPage />} />
            {can("viewCosts") && <Route path="valores-hora" element={<RateCardsPage />} />}
            <Route path="alertas" element={<AlertsPage />} />
            <Route path="notificacoes" element={<NotificationsPage />} />
            <Route path="notificacoes/preferencias" element={<NotificationPrefsPage />} />
            <Route path="perfil" element={<ProfilePage />} />
            {/* Configurações em abas (pedido do Igor, 14/12/2026): as telas antigas viram abas e mantêm o endereço. */}
            <Route element={<SettingsShell />}>
              <Route path="configuracoes" element={<GeneralSettings />} />
              {can("manageCompanies") && <Route path="configuracoes/empresas" element={<CompaniesSettings />} />}
              {can("manageSmtp") && <Route path="email" element={<SmtpPage />} />}
              {can("manageLicense") && <Route path="licenca" element={<LicensePage />} />}
              {can("manageBackup") && <Route path="backups" element={<BackupsPage />} />}
              {can("managePolicy") && <Route path="politica" element={<PolicyPage />} />}
              {can("manageSimpleStatuses") && <Route path="status-simples" element={<SimpleStatusesPage />} />}
            </Route>
            <Route path="usuarios" element={<UsersPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
      </Routes>
    </BrowserRouter>
  );
}
