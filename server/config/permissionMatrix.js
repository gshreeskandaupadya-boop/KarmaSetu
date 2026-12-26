const ROLES = ['Admin', 'Officer', 'Supervisor', 'Worker'];
const ACTIONS = ['read', 'create', 'update', 'delete'];
const RESOURCES = [
  'admin', 'audit', 'auth', 'correctiveActions', 'dashboard', 'evidence',
  'issues', 'me', 'notifications', 'permissions', 'reports', 'schemes', 'tasks',
  'users', 'workflows', 'demo',
];

// These are broad resource/method defaults; route-specific role gates and
// record-level scope checks further narrow actual operations.
const DEFAULT_GRANTS = {
  Admin: Object.fromEntries(RESOURCES.map((resource) => [resource, ACTIONS])),
  Officer: {
    auth: ['read', 'create', 'update'], dashboard: ['read'], evidence: ['read'],
    issues: ['read', 'create'], me: ['read', 'update', 'create'], notifications: ['read', 'update', 'create'], reports: ['read'],
    schemes: ['read'], tasks: ['read', 'create', 'update'], users: ['read', 'update'], workflows: ['read'], correctiveActions: ['read'], audit: ['read'],
  },
  Supervisor: {
    auth: ['read', 'create', 'update'], dashboard: ['read'], evidence: ['read', 'create'],
    issues: ['read', 'create'], me: ['read', 'update', 'create'], notifications: ['read', 'update', 'create'], reports: ['read'],
    schemes: ['read'], tasks: ['read', 'create', 'update'], users: ['read', 'update'], workflows: ['read'], correctiveActions: ['read'],
  },
  Worker: {
    auth: ['read', 'create', 'update'], dashboard: ['read'], evidence: ['read', 'create'],
    issues: ['read', 'create'], me: ['read', 'update', 'create'], notifications: ['read', 'update', 'create'], reports: ['read'],
    schemes: ['read'], tasks: ['read', 'create', 'update'], users: ['read', 'update'], workflows: ['read'], correctiveActions: ['read'],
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

// Reference data that is governed by an existing resource's grants.
// /villages is the allowed-village list used by task and user forms, so it
// follows the schemes grant (read for every role) and needs no new matrix entry.
// /photos serves evidence photos, so it follows the evidence grant (scope is checked per photo).
// /grievances are issues of type grievance, so they follow the issues grant.
// drafts are private to each user (same grant as the profile page); sync queue follows evidence submission.
const RESOURCE_ALIASES = { villages: 'schemes', photos: 'evidence', grievances: 'issues', escalations: 'issues', 'corrective-actions': 'correctiveActions', drafts: 'me', sync: 'evidence' };

function permissionTarget(pathname, method) {
  const segments = String(pathname || '').split('/').filter(Boolean);
  const rawResource = segments[0] === 'api' ? segments[1] : segments[0];
  const resource = RESOURCE_ALIASES[rawResource] || rawResource;
  const action = ({ GET: 'read', HEAD: 'read', OPTIONS: 'read', POST: 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' })[String(method || 'GET').toUpperCase()] || 'read';
  return { resource: RESOURCES.includes(resource) ? resource : 'admin', action };
}

/** Every role denied on every resource; used when stored permissions are not an object at all. */
function emptyMatrix() {
  return Object.fromEntries(ROLES.map((role) => [role, Object.fromEntries(RESOURCES.map((resource) => [resource, Object.fromEntries(ACTIONS.map((action) => [action, false]))]))]));
}

function isPermissionAllowed(matrix, role, resource, action) {
  const policy = matrix || defaultMatrix();
  return policy?.[role]?.[resource]?.[action] === true;
}

/**
 * The matrix the middleware enforces. A stored matrix saved before a resource existed has no entry
 * for it, so the documented default applies. Any stored value other than true or false (malformed)
 * fails closed.
 */
function effectiveMatrix(stored) {
  const base = defaultMatrix();
  if (stored === undefined || stored === null) return base;
  if (typeof stored !== 'object' || Array.isArray(stored)) return emptyMatrix();
  for (const role of ROLES) {
    for (const resource of RESOURCES) {
      for (const action of ACTIONS) {
        const value = stored?.[role]?.[resource]?.[action];
        if (value === undefined) continue;
        base[role][resource][action] = value === true;
      }
    }
  }
  return base;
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

module.exports = { ROLES, ACTIONS, RESOURCES, defaultMatrix, permissionTarget, isPermissionAllowed, effectiveMatrix, normalizeMatrix };
