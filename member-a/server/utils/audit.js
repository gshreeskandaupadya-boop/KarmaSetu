/**
 * Audit hook — STUB for Phase I.
 *
 * Contract (must never change): logAudit(action, entityType, entityId, payload)
 * Members B and C call this on key events. In Phase II Member D replaces ONLY
 * the internals with the append-only SHA256 hash chain writer.
 *
 * The stub never throws: auditing must not be able to break a user action.
 */
// eslint-disable-next-line no-unused-vars
function logAudit(action, entityType, entityId, payload) {
  try {
    // eslint-disable-next-line no-console
    console.log(
      `[audit:stub] ${new Date().toISOString()} action=${action} entity=${entityType}#${entityId}`,
      payload || {}
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[audit:stub] failed to log', err.message);
  }
}

module.exports = { logAudit };
