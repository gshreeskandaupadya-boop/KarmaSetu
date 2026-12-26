/** Resolve a notification to a destination valid for the CURRENT user's role. */
export function notificationTargetPath(n, role) {
  if (!n) return '/';
  if (n.link && n.link.startsWith('/issues/')) return n.link;
  if (n.entityType === 'User') return role === 'Admin' ? '/admin/users' : roleHome(role);
  if (n.entityType === 'Workflow') return role === 'Admin' ? '/admin/workflows' : roleHome(role);

  const code = n.taskCode || '';
  const ref = n.issueReference || '';

  if (n.kind === 'correction_submitted' && role === 'Supervisor') {
    return `/supervisor/verify/${encodeURIComponent(ref || code)}`;
  }
  if (n.kind === 'correction_verified') {
    if (role === 'Officer' && code) return `/officer/tasks/${encodeURIComponent(code)}/close`;
    if (ref) return `/issues/${encodeURIComponent(ref)}`;
  }
  if (n.entityType === 'Issue' || ref) {
    if (ref) return `/issues/${encodeURIComponent(ref)}`;
    if (n.entityId) return `/issues/${encodeURIComponent(n.entityId)}`;
  }
  if (code) {
    if (role === 'Admin') return `/admin/tasks/${encodeURIComponent(code)}`;
    if (role === 'Officer') return `/officer/tasks/${encodeURIComponent(code)}`;
    if (role === 'Supervisor') return `/supervisor/tasks/${encodeURIComponent(code)}`;
    if (role === 'Worker') return `/worker/tasks/${encodeURIComponent(code)}`;
  }
  return roleHome(role);
}

function roleHome(role) {
  if (role === 'Admin') return '/admin/overview';
  if (role === 'Officer') return '/officer';
  if (role === 'Supervisor') return '/supervisor';
  return '/worker';
}
