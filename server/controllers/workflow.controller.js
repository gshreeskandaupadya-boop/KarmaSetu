const WorkflowDefinition = require('../models/WorkflowDefinition');
const Scheme = require('../models/Scheme');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { schemeIds, isAdmin } = require('../middleware/scope');
const { validateWorkflow } = require('../services/workflowEngine');
const { logAudit } = require('../utils/audit');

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

// ---- Workflow builder (contract §3): GET /builder, POST /drafts, PUT /draft, POST /validate, POST /publish ----
const WorkflowDraft = require('../models/WorkflowDraft');
const builder = require('../services/workflowBuilder');

async function findSchemeByValue(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  return Scheme.findOne(/^[a-f\d]{24}$/i.test(text) ? { _id: text } : { code: text.toUpperCase() }).lean();
}

/** The configuration the builder edits: the draft if one exists, else the live version, else the defaults. */
async function editableFor(scheme) {
  const [draft, live] = await Promise.all([
    WorkflowDraft.findOne({ scheme: scheme._id }).lean(),
    WorkflowDefinition.findOne({ scheme: scheme._id, isActive: true }).sort({ version: -1 }).lean(),
  ]);
  if (draft) {
    return {
      source: 'draft',
      draft,
      live,
      config: {
        name: draft.name || '',
        stages: (draft.stages || []).map((stage) => ({ key: stage.key, label: stage.label, slaHours: stage.slaHours })),
        evidenceRules: { ...builder.DEFAULT_EVIDENCE_RULES, ...(draft.evidenceRules || {}) },
        reviewChecklist: draft.reviewChecklist || [],
      },
    };
  }
  if (live) return { source: 'live', draft: null, live, config: builder.builderFromVersion(live) };
  return {
    source: 'default',
    draft: null,
    live: null,
    config: { name: '', stages: builder.defaultStages(), evidenceRules: { ...builder.DEFAULT_EVIDENCE_RULES }, reviewChecklist: [] },
  };
}

function draftPayload(draft) {
  return draft ? { id: String(draft._id), updatedAt: draft.updatedAt } : null;
}

async function nextVersionNumber(schemeId) {
  const latest = await WorkflowDefinition.findOne({ scheme: schemeId }).sort({ version: -1 }).select('version').lean();
  return (latest?.version || 0) + 1;
}

const getBuilder = asyncHandler(async (req, res) => {
  const value = req.query.schemeId || req.query.scheme;
  if (!value) return fail(res, 422, 'schemeId is required');
  const scheme = await findSchemeByValue(value);
  if (!scheme) return fail(res, 404, 'Scheme not found');
  const editable = await editableFor(scheme);
  return ok(res, {
    scheme: { _id: scheme._id, code: scheme.code, name: scheme.name },
    schemeId: String(scheme._id),
    schemeName: scheme.name,
    workflow: { source: editable.source, ...editable.config },
    stages: editable.config.stages,
    evidenceRules: editable.config.evidenceRules,
    reviewChecklist: editable.config.reviewChecklist,
    draft: draftPayload(editable.draft),
    liveWorkflow: editable.live || null,
    liveVersion: editable.live?.version ?? null,
    nextVersion: await nextVersionNumber(scheme._id),
  }, 'Workflow builder');
});

function builderFailure(res, errors, fieldErrors) {
  return res.status(422).json({
    success: false,
    message: 'Workflow definition is invalid',
    fieldErrors,
    details: { errors, fieldErrors },
  });
}

const createDraft = asyncHandler(async (req, res) => {
  const scheme = await findSchemeByValue(req.body?.schemeId || req.body?.scheme);
  if (!scheme) return fail(res, 404, 'Scheme not found');
  if (await WorkflowDraft.exists({ scheme: scheme._id })) {
    return fail(res, 409, 'A draft already exists for this scheme. Save changes with PUT /api/workflows/draft.');
  }
  const provided = builder.pickBuilderInput(req.body);
  const check = builder.validateBuilderConfig(provided, { mode: 'draft' });
  if (!check.valid) return builderFailure(res, check.errors, check.fieldErrors);
  const { config } = await editableFor(scheme);
  const next = builder.normalizeBuilderConfig({ ...config, ...provided });
  const draft = await WorkflowDraft.create({ scheme: scheme._id, ...next, updatedBy: req.user._id });
  await logAudit('workflow.draft.create', 'WorkflowDraft', draft._id, { scheme: scheme.code }, req.user);
  return created(res, { id: String(draft._id), scheme: String(scheme._id), ...next, updatedAt: draft.updatedAt }, 'Workflow draft created');
});

const saveDraft = asyncHandler(async (req, res) => {
  const scheme = await findSchemeByValue(req.body?.schemeId || req.body?.scheme);
  if (!scheme) return fail(res, 404, 'Scheme not found');
  const provided = builder.pickBuilderInput(req.body);
  const check = builder.validateBuilderConfig(provided, { mode: 'draft' });
  if (!check.valid) return builderFailure(res, check.errors, check.fieldErrors);
  const { config } = await editableFor(scheme);
  const next = builder.normalizeBuilderConfig({ ...config, ...provided });
  // Saving a draft never touches the live version: only WorkflowDraft is written.
  const draft = await WorkflowDraft.findOneAndUpdate(
    { scheme: scheme._id },
    { $set: { ...next, updatedBy: req.user._id } },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
  ).lean();
  await logAudit('workflow.draft.save', 'WorkflowDraft', draft._id, { scheme: scheme.code }, req.user);
  return ok(res, { id: String(draft._id), scheme: String(scheme._id), ...next, updatedAt: draft.updatedAt }, 'Workflow draft saved');
});

const validateBuilder = asyncHandler(async (req, res) => {
  const scheme = await findSchemeByValue(req.body?.schemeId || req.body?.scheme);
  if (!scheme) return fail(res, 404, 'Scheme not found');
  const result = builder.validateBuilderConfig(builder.pickBuilderInput(req.body), { mode: 'publish' });
  return ok(res, result, result.valid ? 'Workflow is valid' : 'Workflow has validation errors');
});

const publishWorkflow = asyncHandler(async (req, res) => {
  let draft = null;
  let scheme;
  if (req.body?.id) {
    if (!/^[a-f\d]{24}$/i.test(String(req.body.id))) return fail(res, 422, 'Draft id is not valid');
    draft = await WorkflowDraft.findById(req.body.id).lean();
    if (!draft) return fail(res, 404, 'Workflow draft not found');
    scheme = await Scheme.findById(draft.scheme).lean();
  } else {
    scheme = await findSchemeByValue(req.body?.schemeId || req.body?.scheme);
  }
  if (!scheme) return fail(res, 404, 'Scheme not found');

  const editable = await editableFor(scheme);
  const merged = { ...editable.config, ...builder.pickBuilderInput(req.body) };
  const check = builder.validateBuilderConfig(merged, { mode: 'publish' });
  if (!check.valid) return builderFailure(res, check.errors, check.fieldErrors);
  const next = builder.normalizeBuilderConfig(merged);

  const live = editable.live || (await WorkflowDefinition.findOne({ scheme: scheme._id }).sort({ version: -1 }).lean());
  if (!live) return fail(res, 409, 'This scheme has no workflow version to publish from. Create one first.');
  // Stages, transitions and escalation rules come from the live version; the builder changes labels, SLAs and evidence rules.
  const definition = {
    scheme: scheme._id,
    name: next.name,
    description: live.description || '',
    stages: live.stages,
    transitions: live.transitions,
    issueTransitions: live.issueTransitions,
    escalationRules: live.escalationRules,
    evidenceRequirements: builder.evidenceRequirementsFromRules(next.evidenceRules),
  };
  const engineErrors = validateWorkflow(definition);
  if (engineErrors.length) return fail(res, 422, 'Workflow definition is invalid', engineErrors);

  let doc;
  try {
    doc = await WorkflowDefinition.create({
      ...definition,
      builder: { stages: next.stages, reviewChecklist: next.reviewChecklist },
      version: await nextVersionNumber(scheme._id),
      isActive: false,
      createdBy: req.user._id,
      changeSummary: String(req.body?.changeSummary || 'Published from workflow builder').slice(0, 500),
    });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, 'Another publish just created this version. Reload the builder and try again.');
    throw error;
  }
  await activateWorkflow(doc, req.user);
  if (draft) await WorkflowDraft.deleteOne({ _id: draft._id });
  await logAudit('workflow.publish', 'WorkflowDefinition', doc._id, { scheme: scheme.code, version: doc.version, previousVersion: live.version, fromDraft: Boolean(draft) }, req.user);
  return created(res, doc.toObject(), 'Workflow published');
});

module.exports.getBuilder = getBuilder;
module.exports.createDraft = createDraft;
module.exports.saveDraft = saveDraft;
module.exports.validateBuilder = validateBuilder;
module.exports.publishWorkflow = publishWorkflow;
