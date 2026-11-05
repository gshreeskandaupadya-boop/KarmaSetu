import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios';

/**
 * Small data hook shared by the four task screens.
 * Re-fetches whenever the filter object changes and exposes a manual reload
 * for after mutations.
 */
export default function useTasks(filters = {}, { enabled = true } = {}) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState('');

  const query = JSON.stringify(filters || {});

  const load = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      const params = Object.fromEntries(
        Object.entries(JSON.parse(query)).filter(([, value]) => value !== '' && value !== undefined && value !== null)
      );
      const { data } = await api.get('/tasks', { params });
      setTasks(data.data || []);
    } catch (err) {
      setError(err.message || 'Could not load tasks');
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [query, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  return { tasks, loading, error, reload: load, setTasks };
}
