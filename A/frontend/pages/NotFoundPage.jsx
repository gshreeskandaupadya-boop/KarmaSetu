import React from 'react';
import { useNavigate } from 'react-router-dom';
import { LANDING_BY_ROLE } from '../services/shared/constants';
import { useAuth } from '../contexts/AuthContext';
import { useLang } from '../contexts/LangContext';

export function NotFoundPage() {
  const { user } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const home = LANDING_BY_ROLE[user?.role] || '/login';

  return (
    <div className="card mx-auto max-w-xl p-8 text-center">
      <p className="text-5xl font-extrabold text-[#0F5E59]">404</p>
      <h1 className="mt-3 text-xl font-bold text-[#16212B]">{t('notFoundTitle')}</h1>
      <p className="mt-2 text-sm text-muted">The page you requested does not exist in KarmaSetu. Check the link or return to your home screen.</p>
      <button type="button" className="btn-primary mt-6" onClick={() => navigate(home)}>
        {t('backToHome')}
      </button>
    </div>
  );
}
