const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildTaskTextFilter } = require('../../controllers/task.controller');

test('empty or blank search adds no filter', () => {
  assert.equal(buildTaskTextFilter(undefined), null);
  assert.equal(buildTaskTextFilter(''), null);
  assert.equal(buildTaskTextFilter('   '), null);
});

test('title search stays a literal, case-insensitive contains match', () => {
  const filter = buildTaskTextFilter('Pond.Clean');
  const titleRule = filter.$or[0].title;
  assert.equal(titleRule.$options, 'i');
  const pattern = new RegExp(titleRule.$regex, titleRule.$options);
  assert.ok(pattern.test('Desilting the pond.clean drain'));
  // The dot is literal, not "any character".
  assert.equal(pattern.test('Desilting the pondXclean drain'), false);
});

test('external reference search matches the stored NMMS, e-Shram and MIS fields exactly', () => {
  const filter = buildTaskTextFilter(' NMMS-001 ');
  const nmms = filter.$or.find((rule) => 'externalRefs.nmmsRef' in rule)['externalRefs.nmmsRef'];
  assert.ok(nmms.test('nmms-001'), 'case-insensitive exact match');
  assert.equal(nmms.test('NMMS-0011'), false, 'no partial match');
  assert.equal(nmms.test('XNMMS-001'), false, 'no prefix match');
  const fields = filter.$or.map((rule) => Object.keys(rule)[0]);
  assert.deepEqual(fields, ['title', 'externalRefs.nmmsRef', 'externalRefs.eShramRef', 'externalRefs.misRef']);
});

test('search text is capped at 100 characters', () => {
  const filter = buildTaskTextFilter('a'.repeat(150));
  assert.equal(filter.$or[0].title.$regex.length, 100);
});
