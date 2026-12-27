/**
 * Node unit tests for the self-service account rules shared by the mock and
 * HTTP adapters (src/services/shared/accountRules.js).
 * Run: node --test scripts/account-rules.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  validateAccountPatch,
  validatePasswordChange,
  hasValidProfilePhotoDataUrl,
} from '../src/services/shared/accountRules.js';

test('normalizePhone canonicalises Indian mobiles', () => {
  assert.equal(normalizePhone('98765 43210'), '+919876543210');
  assert.equal(normalizePhone('+91 98765 43210'), '+919876543210');
  assert.equal(normalizePhone('919876543210'), '+919876543210');
  assert.equal(normalizePhone('09876543210'), '+919876543210');
  assert.equal(normalizePhone('(987) 654-3210'), '+919876543210');
});

test('normalizePhone rejects invalid numbers and clears blanks', () => {
  assert.equal(normalizePhone(''), '');
  assert.equal(normalizePhone(null), '');
  assert.equal(normalizePhone('1234567890'), null); // must start 6-9
  assert.equal(normalizePhone('987654321'), null); // too short
  assert.equal(normalizePhone('98765432109'), null); // too long
  assert.equal(normalizePhone('not a number'), null);
});

test('validateAccountPatch accepts self-service fields (name, email, phone, photo, language)', () => {
  assert.deepEqual(validateAccountPatch({ name: 'Meena Devi', email: 'meena@example.com', phone: '9876543210', language: 'hi', photo: 'data:image/jpeg;base64,/9j/4A==' }), {
    clean: {
      name: 'Meena Devi',
      email: 'meena@example.com',
      phone: '+919876543210',
      language: 'hi',
      photo: 'data:image/jpeg;base64,/9j/4A==',
      avatarUrl: 'data:image/jpeg;base64,/9j/4A==',
    },
    fieldErrors: {},
    privileged: [],
  });
  assert.match(validateAccountPatch({}).fieldErrors.form, /Nothing to update/);
  assert.equal(validateAccountPatch({ language: 'fr' }).fieldErrors.language, 'Language must be en, kn or hi');
  assert.ok(validateAccountPatch({ phone: '123' }).fieldErrors.phone);
  assert.ok(validateAccountPatch({ name: 'a' }).fieldErrors.name);
  assert.ok(validateAccountPatch({ email: 'bad-email' }).fieldErrors.email);
  assert.ok(validateAccountPatch({ nickname: 'x' }).fieldErrors.nickname);
});

test('profile photo data URLs must contain the declared image signature', () => {
  const jpeg = 'data:image/jpeg;base64,/9j/4A==';
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(hasValidProfilePhotoDataUrl(jpeg), true);
  assert.equal(hasValidProfilePhotoDataUrl(png), true);
  assert.equal(hasValidProfilePhotoDataUrl('data:image/jpeg;base64,123'), false);
  assert.equal(hasValidProfilePhotoDataUrl('data:image/png;base64,/9j/4A=='), false);
  assert.equal(validateAccountPatch({ photo: 'data:image/jpeg;base64,123' }).fieldErrors.photo, 'Profile photo content does not match a supported JPG or PNG image.');
});

test('validateAccountPatch flags role/scope/identity/status/hierarchy attempts as privileged (403)', () => {
  for (const patch of [
    { role: 'Admin' },
    { villages: ['Devpur'] },
    { scope: 'Devpur' },
    { scopeLabel: 'Devpur' },
    { username: 'other' },
    { employeeId: 'other' },
    { isActive: false },
    { status: 'inactive' },
    { reportsTo: 'admin-1' },
    { reportsToName: 'Admin One' },
  ]) {
    const res = validateAccountPatch(patch);
    assert.equal(res.privileged.length, 1, JSON.stringify(patch));
    assert.deepEqual(res.clean, {}, JSON.stringify(patch));
  }
  // Privileged detection wins even when a valid field rides along.
  assert.deepEqual(validateAccountPatch({ phone: '9876543210', role: 'Worker' }).privileged, ['role']);
});

test('validatePasswordChange enforces the app-wide password rules', () => {
  assert.deepEqual(validatePasswordChange({ currentPassword: 'Demo@12345', newPassword: 'College#2026New', confirmPassword: 'College#2026New' }).fieldErrors, {});
  assert.ok(validatePasswordChange({ currentPassword: 'Demo@12345', newPassword: 'short' }).fieldErrors.newPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'Demo@12345', newPassword: 'NoDigits!' }).fieldErrors.newPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'Demo@12345', newPassword: 'NoSymbol123' }).fieldErrors.newPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'Demo@12345', newPassword: 'Demo@12345' }).fieldErrors.newPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'Demo@12345', newPassword: 'College#2026New', confirmPassword: 'Different#1' }).fieldErrors.confirmPassword);
  assert.ok(validatePasswordChange({ newPassword: 'College#2026New' }).fieldErrors.currentPassword);
});
