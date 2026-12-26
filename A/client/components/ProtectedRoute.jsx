import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Loader from './Loader';

/**
 * Guards every module route that App.jsx registers.
 * - no session  -> /login (remembering where the user was heading)
 * - wrong role  -> friendly 403 panel, never a redirect loop
 */
export default function ProtectedRoute({ roles = [], children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <Loader label="Checking your session…" />;

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  const allowed = roles.flat().filter(Boolean);
  if (allowed.length && !allowed.includes(user.role)) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="card p-8 text-center">
          <p className="text-4xl" aria-hidden="true">
            🔒
          </p>
          <h1 className="mt-3 text-xl font-bold text-slate-900">Restricted section</h1>
          <p className="mt-2 text-sm text-slate-600">
            The <span className="font-semibold">{user.role}</span> role cannot open this page. Ask an
            administrator if you believe this is a mistake.
          </p>
        </div>
      </div>
    );
  }

  return children;
}
