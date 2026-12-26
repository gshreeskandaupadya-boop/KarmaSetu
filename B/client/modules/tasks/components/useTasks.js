import { useCallback, useEffect, useState } from 'react';
import api from '../../../../../A/client/api/axios';

export default function useTasks(filters = {}, { enabled = true } = {}) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 1 });
  const query = JSON.stringify(filters || {});
  const load = useCallback(async (requestedPage = page) => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      const params = Object.fromEntries(Object.entries(JSON.parse(query)).filter(([, value]) => value !== '' && value !== undefined && value !== null));
      const { data } = await api.get('/tasks', { params: { ...params, page: requestedPage, limit: 50 } });
      setTasks(data.data?.items || []);
      setPagination(data.data?.pagination || { page: requestedPage, limit: 50, total: 0, pages: 1 });
      setPage(requestedPage);
    } catch (err) { setError(err.message || 'Could not load tasks'); setTasks([]); }
    finally { setLoading(false); }
  }, [query, enabled, page]);
  useEffect(() => { setPage(1); load(1); }, [query, enabled]);
  return { tasks, loading, error, reload: () => load(page), page, setPage: (next) => load(next), pagination, setTasks };
}
