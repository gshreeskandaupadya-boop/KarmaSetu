const PermissionMatrix = require('../models/PermissionMatrix');
const { permissionTarget, isPermissionAllowed, effectiveMatrix } = require('../config/permissionMatrix');
const { authenticate } = require('./auth');
const { fail } = require('../utils/response');

function enforcePermissionMatrix(req, res, next) {
  // The application-level gate authenticates before consulting the matrix.
  // Login is the only public router endpoint and must remain unauthenticated.
  if (req.method === 'POST' && String(req.originalUrl || '').split('?')[0] === '/api/auth/login') return next();
  return authenticate(req, res, (authError) => {
    if (authError) return next(authError);
    if (res.headersSent || !req.user) return undefined;
    const target = permissionTarget(req.baseUrl || req.originalUrl, req.method);
    PermissionMatrix.findById(PermissionMatrix.GLOBAL_ID).select('permissions').lean()
      .then((record) => {
        if (!isPermissionAllowed(effectiveMatrix(record?.permissions), req.user.role, target.resource, target.action)) {
          return fail(res, 403, `The ${target.action} permission for ${target.resource} is disabled for your role`);
        }
        return next();
      })
      .catch(next);
    return undefined;
  });
}

module.exports = { enforcePermissionMatrix };
