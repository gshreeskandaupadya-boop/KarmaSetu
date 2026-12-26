import { useMemo } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../A/client/context/AuthContext';
import { ToastProvider } from '../../A/client/components/Toast';
import Navbar from '../../A/client/components/Navbar';
import ProtectedRoute from '../../A/client/components/ProtectedRoute';
import Loader from '../../A/client/components/Loader';
import OfflineSyncManager from '../../B/client/modules/tasks/components/OfflineSyncManager';

/**
 * AUTO-WIRING: every module (owned by any member) drops a routes.jsx here and
 * is picked up automatically. No member ever edits App.jsx again.
 * Each module default-exports:
 *   [{ path, element, roles: string[], public?: boolean, nav?: { label } }]
 */
const modules = import.meta.glob('../../*/client/modules/*/routes.jsx', { eager: true });

const moduleRoutes = Object.entries(modules).flatMap(([file, mod]) => {
  const routes = mod.default || [];
  return routes.map((route) => ({ ...route, file }));
});

const LANDING_BY_ROLE = {
  Admin: '/admin/dashboard',
  Officer: '/officer',
  Supervisor: '/supervisor',
  Worker: '/worker',
};

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <Loader label="Loading KarmaSetu…" />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={LANDING_BY_ROLE[user.role] || '/login'} replace />;
}

function NotFound() {
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-lg px-4 py-16 text-center">
      <p className="text-5xl" aria-hidden="true">
        🧭
      </p>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">
        That screen is unavailable or your role does not have access.
      </p>
      {user && (
        <Link to={LANDING_BY_ROLE[user.role] || '/'} className="btn-primary mt-6">
          Back to my dashboard
        </Link>
      )}
    </div>
  );
}

function Shell() {
  const { user } = useAuth();

  // Navbar menu is built purely from the `nav` entries the modules declare,
  // filtered by the logged-in user's role.
  const navItems = useMemo(() => {
    if (!user) return [];
    return moduleRoutes
      .filter((route) => route.nav?.label && !route.public)
      .filter((route) => !route.roles?.length || route.roles.includes(user.role))
      .map((route) => ({ path: route.path, label: route.nav.label }))
      .filter((item, index, all) => all.findIndex((other) => other.path === item.path) === index);
  }, [user]);

  return (
    <div className="min-h-screen bg-slate-50">
      <OfflineSyncManager />
      <Navbar navItems={navItems} />
      <main className="pb-12">
        <Routes>
          <Route path="/" element={<HomeRedirect />} />

          {moduleRoutes.map((route) =>
            route.public ? (
              <Route key={route.path} path={route.path} element={route.element} />
            ) : (
              <Route
                key={route.path}
                path={route.path}
                element={
                  <ProtectedRoute roles={route.roles || []}>{route.element}</ProtectedRoute>
                }
              />
            )
          )}

          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-400">
        KarmaSetu · cross-scheme accountability layer · external references are not live integrations
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Shell />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
