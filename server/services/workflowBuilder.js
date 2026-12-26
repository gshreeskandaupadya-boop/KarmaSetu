/**
 * Workflow builder rules (contract §3). Pure functions only, so they are unit-tested without MongoDB.
 *
 * The builder edits seven review stages, evidence rules and a review checklist. It does not rewire the
 * task state machine: `stages` and `transitions` of a published version are inherited from the live
 * version, because task lifecycle code depends on the seeded stage keys.
 */

const BUILDER_STAGE_KEYS = ['assigned', 'in_progress', 'submitted', 'review', 'correction', 'verification', 'closed'];
const ALLOWED_FORMATS = ['jpg', 'jpeg', 'png'];
const MIME_BY_FORMAT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const DEFAULT_STAGE_LABELS = {
  assigned: { label: 'Assigned', slaHours: 24 },
  in_progress: { label: 'In progress', slaHours: 72 },
  submitted: { label: 'Submitted', slaHours: 24 },
  review: { label: 'Review', slaHours: 48 },
  correction: { label: 'Correction', slaHours: 72 },
  verification: { label: 'Verification', slaHours: 48 },
  closed: { label: 'Closed', slaHours: 24 },
};
const DEFAULT_EVIDENCE_RULES = { minPhotos: 1, requireLocation: true, requireRemark: false, maxSizeMb: 5, allowedFormats: ['jpg', 'jpeg', 'png'] };

const BUILDER_FIELDS = ['name', 'stages', 'evidenceRules', 'reviewChecklist'];

function pickBuilderInput(body) {
  return BUILDER_FIELDS.reduce((out, key) => {
    if (Object.prototype.hasOwnProperty.call(body || {}, key)) out[key] = body[key];
    return out;
  }, {});
}

function defaultStages() {
  return BUILDER_STAGE_KEYS.map((key) => ({ key, ...DEFAULT_STAGE_LABELS[key] }));
}

/**
 * Builds the editable configuration from a live version. Versions published before the builder
 * existed have no `builder` sub-document; their evidence rules are read from evidenceRequirements.
 */
function builderFromVersion(version) {
  if (!version) return null;
  const req = version.evidenceRequirements || {};
  const minPhotos = typeof req.minPhotos === 'number' ? req.minPhotos : (req.photo === false ? 0 : 1);
  const formats = (req.allowedFormats?.length ? req.allowedFormats : ALLOWED_FORMATS).map((f) => String(f).toLowerCase());
  const stored = version.builder || {};
  const stages = BUILDER_STAGE_KEYS.map((key) => {
    const found = (stored.stages || []).find((stage) => stage.key === key);
    return found ? { key, label: found.label, slaHours: found.slaHours } : { key, ...DEFAULT_STAGE_LABELS[key] };
  });
  return {
    name: version.name,
    stages,
    evidenceRules: {
      minPhotos,
      requireLocation: req.geoTag !== false,
      requireRemark: Boolean(req.remarks),
      maxSizeMb: Number(req.maxPhotoMb) || 5,
      allowedFormats: formats,
    },
    reviewChecklist: stored.reviewChecklist || [],
  };
}

/**
 * Maps builder evidence rules onto the evidenceRequirements the evidence and review code already reads.
 */
function evidenceRequirementsFromRules(rules) {
  const formats = rules.allowedFormats.map((f) => f.toLowerCase());
  const mimes = [...new Set(formats.map((f) => MIME_BY_FORMAT[f]))];
  return {
    photo: rules.minPhotos > 0,
    minPhotos: rules.minPhotos,
    geoTag: rules.requireLocation,
    timestamp: true,
    remarks: rules.requireRemark,
    maxPhotoMb: rules.maxSizeMb,
    allowedFormats: formats,
    allowedMimeTypes: mimes,
  };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validates builder input.
 *   mode 'draft'   : checks only the fields that are present (drafts may be incomplete).
 *   mode 'publish' : also requires every field, all seven stages, and a non-empty checklist.
 * Returns { valid, errors: [{ field, message }], fieldErrors, summary }.
 */
function validateBuilderConfig(input, { mode = 'publish' } = {}) {
  const errors = [];
  const complete = mode === 'publish';
  const add = (field, message) => errors.push({ field, message });
  const body = isPlainObject(input) ? input : {};

  if (body.name !== undefined || complete) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (complete && !name) add('name', 'A workflow name is required');
    else if (name.length > 120) add('name', 'Workflow name must be 120 characters or fewer');
  }

  if (body.stages !== undefined || complete) {
    if (!Array.isArray(body.stages)) add('stages', 'Stages must be a list');
    else {
      const seen = new Set();
      body.stages.forEach((stage, index) => {
        if (!isPlainObject(stage)) return add('stages', `Stage ${index + 1} is malformed`);
        if (!BUILDER_STAGE_KEYS.includes(stage.key)) return add('stages', `Stage ${index + 1} has an unknown key`);
        if (seen.has(stage.key)) add('stages', `Stage ${stage.key} appears more than once`);
        seen.add(stage.key);
        const label = typeof stage.label === 'string' ? stage.label.trim() : '';
        if (!label || label.length > 100) add('stages', `Stage ${stage.key} needs a label of 1 to 100 characters`);
        const sla = Number(stage.slaHours);
        if (stage.slaHours === '' || stage.slaHours === null || stage.slaHours === undefined || !Number.isFinite(sla) || sla < 0 || sla > 2000) {
          add('stages', `Stage ${stage.key} needs an SLA of 0 to 2000 hours`);
        }
      });
      if (complete) {
        const missing = BUILDER_STAGE_KEYS.filter((key) => !seen.has(key));
        if (missing.length) add('stages', `All seven stages are required. Missing: ${missing.join(', ')}`);
      }
    }
  }

  if (body.evidenceRules !== undefined || complete) {
    const rules = isPlainObject(body.evidenceRules) ? body.evidenceRules : null;
    if (!rules) add('evidenceRules', 'Evidence rules must be an object');
    else {
      if (rules.minPhotos !== undefined && !(Number.isInteger(rules.minPhotos) && rules.minPhotos >= 0 && rules.minPhotos <= 10)) {
        add('evidenceRules', 'Minimum photos must be a whole number from 0 to 10');
      }
      if (rules.maxSizeMb !== undefined && !(Number.isFinite(Number(rules.maxSizeMb)) && Number(rules.maxSizeMb) >= 1 && Number(rules.maxSizeMb) <= 5)) {
        add('evidenceRules', 'Maximum photo size must be between 1 and 5 MB');
      }
      for (const flag of ['requireLocation', 'requireRemark']) {
        if (rules[flag] !== undefined && typeof rules[flag] !== 'boolean') add('evidenceRules', `${flag} must be true or false`);
      }
      if (rules.allowedFormats !== undefined) {
        const formats = Array.isArray(rules.allowedFormats) ? rules.allowedFormats.map((f) => String(f).toLowerCase()) : null;
        if (!formats || !formats.length || formats.some((f) => !ALLOWED_FORMATS.includes(f))) {
          add('evidenceRules', 'Allowed formats must be one or more of jpg, jpeg, png');
        }
      } else if (complete) add('evidenceRules', 'Allowed formats must be one or more of jpg, jpeg, png');
    }
  }

  if (body.reviewChecklist !== undefined || complete) {
    if (!Array.isArray(body.reviewChecklist)) add('reviewChecklist', 'The review checklist must be a list');
    else {
      const items = body.reviewChecklist.map((item) => (typeof item === 'string' ? item.trim() : ''));
      if (items.some((item) => item.length > 200)) add('reviewChecklist', 'Each checklist item can have at most 200 characters');
      if (items.filter(Boolean).length > 20) add('reviewChecklist', 'The checklist can have at most 20 items');
      if (complete && items.some((item) => !item)) add('reviewChecklist', 'Checklist items cannot be blank');
      if (complete && !items.filter(Boolean).length) add('reviewChecklist', 'At least one review checklist item is required');
    }
  }

  const fieldErrors = {};
  for (const { field, message } of errors) if (!fieldErrors[field]) fieldErrors[field] = message;
  const rules = isPlainObject(body.evidenceRules) ? body.evidenceRules : {};
  return {
    valid: errors.length === 0,
    errors,
    fieldErrors,
    summary: {
      name: typeof body.name === 'string' ? body.name.trim() : '',
      stageCount: Array.isArray(body.stages) ? body.stages.length : 0,
      minPhotos: Number.isInteger(rules.minPhotos) ? rules.minPhotos : DEFAULT_EVIDENCE_RULES.minPhotos,
      checklistItems: Array.isArray(body.reviewChecklist) ? body.reviewChecklist.filter((item) => typeof item === 'string' && item.trim()).length : 0,
    },
  };
}

/** Canonical form of a validated builder config: stages in contract order, trimmed text, defaults applied. */
function normalizeBuilderConfig(input) {
  const body = isPlainObject(input) ? input : {};
  const byKey = new Map((Array.isArray(body.stages) ? body.stages : []).map((stage) => [stage.key, stage]));
  const rules = { ...DEFAULT_EVIDENCE_RULES, ...(isPlainObject(body.evidenceRules) ? body.evidenceRules : {}) };
  return {
    name: typeof body.name === 'string' ? body.name.trim() : '',
    stages: BUILDER_STAGE_KEYS.filter((key) => byKey.has(key)).map((key) => ({
      key,
      label: String(byKey.get(key).label || DEFAULT_STAGE_LABELS[key].label).trim(),
      slaHours: Number(byKey.get(key).slaHours),
    })),
    evidenceRules: {
      minPhotos: Number(rules.minPhotos),
      requireLocation: Boolean(rules.requireLocation),
      requireRemark: Boolean(rules.requireRemark),
      maxSizeMb: Number(rules.maxSizeMb),
      allowedFormats: rules.allowedFormats.map((f) => String(f).toLowerCase()),
    },
    reviewChecklist: (Array.isArray(body.reviewChecklist) ? body.reviewChecklist : []).map((item) => String(item).trim()).filter(Boolean),
  };
}

module.exports = {
  BUILDER_STAGE_KEYS,
  DEFAULT_EVIDENCE_RULES,
  pickBuilderInput,
  defaultStages,
  builderFromVersion,
  evidenceRequirementsFromRules,
  validateBuilderConfig,
  normalizeBuilderConfig,
};
