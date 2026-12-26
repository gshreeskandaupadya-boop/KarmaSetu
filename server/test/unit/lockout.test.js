const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LOCKOUT, isLocked } = require('../../config/lockout');
const { accountShape } = require('../../utils/account');

test('lockout rule is 5 failed attempts and a 15 minute lock', () => {
  assert.equal(LOCKOUT.maxFailedLogins, 5);
  assert.equal(LOCKOUT.lockMinutes, 15);
  assert.equal(Object.isFrozen(LOCKOUT), true);
});

test('isLocked is true only while lockedUntil is in the future', () => {
  const now = new Date('2026-12-26T10:00:00Z');
  assert.equal(isLocked({ lockedUntil: new Date('2026-12-26T10:15:00Z') }, now), true);
  assert.equal(isLocked({ lockedUntil: new Date('2026-12-26T09:59:59Z') }, now), false);
  assert.equal(isLocked({ lockedUntil: null }, now), false);
  assert.equal(isLocked({}, now), false);
  assert.equal(isLocked(undefined, now), false);
});

test('account status reports locked while the lock is active and active after it expires', () => {
  const base = { _id: 'u1', name: 'Worker', role: 'Worker', email: 'w@example.test', isActive: true };
  const now = Date.now();
  const locked = accountShape({ ...base, lockedUntil: new Date(now + 60_000) });
  assert.equal(locked.status, 'locked');
  assert.equal(locked.statusLabel, 'Locked');
  assert.equal(locked.isActive, true);
  const expired = accountShape({ ...base, lockedUntil: new Date(now - 60_000) });
  assert.equal(expired.status, 'active');
});

test('deactivation takes precedence over an active lock in the status', () => {
  const shape = accountShape({ _id: 'u2', name: 'X', role: 'Worker', isActive: false, lockedUntil: new Date(Date.now() + 60_000) });
  assert.equal(shape.status, 'inactive');
});
