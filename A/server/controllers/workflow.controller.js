const WorkflowDefinition = require('../models/WorkflowDefinition');
const Scheme = require('../models/Scheme');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { schemeIds, isAdmin } = require('../middleware/scope');
const { validateWorkflow } = require('../services/workflowEngine');
const { logAudit } = require('../../../D/server/utils/audit');

const WORKFLOW_FIELDS = ['name', 'description', 'stages', 'transitions', 'issueTransitions', 'evidenceRequirements', 'escalationRules'];
function pickDefinition(input) {
  return WORKFLOW_FIELDS.reduce((out, key) => {
    if (Object.prototype.hasOwnProperty.call(input || {}, key)) out[key] = input[key];
    return out;
  }, {});
}

const listWorkflows = asyncHandler(async (req, res) => {
  const filter = {};
  if (!isAdmin(req.user)) {
    const ids = schemeIds(req.user);
    filter.scheme = { $in: ids };
  }
  if (req.query.history !== 'true') filter.isActive = true;
  const workflows = await WorkflowDefinition.find(filter)
    .populate('scheme', 'code name description')
    .populate('createdBy', 'name role')
    .sort({ scheme: 1, version: -1 })
    .lean();
  return ok(res, workflows, 'Workflow definitions');
});

const getWorkflowByScheme = asyncHandler(async (req, res) => {
  const value = req.params.scheme;
  const schemeDoc = await Scheme.findOne(/^[a-f\d]{24}$/i.test(value)
    ? { _id: value }
    : { code: String(value).toUpperCase() }).lean();
  if (!schemeDoc) return fail(res, 404, 'Scheme not found');
  if (req.user.role !== 'Admin') {
    const ids = (req.user.schemes || []).map((item) => String(item._id || item));
    if (!ids.includes(String(schemeDoc._id))) return fail(res, 403, 'You are not assigned to this scheme');
  }
  const filter = { scheme: schemeDoc._id };
  if (req.query.history !== 'true') filter.isActive = true;
  const workflows = await WorkflowDefinition.find(filter).sort({ version: -1 }).lean();
  if (!workflows.length) return fail(res, 404, 'No workflow configured for this scheme');
  return ok(res, req.query.history === 'true' ? workflows : workflows[0], 'Workflow definition');
});

const createWorkflow = asyncHandler(async (req, res) => {
  const { scheme: schemeValue, activate = true, changeSummary = '' } = req.body || {};
  if (!schemeValue) return fail(res, 422, 'Scheme is required');
  const scheme = await Scheme.findOne(/^[a-f\d]{24}$/i.test(String(schemeValue))
    ? { _id: schemeValue }
    : { code: String(schemeValue).toUpperCase() });
  if (!scheme) return fail(res, 404, 'Scheme not found');
  const definition = { ...pickDefinition(req.body), scheme: scheme._id };
  const errors = validateWorkflow(definition);
  if (errors.length) return fail(res, 422, 'Workflow definition is invalid', errors.map((message) => ({ message })));
  const latest = await WorkflowDefinition.findOne({ scheme: scheme._id }).sort({ version: -1 }).select('version').lean();
  const version = (latest?.version || 0) + 1;
  const doc = await WorkflowDefinition.create({
    ...definition,
    version,
    isActive: false,
    createdBy: req.user._id,
    changeSummary: String(changeSummary).slice(0, 500),
  });
  if (activate) await activateWorkflow(doc, req.user);
  await logAudit('workflow.create', 'WorkflowDefinition', doc._id, { scheme: scheme.code, version, activated: Boolean(activate) }, req.user);
  return created(res, doc.toObject(), 'Workflow version created');
});

const createWorkflowVersion = asyncHandler(async (req, res) => {
  const source = await WorkflowDefinition.findById(req.params.id);
  if (!source) return fail(res, 404, 'Workflow version not found');
  const nextDefinition = {
    scheme: source.scheme,
    ...source.toObject(),
    ...pickDefinition(req.body),
  };
  const errors = validateWorkflow(nextDefinition);
  if (errors.length) return fail(res, 422, 'Workflow definition is invalid', errors.map((message) => ({ message })));
  const latest = await WorkflowDefinition.findOne({ scheme: source.scheme }).sort({ version: -1 }).select('version').lean();
  const doc = await WorkflowDefinition.create({
    ...nextDefinition,
    _id: undefined,
    version: (latest?.version || 0) + 1,
    isActive: false,
    activatedAt: null,
    deactivatedAt: null,
    createdBy: req.user._id,
    changeSummary: String(req.body?.changeSummary || '').slice(0, 500),
  });
  const activate = req.body?.activate !== false;
  if (activate) await activateWorkflow(doc, req.user);
  await logAudit('workflow.version.create', 'WorkflowDefinition', doc._id, { previousVersion: source.version, version: doc.version, activated: activate }, req.user);
  return created(res, doc.toObject(), 'Workflow version created');
});

async function activateWorkflow(doc, actor) {
  // Version documents are immutable after creation, except their active flag.
  // Existing tasks retain their workflow ObjectId + version pin.
  await WorkflowDefinition.updateMany({ scheme: doc.scheme, isActive: true, _id: { $ne: doc._id } }, {
    $set: { isActive: false, deactivatedAt: new Date() },
  });
  doc.isActive = true;
  doc.activatedAt = new Date();
  await doc.save();
  await logAudit('workflow.activate', 'WorkflowDefinition', doc._id, { version: doc.version, actor: String(actor._id) }, actor);
}

const activateWorkflowEndpoint = asyncHandler(async (req, res) => {
  const doc = await WorkflowDefinition.findById(req.params.id);
  if (!doc) return fail(res, 404, 'Workflow version not found');
  if (doc.isActive) return ok(res, doc, 'Workflow version is already active');
  await activateWorkflow(doc, req.user);
  return ok(res, doc, 'Workflow version activated');
});

const deactivateWorkflow = asyncHandler(async (req, res) => {
  const doc = await WorkflowDefinition.findById(req.params.id);
  if (!doc) return fail(res, 404, 'Workflow version not found');
  if (!doc.isActive) return ok(res, doc, 'Workflow version is already inactive');
  doc.isActive = false;
  doc.deactivatedAt = new Date();
  await doc.save();
  await logAudit('workflow.deactivate', 'WorkflowDefinition', doc._id, { version: doc.version }, req.user);
  return ok(res, doc, 'Workflow deactivated');
});

module.exports = { listWorkflows, getWorkflowByScheme, createWorkflow, createWorkflowVersion, activateWorkflowEndpoint, deactivateWorkflow };
