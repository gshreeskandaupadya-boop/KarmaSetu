const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { toCsv, pdfBuffer, columnsFor } = require('../../services/reportService');
const { hasValidImageSignature } = require('../../../../B/server/controllers/evidence.controller');

test('CSV export quotes fields and neutralizes spreadsheet formulas', () => {
  const csv = toCsv([{ value: '=1+1', quote: 'a,"b"' }], [
    { label: 'Value', value: (row) => row.value }, { label: 'Quote', value: (row) => row.quote },
  ]);
  assert.match(csv, /"'=1\+1"/);
  assert.match(csv, /"a,""b"""/);
});

test('PDF output starts with a valid PDF header and includes report content', () => {
  const pdf = pdfBuffer('KarmaSetu task report', ['Title: Example task']);
  assert.equal(pdf.subarray(0, 8).toString(), '%PDF-1.4');
  assert.ok(pdf.includes(Buffer.from('%%EOF')));
  assert.ok(pdf.includes(Buffer.from('KarmaSetu task report')));
});

test('report columns are defined for tasks, issues, SLA, escalations, and audit', () => {
  for (const type of ['tasks', 'issues', 'sla', 'escalations', 'audit']) assert.ok(columnsFor(type).length >= 6);
  assert.ok(columnsFor('sla').some((column) => column.label === 'SLA due'));
  assert.ok(columnsFor('escalations').some((column) => column.label === 'Escalated at'));
});

test('server file signature validation distinguishes genuine JPEG/PNG headers', async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'karmasetu-upload-test-'));
  const jpgPath = path.join(dir, 'image.jpg');
  const pngPath = path.join(dir, 'image.png');
  const fakePath = path.join(dir, 'fake.jpg');
  try {
    await fs.promises.writeFile(jpgPath, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]));
    await fs.promises.writeFile(pngPath, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    await fs.promises.writeFile(fakePath, Buffer.from('not an image'));
    assert.equal(await hasValidImageSignature({ path: jpgPath, mimetype: 'image/jpeg' }), true);
    assert.equal(await hasValidImageSignature({ path: pngPath, mimetype: 'image/png' }), true);
    assert.equal(await hasValidImageSignature({ path: fakePath, mimetype: 'image/jpeg' }), false);
  } finally { await fs.promises.rm(dir, { recursive: true, force: true }); }
});
