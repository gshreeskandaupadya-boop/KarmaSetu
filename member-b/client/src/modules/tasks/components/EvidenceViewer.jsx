import { formatDate } from '../utils/format';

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
                  <a href={item.photoPath} target="_blank" rel="noreferrer">
                    <img
                      src={item.photoPath}
                      alt={`Evidence for task submitted ${formatDate(item.capturedAt)}`}
                      className="h-40 w-full rounded-lg border border-slate-200 object-cover"
                      loading="lazy"
                    />
                  </a>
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
                      <span className="text-slate-400">({item.geoSource === 'manual' ? 'manual entry' : 'browser'})</span>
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
                {item.remarks && (
                  <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{item.remarks}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
