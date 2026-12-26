const ROLES = ['Admin', 'Officer', 'Supervisor', 'Worker'];
const ACTIONS = ['read', 'create', 'update', 'delete'];
const RESOURCES = [
  'admin', 'audit', 'auth', 'correctiveActions', 'dashboard', 'evidence',
  'issues', 'me', 'notifications', 'permissions', 'reports', 'schemes', 'tasks',
  'users', 'villages', 'workflows',
];

// These are broad resource/method defaults; route-specific role gates and
// record-level scope checks further narrow actual operations.
const DEFAULT_GRANTS = {
  Admin: Object.fromEntries(RESOURCES.map((resource) => [resource, ACTIONS])),
  Officer: {
    auth: ['read', 'create', 'update'], dashboard: ['read'], evidence: ['read'],
    issues: ['read', 'create'], me: ['read', 'update', 'create'], notifications: ['read', 'update'], reports: ['read'],
    schemes: ['read'], villages: ['read'], tasks: ['read', 'create', 'update'], users: ['read', 'update'], workflows: ['read'],
  },
  Supervisor: {
    auth: ['read', 'create', 'update'], dashboard: ['read'], evidence: ['read', 'create'],
    issues: ['read', 'create'], me: ['read', 'update', 'create'], notifications: ['read', 'update'], reports: ['read'],
    schemes: ['read'], villages: ['read'], tasks: ['read', 'create', 'update'], users: ['read', 'update'], workflows: ['read'],
  },
  Worker: {
    auth: ['read', 'create', 'update'], dashboard: ['read'], evidence: ['read', 'create'],
    issues: ['read', 'create'], me: ['read', 'update', 'create'], notifications: ['read', 'update'], reports: ['read'],
    schemes: ['read'], villages: ['read'], tasks: ['read', 'create', 'update'], users: ['read', 'update'], workflows: ['read']
  },
};

function defaultMatrix() {
  return Object.fromEntries(ROLES.map((role) => [
    role,
    Object.fromEntries(RESOURCES.map((resource) => [
      resource,
      Object.fromEntries(ACTIONS.map((action) => [
        action,
        (DEFAULT_GRANTS[role]?.[resource] || []).includes(action),
      ])),
    ])),
  ]));
}

function permissionTarget(pathname, method) {
  const segments = String(pathname || '').split('/').filter(Boolean);
  const resource = segments[0] === 'api' ? segments[1] : segments[0];
  const action = ({ GET: 'read', HEAD: 'read', OPTIONS: 'read', POST: 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' })[String(method || 'GET').toUpperCase()] || 'read';
  return { resource: RESOURCES.includes(resource) ? resource : 'admin', action };
}

function isPermissionAllowed(matrix, role, resource, action) {
  // A stored matrix saved before a resource existed has no entry for it;
  // fall back to the default grant instead of silently denying.
  const stored = matrix?.[role]?.[resource]?.[action];
  if (typeof stored === 'boolean') return stored;
  return defaultMatrix()[role]?.[resource]?.[action] === true;
}

function normalizeMatrix(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('permissions must be an object');
  const normalized = defaultMatrix();
  for (const role of Object.keys(input)) {
    if (!ROLES.includes(role)) throw new TypeError(`Unknown role: ${role}`);
    const resources = input[role];
    if (!resources || typeof resources !== 'object' || Array.isArray(resources)) throw new TypeError(`Permissions for ${role} must be an object`);
    for (const resource of Object.keys(resources)) {
      if (!RESOURCES.includes(resource)) throw new TypeError(`Unknown resource: ${resource}`);
      const actions = resources[resource];
      if (!actions || typeof actions !== 'object' || Array.isArray(actions)) throw new TypeError(`Permissions for ${role}.${resource} must be an object`);
      for (const action of Object.keys(actions)) {
        if (!ACTIONS.includes(action)) throw new TypeError(`Unknown action: ${action}`);
        if (typeof actions[action] !== 'boolean') throw new TypeError(`${role}.${resource}.${action} must be boolean`);
        normalized[role][resource][action] = actions[action];
      }
    }
  }
  // Admin must retain access to matrix controls or the system could be locked out.
  for (const action of ACTIONS) normalized.Admin.permissions[action] = true;
  return normalized;
}

module.exports = { ROLES, ACTIONS, RESOURCES, defaultMatrix, permissionTarget, isPermissionAllowed, normalizeMatrix };
