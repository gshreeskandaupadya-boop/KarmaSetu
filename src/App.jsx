import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { LangProvider } from './contexts/LangContext';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { DataProvider } from './contexts/DataContext';
import { useLang } from './contexts/LangContext';
import { AppShell } from './layouts/AppShell';
import { WorkerShell } from './layouts/WorkerShell';
import { ForbiddenView } from './components/ui';
import { LANDING_BY_ROLE } from './services/shared/constants';

import { LoginPage, SetPasswordPage } from './pages/AuthPages';
import { PublicTaskPage, PrivacyPage } from './pages/PublicPages';
import { AdminOverviewPage, UsersPage, SchemesPage, WorkflowBuilderPage } from './pages/AdminPages';
import { OfficerDashboardPage, CreateTaskPage, TasksListPage, TaskDetailPage } from './pages/OfficerPages';
import {
  WorkerHomePage,
  WorkerYourTasksPage,
  WorkerTaskDetailPage,
  SyncQueuePage,
  WorkerAlertsPage,
} from './pages/WorkerPages';
import { AccountPage } from './pages/AccountPage';
import { SupervisorQueuePage, ReviewPage, FieldTeamPage } from './pages/SupervisorPages';
import {
  IssuesListPage,
  IssueDetailPage,
  CorrectiveActionsPage,
  CorrectiveActionDetailPage,
  VerifyCorrectionPage,
} from './pages/IssuePages';
import {
  ReportsPage,
  NotificationsPage,
  AuditPage,
  ClosureRecordPage,
  NotFoundPage,
} from './pages/MiscPages';
import { txt } from './i18nPages';

const NON_WORKER_ROLES = ['Admin', 'Officer', 'Supervisor'];
const ALL_ROLES = ['Admin', 'Officer', 'Supervisor', 'Worker'];

function FullScreenLoading() {
  const { t } = useLang();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[#F5F7F8] px-4 text-center">
      <p className="text-xl font-bold text-[#0F5E59]">{txt('KarmaSetu')}</p>
      <p className="mt-2 text-sm text-muted">{t('loading')}</p>
      <p className="mt-10 text-xs text-muted">{t('disclaimer')}</p>
    </div>
  );
}

function ShellFrame({ mode = 'app', children }) {
  const { user } = useAuth();
  if (mode === 'worker' || (mode === 'auto' && user?.role === 'Worker')) {
    return <WorkerShell>{children}</WorkerShell>;
  }
  return <AppShell>{children}</AppShell>;
}

function Guard({ roles, shell = 'app', children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (loading) return <FullScreenLoading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.mustChangePassword || !String(user.name || '').trim()) return <Navigate to="/set-password" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <ShellFrame mode="auto">
        <ForbiddenView message={user?.role ? `The ${user.role} role cannot open this page.` : undefined} onHome={() => navigate(LANDING_BY_ROLE[user.role] || '/')} />
      </ShellFrame>
    );
  }
  return <ShellFrame mode={shell}>{children}</ShellFrame>;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoading />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword || !String(user.name || '').trim()) return <Navigate to="/set-password" replace />;
  return <Navigate to={LANDING_BY_ROLE[user.role] || '/officer'} replace />;
}

function LoginRoute() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoading />;
  if (user && (user.mustChangePassword || !String(user.name || '').trim())) return <Navigate to="/set-password" replace />;
  if (user) return <Navigate to={LANDING_BY_ROLE[user.role] || '/officer'} replace />;
  return <LoginPage />;
}

function PasswordRoute() {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoading />;
  if (!user) return <Navigate to="/login" replace />;
  return <SetPasswordPage />;
}

function TaskDetailForRole() {
  const { user } = useAuth();
  if (user?.role === 'Worker') return <WorkerTaskDetailPage />;
  return <TaskDetailPage />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginRoute />} />
      <Route path="/set-password" element={<PasswordRoute />} />
      <Route path="/change-password" element={<PasswordRoute />} />

      {/* Public (no login): QR work-status tracker + privacy notice */}
      <Route path="/track/:token" element={<PublicTaskPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />

      {/* Admin */}
      <Route path="/admin" element={<Navigate to="/admin/overview" replace />} />
      <Route path="/admin/dashboard" element={<Navigate to="/admin/overview" replace />} />
      <Route path="/admin/overview" element={<Guard roles={['Admin']}><AdminOverviewPage /></Guard>} />
      <Route path="/admin/users" element={<Guard roles={['Admin']}><UsersPage /></Guard>} />
      <Route path="/workflows" element={<Guard roles={['Admin']}><WorkflowBuilderPage /></Guard>} />
      <Route path="/admin/workflows" element={<Guard roles={['Admin']}><WorkflowBuilderPage /></Guard>} />
      <Route path="/schemes" element={<Guard roles={['Admin']}><SchemesPage /></Guard>} />
      <Route path="/admin/schemes" element={<Guard roles={['Admin']}><SchemesPage /></Guard>} />

      {/* Officer */}
      <Route path="/officer" element={<Guard roles={['Officer']}><OfficerDashboardPage /></Guard>} />
      <Route path="/tasks/new" element={<Guard roles={['Officer']}><CreateTaskPage /></Guard>} />

      {/* Supervisor */}
      <Route path="/supervisor" element={<Guard roles={['Supervisor']}><SupervisorQueuePage /></Guard>} />
      <Route path="/field-team" element={<Guard roles={['Supervisor']}><FieldTeamPage /></Guard>} />
      <Route path="/my-team" element={<Guard roles={['Admin', 'Officer', 'Supervisor']}><FieldTeamPage /></Guard>} />
      <Route path="/supervisor/review/:taskId" element={<Guard roles={['Supervisor']} shell="app"><ReviewPage /></Guard>} />
      <Route path="/review/:taskId" element={<Guard roles={['Supervisor']} shell="app"><ReviewPage /></Guard>} />

      {/* Tasks — shared read routes with role-aware shell and actions */}
      <Route path="/tasks" element={<Guard roles={NON_WORKER_ROLES}><TasksListPage /></Guard>} />
      {['/tasks/:taskId', '/admin/tasks/:taskId', '/officer/tasks/:taskId', '/supervisor/tasks/:taskId'].map((p) => (
        <Route key={p} path={p} element={<Guard roles={ALL_ROLES} shell="auto"><TaskDetailForRole /></Guard>} />
      ))}
      <Route path="/officer/tasks/:taskId/close" element={<Guard roles={['Officer']}><TaskDetailPage initialCloseOpen /></Guard>} />
      <Route path="/tasks/:taskId/close" element={<Guard roles={['Officer']}><TaskDetailPage initialCloseOpen /></Guard>} />
      <Route path="/tasks/:taskId/closure" element={<Guard roles={ALL_ROLES} shell="auto"><ClosureRecordPage /></Guard>} />
      <Route path="/closure/:taskId" element={<Guard roles={ALL_ROLES} shell="auto"><ClosureRecordPage /></Guard>} />

      {/* Worker */}
      <Route path="/worker" element={<Guard roles={['Worker']} shell="worker"><WorkerHomePage /></Guard>} />
      <Route path="/worker/your-tasks" element={<Guard roles={['Worker']} shell="worker"><WorkerYourTasksPage /></Guard>} />
      <Route path="/worker/tasks/:taskId" element={<Guard roles={['Worker']} shell="worker"><WorkerTaskDetailPage /></Guard>} />
      <Route path="/worker/tasks/:taskId/evidence" element={<Guard roles={['Worker']} shell="worker"><WorkerTaskDetailPage evidenceOnly /></Guard>} />
      <Route path="/worker/sync" element={<Guard roles={['Worker']} shell="worker"><SyncQueuePage /></Guard>} />
      <Route path="/sync" element={<Guard roles={['Worker']} shell="worker"><SyncQueuePage /></Guard>} />
      <Route path="/worker/alerts" element={<Guard roles={['Worker']} shell="worker"><WorkerAlertsPage /></Guard>} />
      {/* The old Worker "Me" tab now opens the shared Account page. */}
      <Route path="/worker/me" element={<Navigate to="/account" replace />} />

      {/* Account — all four roles, role-aware shell (WorkerShell for Workers) */}
      <Route path="/account" element={<Guard roles={ALL_ROLES} shell="auto"><AccountPage /></Guard>} />

      {/* Issues & corrective actions */}
      <Route path="/issues" element={<Guard roles={['Officer', 'Supervisor', 'Worker']} shell="auto"><IssuesListPage /></Guard>} />
      <Route path="/issues/:issueRef" element={<Guard roles={['Officer', 'Supervisor', 'Worker']} shell="auto"><IssueDetailPage /></Guard>} />
      <Route path="/corrective-actions" element={<Guard roles={['Officer', 'Supervisor', 'Worker']} shell="auto"><CorrectiveActionsPage /></Guard>} />
      <Route path="/corrective-actions/:id/verify" element={<Guard roles={['Supervisor', 'Officer']} shell="auto"><VerifyCorrectionPage /></Guard>} />
      <Route path="/corrective-actions/:id" element={<Guard roles={['Officer', 'Supervisor', 'Worker']} shell="auto"><CorrectiveActionDetailPage /></Guard>} />
      <Route path="/supervisor/verify/:ref" element={<Guard roles={['Supervisor', 'Officer']} shell="auto"><VerifyCorrectionPage /></Guard>} />
      <Route path="/verify/:ref" element={<Guard roles={['Supervisor', 'Officer']} shell="auto"><VerifyCorrectionPage /></Guard>} />
      <Route path="/verification/:ref" element={<Guard roles={['Supervisor', 'Officer']} shell="auto"><VerifyCorrectionPage /></Guard>} />

      {/* Reports, audit, notifications */}
      <Route path="/reports" element={<Guard roles={NON_WORKER_ROLES}><ReportsPage /></Guard>} />
      <Route path="/audit" element={<Guard roles={['Admin', 'Officer']}><AuditPage /></Guard>} />
      <Route path="/notifications" element={<Guard roles={ALL_ROLES} shell="auto"><NotificationsPage /></Guard>} />

      {/* Fallback 404 inside shell */}
      <Route path="*" element={<Guard roles={ALL_ROLES} shell="auto"><NotFoundPage /></Guard>} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <LangProvider>
        <ToastProvider>
          <DataProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </DataProvider>
        </ToastProvider>
      </LangProvider>
    </AuthProvider>
  );
}
