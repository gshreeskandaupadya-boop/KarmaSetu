import { useEffect } from 'react';
import { useAuth } from '../../../../../A/client/context/AuthContext';
import { syncQueuedEvidence } from '../offlineEvidenceSync';

/** Authenticated background sync; queued evidence remains explicitly local until accepted. */
export default function OfflineSyncManager() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return undefined;
    const sync = () => syncQueuedEvidence().then((result) => window.dispatchEvent(new CustomEvent('karmasetu:offline-sync-complete', { detail: result }))).catch(() => {});
    window.addEventListener('online', sync);
    if (navigator.onLine) sync();
    return () => window.removeEventListener('online', sync);
  }, [user?.id]);
  return null;
}
