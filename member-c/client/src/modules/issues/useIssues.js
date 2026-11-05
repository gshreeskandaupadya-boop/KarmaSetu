import { useCallback, useEffect, useState } from 'react';
import api from '../../api/axios';
import { DUMMY_ISSUES } from './dummyData';

/**
 * Loads the seeded read-only issues. If the database has not been seeded (or
 * the request fails) the screens fall back to the bundled dummy data, so the
 * static Phase II UI is always demoable.
 */
export default function useIssues() {
  const [issues, setIssues] = useState(DUMMY_ISSUES);
  const [source, setSource] = useState('dummy');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/issues');
      if (Array.isArray(data.data) && data.data.length) {
        setIssues(data.data);
        setSource('api');
      } else {
        setIssues(DUMMY_ISSUES);
        setSource('dummy');
      }
    } catch {
      setIssues(DUMMY_ISSUES);
      setSource('dummy');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { issues, source, loading, reload: load };
}
