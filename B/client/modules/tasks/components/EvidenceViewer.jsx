import { useEffect, useState } from 'react';
import api from '../../../../../A/client/api/axios';
import { formatDate } from '../utils/format';

function EvidenceImage({ item }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    let objectUrl;
    let active = true;
    if (!item.photoPath) return undefined;
    api.get(item.photoPath.replace(/^\/api\//, ''), { responseType: 'blob' })
      .then(({ data }) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(data);
        setUrl(objectUrl);
      })
      .catch(() => { if (active) setError(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.photoPath]);
  if (!url) return <div className="flex h-40 items-center justify-center rounded-lg border border-slate-200 text-xs text-slate-400">{error ? 'Photo unavailable or access denied' : 'Loading secured photo…'}</div>;
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Evidence submitted ${formatDate(item.capturedAt)}`} className="h-40 w-full rounded-lg border border-slate-200 object-cover" loading="lazy" /></a>;
}

/** Read-only evidence cards. Officer and Supervisor both see this view. */
export default function EvidenceViewer({ evidence = [], canUpload = false, taskId, requirements }) {
  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Evidence</h2>
          <p className="text-xs text-slate-400">
            Immutable once submitted · {evidence.length} record{evidence.length === 1 ? '' : 's'}
          </p>
        </div>
        {requirements && (
          <span className="text-[11px] font-medium text-slate-500">
            Required: {['photo', 'geoTag', 'timestamp', 'remarks'].filter((k) => requirements[k]).join(', ') || 'none'}
          </span>
        )}
      </div>

      {!evidence.length ? (
        <div className="card-body">
          <p className="text-sm text-slate-500">No evidence has been submitted for this task yet.</p>
          {canUpload && (
            <a href={`/supervisor/${taskId}/evidence`} className="btn-primary mt-3">
              Submit evidence
            </a>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {evidence.map((item) => (
            <li key={item._id} className="card-body grid gap-4 sm:grid-cols-[220px_1fr]">
              <div>
                {item.photoPath ? (
                  <EvidenceImage item={item} />
                ) : (
                  <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400">
                    No photo attached
                  </div>
                )}
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    Submitted
                  </span>
                  <span className="text-xs text-slate-500">by {item.submittedBy?.name || 'Supervisor'}</span>
                </div>
                <dl className="grid gap-1.5 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="font-semibold text-slate-500">Captured at</dt>
                    <dd className="text-slate-800">{formatDate(item.capturedAt)}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-500">Recorded at (server)</dt>
                    <dd className="text-slate-800">{formatDate(item.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-500">Coordinates</dt>
                    <dd className="text-slate-800">
                      {item.lat?.toFixed(6)}, {item.lng?.toFixed(6)}{' '}
                      <span className="text-slate-400">({item.geoSource === 'manual' ? 'manual entry' : item.geoSource === 'worksite' ? 'task worksite coordinates' : 'device-reported browser location (unverified)'})</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-500">Open map</dt>
                    <dd>
                      <a
                        className="font-semibold text-brand-700 hover:underline"
                        href={`https://www.openstreetmap.org/?mlat=${item.lat}&mlon=${item.lng}#map=17/${item.lat}/${item.lng}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View on OpenStreetMap ↗
                      </a>
                    </dd>
                  </div>
                </dl>
                {item.discrepancyFlag?.active && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Discrepancy flagged: {item.discrepancyFlag.reason}</p>}
                {item.remarks && (
                  <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{item.remarks}</p>
                )}
                {item.reviewHistory?.length > 0 && <details className="text-xs"><summary className="cursor-pointer font-semibold text-slate-600">Review history ({item.reviewHistory.length})</summary><ol className="mt-2 space-y-1 text-slate-500">{item.reviewHistory.map((entry, index) => <li key={`${entry.action}-${index}`}>{entry.action} · {entry.by?.name || 'reviewer'} · {formatDate(entry.at)}{entry.reason ? ` · ${entry.reason}` : ''}</li>)}</ol></details>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
