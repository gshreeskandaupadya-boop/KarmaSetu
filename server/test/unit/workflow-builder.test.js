const { test } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../services/workflowBuilder');

const rules = { minPhotos: 2, requireLocation: true, requireRemark: false, maxSizeMb: 5, allowedFormats: ['jpg', 'png'] };
const complete = () => ({ name: 'Worksite verification', stages: b.defaultStages(), evidenceRules: { ...rules }, reviewChecklist: ['Photo is clear'] });

test('a complete builder configuration validates with a summary', () => {
  const result = b.validateBuilderConfig(complete());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.summary, { name: 'Worksite verification', stageCount: 7, minPhotos: 2, checklistItems: 1 });
});

test('publish requires every field, all seven stages and a checklist; errors carry field names', () => {
  const result = b.validateBuilderConfig({}, { mode: 'publish' });
  assert.equal(result.valid, false);
  assert.ok(result.fieldErrors.name);
  assert.ok(result.fieldErrors.stages);
  assert.ok(result.fieldErrors.evidenceRules);
  assert.ok(result.fieldErrors.reviewChecklist);
});

test('a missing stage, an unknown stage key and a duplicate are each reported', () => {
  const missing = complete();
  missing.stages = missing.stages.filter((stage) => stage.key !== 'review');
  assert.match(b.validateBuilderConfig(missing).fieldErrors.stages, /Missing: review/);

  const unknown = complete();
  unknown.stages[0] = { ...unknown.stages[0], key: 'approval' };
  assert.match(b.validateBuilderConfig(unknown).fieldErrors.stages, /unknown key/);

  const duplicate = complete();
  duplicate.stages.push({ ...duplicate.stages[0] });
  assert.match(b.validateBuilderConfig(duplicate).fieldErrors.stages, /more than once/);
});

test('an empty checklist is refused at publish but allowed while saving a draft', () => {
  const body = { ...complete(), reviewChecklist: [] };
  assert.equal(b.validateBuilderConfig(body).valid, false);
  assert.equal(b.validateBuilderConfig(body, { mode: 'draft' }).valid, true);
});

test('evidence rules reject out-of-range values and unknown formats', () => {
  const tooManyPhotos = { ...complete(), evidenceRules: { ...rules, minPhotos: 11 } };
  assert.match(b.validateBuilderConfig(tooManyPhotos).fieldErrors.evidenceRules, /0 to 10/);
  const bigPhotos = { ...complete(), evidenceRules: { ...rules, maxSizeMb: 9 } };
  assert.match(b.validateBuilderConfig(bigPhotos).fieldErrors.evidenceRules, /1 and 5 MB/);
  const gif = { ...complete(), evidenceRules: { ...rules, allowedFormats: ['gif'] } };
  assert.match(b.validateBuilderConfig(gif).fieldErrors.evidenceRules, /jpg, jpeg, png/);
});

test('draft mode accepts a partial body but still type-checks what it receives', () => {
  assert.equal(b.validateBuilderConfig({ name: '' }, { mode: 'draft' }).valid, true);
  assert.equal(b.validateBuilderConfig({ stages: 'nope' }, { mode: 'draft' }).valid, false);
  assert.equal(b.validateBuilderConfig({ stages: [{ key: 'review', label: 'Review', slaHours: -1 }] }, { mode: 'draft' }).valid, false);
});

test('normalisation puts stages in contract order, trims text and drops blank checklist rows', () => {
  const input = complete();
  input.stages = input.stages.slice().reverse();
  input.stages[0].label = '  Closed by officer  ';
  input.reviewChecklist = ['  Photo is clear  ', '   ', 'Geo-tag matches'];
  const normal = b.normalizeBuilderConfig(input);
  assert.deepEqual(normal.stages.map((stage) => stage.key), b.BUILDER_STAGE_KEYS);
  assert.equal(normal.stages[6].label, 'Closed by officer');
  assert.deepEqual(normal.reviewChecklist, ['Photo is clear', 'Geo-tag matches']);
});

test('evidence rules map onto the evidenceRequirements the evidence code reads', () => {
  const req = b.evidenceRequirementsFromRules(b.normalizeBuilderConfig(complete()).evidenceRules);
  assert.equal(req.photo, true);
  assert.equal(req.minPhotos, 2);
  assert.equal(req.geoTag, true);
  assert.equal(req.maxPhotoMb, 5);
  assert.deepEqual(req.allowedFormats, ['jpg', 'png']);
  assert.deepEqual(req.allowedMimeTypes, ['image/jpeg', 'image/png']);
  const none = b.evidenceRequirementsFromRules({ ...b.DEFAULT_EVIDENCE_RULES, minPhotos: 0 });
  assert.equal(none.photo, false);
});

test('a live version without a builder block reads its configuration from evidenceRequirements', () => {
  const config = b.builderFromVersion({
    name: 'Legacy', evidenceRequirements: { photo: true, geoTag: false, remarks: true, maxPhotoMb: 3 }, stages: [],
  });
  assert.equal(config.evidenceRules.minPhotos, 1);
  assert.equal(config.evidenceRules.requireLocation, false);
  assert.equal(config.evidenceRules.requireRemark, true);
  assert.equal(config.evidenceRules.maxSizeMb, 3);
  assert.equal(config.stages.length, 7);
  assert.deepEqual(config.reviewChecklist, []);
  assert.equal(b.builderFromVersion(null), null);
});

test('evidence checks count against minPhotos, not just a yes/no photo flag', () => {
  const { checkEvidenceRules } = require('../../controllers/evidence.controller');
  const rules = { photo: true, minPhotos: 2, geoTag: false, remarks: false };
  const short = checkEvidenceRules(rules, { photoCount: 1, remarks: '' });
  assert.equal(short.errors[0].field, 'photo');
  assert.match(short.errors[0].message, /At least 2 site photos/);
  assert.equal(checkEvidenceRules(rules, { photoCount: 2, remarks: '' }).errors.length, 0);
  // Versions published before the builder have no minPhotos: one photo is required when photo is on.
  assert.equal(checkEvidenceRules({ photo: true, geoTag: false }, { photoCount: 0, remarks: '' }).errors[0].message, 'A site photo is required for this scheme');
  assert.equal(checkEvidenceRules({ photo: false, geoTag: false }, { photoCount: 0, remarks: '' }).errors.length, 0);
});
