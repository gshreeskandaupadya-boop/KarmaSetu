const { fail } = require('../utils/response');

/** Route-level role gate: requireRole('Admin') or requireRole('Officer', 'Supervisor'). */
function requireRole(...roles) {
  const allowed = roles.flat();
  function roleGate(req, res, next) {
    if (!req.user) return fail(res, 401, 'Authentication required');
    if (!allowed.includes(req.user.role)) {
      return fail(res, 403, 'You do not have permission to perform this action');
    }
    return next();
  }
  // Exposed metadata lets the route-policy audit enumerate the real middleware
  // configuration rather than maintaining a disconnected hand-written table.
  roleGate.allowedRoles = [...allowed];
  return roleGate;
}

module.exports = { requireRole };
