export default function TaskFilters({ filters, setFilters, schemes = [], showStatus = true, showScheme = true }) {
  const update = (key, value) => setFilters((prev) => ({ ...prev, [key]: value }));

  return (
    <div className="card-body flex flex-wrap items-end gap-3 border-b border-slate-100">
      {showScheme && (
        <div className="min-w-[150px]">
          <label className="label" htmlFor="filter-scheme">
            Scheme
          </label>
          <select
            id="filter-scheme"
            className="input"
            value={filters.scheme || ''}
            onChange={(e) => update('scheme', e.target.value)}
          >
            <option value="">All schemes</option>
            {schemes.map((scheme) => (
              <option key={scheme._id || scheme.id} value={scheme._id || scheme.id}>
                {scheme.code}
              </option>
            ))}
          </select>
        </div>
      )}

      {showStatus && (
        <div className="min-w-[150px]">
          <label className="label" htmlFor="filter-status">
            Status
          </label>
          <select
            id="filter-status"
            className="input"
            value={filters.status || ''}
            onChange={(e) => update('status', e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="assigned">Assigned</option>
            <option value="in_progress">In progress</option>
            <option value="evidence_submitted">Evidence submitted</option>
          </select>
        </div>
      )}

      <div className="min-w-[170px]">
        <label className="label" htmlFor="filter-priority">
          Priority
        </label>
        <select
          id="filter-priority"
          className="input"
          value={filters.priority || ''}
          onChange={(e) => update('priority', e.target.value)}
        >
          <option value="">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      <div className="min-w-[200px] flex-1">
        <label className="label" htmlFor="filter-q">
          Search title
        </label>
        <input
          id="filter-q"
          className="input"
          placeholder="Search by task title"
          value={filters.q || ''}
          onChange={(e) => update('q', e.target.value)}
        />
      </div>

      <button
        type="button"
        className="btn-secondary"
        onClick={() => setFilters((prev) => ({ ...prev, scheme: '', status: '', priority: '', q: '' }))}
      >
        Reset
      </button>
    </div>
  );
}
