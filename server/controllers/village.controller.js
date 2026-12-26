'use strict';

const { ok } = require('../utils/response');
const { ALLOWED_VILLAGES } = require('../config/villages');

/** GET /api/villages — the allowed village list (read-only reference data). */
function listVillages(req, res) {
  return ok(res, [...ALLOWED_VILLAGES], 'Villages');
}

module.exports = { listVillages };
