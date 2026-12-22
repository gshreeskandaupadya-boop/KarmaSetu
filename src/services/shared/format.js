const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function asDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function two(n) {
  return String(n).padStart(2, '0');
}

/** 28 Dec 2026 */
export function formatDateShort(value) {
  const d = asDate(value);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/** 5 Jan */
export function formatDateNoYear(value) {
  const d = asDate(value);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

/** 23 Dec, 12:45 */
export function formatDateTime(value) {
  const d = asDate(value);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** 28 Dec 2026, 11:05 */
export function formatFullDateTime(value) {
  const d = asDate(value);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** 28 Dec */
export function formatDayMonth(value) {
  const d = asDate(value);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

/** 12:31 */
export function formatTime(value) {
  const d = asDate(value);
  if (!d) return '—';
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** "10:12" for today, "Yesterday" for previous day, otherwise "23 Dec". */
export function formatRecentTime(value, nowValue) {
  const d = asDate(value);
  if (!d) return '';
  const now = asDate(nowValue) || new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startDay) / 86400000);
  if (diffDays === 0) return formatTime(d);
  if (diffDays === 1) return 'Yesterday';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

/** "Just now", "Yesterday", "2 days ago" (notification dropdown style). */
export function relativeTime(value, nowValue) {
  const d = asDate(value);
  if (!d) return '';
  const nowMs = nowValue ? new Date(nowValue).getTime() : Date.now();
  const diffMs = Math.max(0, nowMs - d.getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    const startNow = new Date(nowMs);
    const startD = new Date(d.getTime());
    const sameDay =
      startNow.getDate() === startD.getDate() && startNow.getMonth() === startD.getMonth();
    if (!sameDay && hours < 26) return 'Yesterday';
    return `${hours} h ago`;
  }
  const days = Math.floor(diffMs / 86400000);
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

export function sameDay(a, b) {
  const da = asDate(a);
  const db = asDate(b);
  if (!da || !db) return false;
  return (
    da.getDate() === db.getDate() &&
    da.getMonth() === db.getMonth() &&
    da.getFullYear() === db.getFullYear()
  );
}

export function formatSla(remainingMsOrDeadline, nowMs, isClosed = false) {
  if (isClosed) return { text: 'Met', tone: 'muted', overdue: false };
  if (remainingMsOrDeadline === null || remainingMsOrDeadline === undefined || remainingMsOrDeadline === '') {
    return { text: 'No SLA running', tone: 'muted', overdue: false };
  }
  const deadlineMs =
    typeof remainingMsOrDeadline === 'number' && remainingMsOrDeadline < 1e10
      ? nowMs + remainingMsOrDeadline
      : new Date(remainingMsOrDeadline).getTime();
  const diffMs = deadlineMs - nowMs;
  const hours = Math.abs(diffMs) / 3600000;

  if (diffMs < 0) {
    let text;
    if (hours >= 24) text = `Overdue ${Math.max(1, Math.floor(hours / 24))} d`;
    else text = `Overdue ${Math.max(1, Math.ceil(hours))} h`;
    return { text, overdueHours: Math.ceil(hours), tone: 'danger', overdue: true };
  }
  if (hours >= 72) {
    return { text: `${Math.round(hours / 24)} d left`, tone: 'muted', overdue: false };
  }
  const h = Math.max(1, Math.ceil(hours));
  return { text: `${h} h left`, hoursLeft: h, tone: h <= 24 ? 'warning' : 'warning', overdue: false };
}

export function formatDurationDays(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0 days';
  const days = Math.floor(ms / 86400000);
  const remHours = Math.floor((ms % 86400000) / 3600000);
  if (days === 0) {
    const hrs = Math.max(1, Math.round(ms / 3600000));
    return `${hrs} h`;
  }
  if (remHours === 0 && days === 1) return '1 day';
  return `${days} days`;
}

export function toDatetimeLocal(value) {
  const d = asDate(value) || new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function normalizeStageKey(input) {
  if (!input) return '';
  const s = String(input).trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  const map = {
    draft: 'draft',
    assigned: 'assigned',
    'in progress': 'in_progress',
    inprogress: 'in_progress',
    submitted: 'submitted',
    'evidence submitted': 'submitted',
    review: 'review',
    correction: 'correction',
    'correction (if rejected)': 'correction',
    verification: 'verification',
    verified: 'verification',
    closed: 'closed',
    close: 'closed',
  };
  return map[s] || String(input).trim().toLowerCase();
}

export function initials(name = '', role = '') {
  const clean = String(name).trim();
  if (clean) {
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }
  return String(role || 'U').slice(0, 2).toUpperCase();
}
