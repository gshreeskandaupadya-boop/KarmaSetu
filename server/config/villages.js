'use strict';

/**
 * Allowed villages for task and user jurisdiction (API_CONTRACT.md §2,
 * GET /villages). Kept in configuration, not in controllers, so the list can
 * change without touching business logic.
 */
const ALLOWED_VILLAGES = Object.freeze(['Rampur', 'Sitapur', 'Devpur']);

module.exports = { ALLOWED_VILLAGES };
