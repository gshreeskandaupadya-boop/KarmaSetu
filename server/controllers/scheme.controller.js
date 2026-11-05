const Scheme = require('../models/Scheme');
const { ok, asyncHandler } = require('../utils/response');

/**
 * GET /api/schemes
 * Everyone can read the catalogue (forms need it). Non-admin users only get
 * the schemes assigned to them; Admins get all active schemes.
 */
const listSchemes = asyncHandler(async (req, res) => {
  const filter = { isActive: true };
  if (req.user.role !== 'Admin') {
    const ids = (req.user.schemes || []).map((s) => s._id || s);
    if (ids.length) filter._id = { $in: ids };
  }

  const schemes = await Scheme.find(filter)
    .select('code name description')
    .sort({ code: 1 })
    .lean();

  // Form dropdowns pair the id with the code; expose it directly so callers
  // never need a second lookup.
  return ok(res, schemes, 'Schemes');
});

module.exports = { listSchemes };
