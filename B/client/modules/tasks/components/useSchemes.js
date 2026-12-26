import { useCallback, useEffect, useState } from 'react';
import api from '../../../../../A/client/api/axios';

/** Schemes assigned to the signed-in user (used by filters everywhere). */
export default function useSchemes() {
  const [schemes, setSchemes] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/schemes');
      setSchemes(data.data || []);
    } catch {
      setSchemes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { schemes, loading, reload: load };
}
