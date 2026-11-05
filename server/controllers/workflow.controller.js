const WorkflowDefinition = require('../models/WorkflowDefinition');
const Scheme = require('../models/Scheme');
const { ok, fail, asyncHandler } = require('../utils/response');
const { schemeIds, isAdmin } = require('../middleware/scope');

/**
 * GET /api/workflows
 * Every authenticated role may read the configuration; non-admins only see
 * workflows for the schemes they are assigned to.
 */
const listWorkflows = asyncHandler(async (req, res) => {
  // Workflow definitions belong to a scheme only, so scope by scheme — the
  // jurisdiction half of the scope filter does not apply to them.
  const filter = { isActive: true };
  if (!isAdmin(req.user)) {
    const ids = schemeIds(req.user);
    if (ids.length) filter.scheme = { $in: ids };
  }
  const workflows = await WorkflowDefinition.find(filter)
    .populate('scheme', 'code name description')
    .sort({ createdAt: 1 })
    .lean();

  return ok(res, workflows, 'Workflow definitions');
});

/**
 * GET /api/workflows/:scheme  — :scheme is a scheme code (VBGRAMG) or an id.
 */
const getWorkflowByScheme = asyncHandler(async (req, res) => {
  const { scheme } = req.params;
  const schemeDoc = await Scheme.findOne(
    /^[a-f\d]{24}$/i.test(scheme) ? { _id: scheme } : { code: String(scheme).toUpperCase() }
  ).lean();

  if (!schemeDoc) return fail(res, 404, 'Scheme not found');

  if (req.user.role !== 'Admin') {
    const ids = (req.user.schemes || []).map((s) => String(s._id || s));
    if (ids.length && !ids.includes(String(schemeDoc._id))) {
      return fail(res, 403, 'You are not assigned to this scheme');
    }
  }

  const workflow = await WorkflowDefinition.findOne({
    scheme: schemeDoc._id,
    isActive: true,
  })
    .populate('scheme', 'code name description')
    .sort({ version: -1 })
    .lean();

  if (!workflow) return fail(res, 404, 'No workflow configured for this scheme');

  return ok(res, workflow, 'Workflow definition');
});

module.exports = { listWorkflows, getWorkflowByScheme };
