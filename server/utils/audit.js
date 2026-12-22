const { appendAudit } = require('../services/auditChain');

/**
 * Compatibility contract for existing feature modules. New and existing
 * critical operations await this writer; errors propagate so a state change
 * cannot be reported as successful if its audit append failed.
 */
async function logAudit(action, entityType, entityId, payload = {}, actor = null) {
  return appendAudit({ action, entityType, entityId, payload, actor: actor?._id || actor || undefined, actorName: actor?.name || '' });
}

module.exports = { logAudit };
