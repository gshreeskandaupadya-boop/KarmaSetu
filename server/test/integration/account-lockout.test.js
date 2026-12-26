const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const mongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(mongoUri);
process.env.JWT_SECRET ||= 'integration-test-secret-with-more-than-thirty-two-characters';
process.env.JWT_EXPIRES_IN ||= '1h';

const PASSWORD = 'Lockout-Test-Password-1!';
const EMAILS = ['lockout.worker@example.test', 'lockout.admin@example.test', 'lockout.officer@example.test'];
let mongoose;
let request;
let app;
let User;
let AuditLog;
let LoginAttemptBucket;
let worker;
let admin;
let officer;

function sessionToken(response) {
  const cookie = (response.headers['set-cookie'] || []).find((value) => value.startsWith('karmasetu_session='));
  assert.ok(cookie, 'successful login sets the session cookie');
  return decodeURIComponent(cookie.match(/^karmasetu_session=([^;]+)/)[1]);
}

function login(email, password) {
  return request(app).post('/api/auth/login').send({ email, password });
}

before(async (context) => {
  if (!canRun) {
    context.skip('Set KARMASETU_TEST_MONGO_URI to a disposable database ending in _test to run lockout integration tests');
    return;
  }
  const databaseName = new URL(mongoUri).pathname.replace(/^\//, '');
  if (!/_test$/i.test(databaseName)) throw new Error('Refusing to run: test database name must end in _test');
  mongoose = require('mongoose');
  request = require('supertest');
  app = require('../../app');
  User = require('../../models/User');
  AuditLog = require('../../models/AuditLog');
  LoginAttemptBucket = require('../../models/LoginAttemptBucket');
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  await User.init();
  // Only this file's fixtures are touched; other integration files share the database.
  await User.deleteMany({ email: { $in: EMAILS } });
  await LoginAttemptBucket.deleteMany({});
  const bcrypt = require('bcrypt');
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  [worker, admin, officer] = await User.create([
    { name: 'Lockout Worker', email: EMAILS[0], passwordHash, role: 'Worker', jurisdiction: { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' } },
    { name: 'Lockout Admin', email: EMAILS[1], passwordHash, role: 'Admin' },
    { name: 'Lockout Officer', email: EMAILS[2], passwordHash, role: 'Officer', jurisdiction: { district: 'Test District' } },
  ]);
});

after(async () => {
  if (!canRun) return;
  await User.deleteMany({ email: { $in: EMAILS } });
  await LoginAttemptBucket.deleteMany({});
  await mongoose.disconnect();
});

test('five wrong passwords lock the account; the sixth correct attempt is refused with 423', { skip: !canRun }, async () => {
  for (let i = 0; i < 5; i += 1) {
    const res = await login(EMAILS[0], 'wrong-password-value');
    assert.equal(res.status, 401);
  }
  const locked = await User.findById(worker._id).lean();
  assert.equal(locked.failedLoginCount, 5);
  assert.ok(locked.lockedUntil instanceof Date, 'lockedUntil is set');
  const minutes = (locked.lockedUntil.getTime() - Date.now()) / 60000;
  assert.ok(minutes > 14 && minutes <= 15.1, `lock lasts about 15 minutes, got ${minutes}`);

  const refused = await login(EMAILS[0], PASSWORD);
  assert.equal(refused.status, 423);
  assert.equal(refused.headers['set-cookie'], undefined, 'no session cookie while locked');
  const unchanged = await User.findById(worker._id).lean();
  assert.equal(unchanged.failedLoginCount, 5, 'attempts while locked are not counted again');
});

test('a lock event is written to the audit trail', { skip: !canRun }, async () => {
  const entry = await AuditLog.findOne({ action: 'auth.lockout', entityId: worker._id }).lean();
  assert.ok(entry, 'auth.lockout audit entry exists');
});

test('a non-admin cannot unlock an account (403)', { skip: !canRun }, async () => {
  const officerLogin = await login(EMAILS[2], PASSWORD);
  assert.equal(officerLogin.status, 200);
  const res = await request(app)
    .post(`/api/users/${worker._id}/unlock`)
    .set('Authorization', `Bearer ${sessionToken(officerLogin)}`);
  assert.equal(res.status, 403);
  const still = await User.findById(worker._id).lean();
  assert.ok(still.lockedUntil instanceof Date, 'lock is still in place');
});

test('an Admin unlock clears the lock and the failed-attempt count, and sign-in works again', { skip: !canRun }, async () => {
  const adminLogin = await login(EMAILS[1], PASSWORD);
  assert.equal(adminLogin.status, 200);
  const res = await request(app)
    .post(`/api/users/${worker._id}/unlock`)
    .set('Authorization', `Bearer ${sessionToken(adminLogin)}`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.success, true);
  const cleared = await User.findById(worker._id).lean();
  assert.equal(cleared.failedLoginCount, 0);
  assert.equal(cleared.lockedUntil, null);

  const workerLogin = await login(EMAILS[0], PASSWORD);
  assert.equal(workerLogin.status, 200);
});

test('an expired lock starts a fresh count instead of refusing the correct password', { skip: !canRun }, async () => {
  await User.updateOne({ _id: worker._id }, { $set: { failedLoginCount: 5, lockedUntil: new Date(Date.now() - 1000) } });
  const res = await login(EMAILS[0], PASSWORD);
  assert.equal(res.status, 200);
  const after = await User.findById(worker._id).lean();
  assert.equal(after.failedLoginCount, 0);
  assert.equal(after.lockedUntil, null);
});

test('unlock rejects unknown and malformed user ids with 404', { skip: !canRun }, async () => {
  const adminLogin = await login(EMAILS[1], PASSWORD);
  const token = sessionToken(adminLogin);
  const malformed = await request(app).post('/api/users/not-an-id/unlock').set('Authorization', `Bearer ${token}`);
  assert.equal(malformed.status, 404);
  const unknown = await request(app).post('/api/users/000000000000000000000001/unlock').set('Authorization', `Bearer ${token}`);
  assert.equal(unknown.status, 404);
});

test('unauthenticated unlock is rejected with 401', { skip: !canRun }, async () => {
  const res = await request(app).post(`/api/users/${worker._id}/unlock`);
  assert.equal(res.status, 401);
});

test('the admin user list reports a locked account, and unlock clears it so sign-in works again', { skip: !canRun }, async () => {
  // The login limiter is per IP (8 failures per 15 minutes) and earlier tests in this file used it up.
  await LoginAttemptBucket.deleteMany({});
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await login(EMAILS[2], 'wrong-password-value')).status, 401);
  }
  const adminLogin = await login(EMAILS[1], PASSWORD);
  assert.equal(adminLogin.status, 200);
  const bearer = `Bearer ${sessionToken(adminLogin)}`;

  const listedLocked = await request(app).get('/api/users?limit=200').set('Authorization', bearer);
  assert.equal(listedLocked.status, 200);
  const lockedRow = listedLocked.body.data.items.find((item) => item.email === EMAILS[2]);
  assert.equal(lockedRow.locked, true, 'list must report the lock so the Admin UI can show it');

  const unlocked = await request(app).post(`/api/users/${officer._id}/unlock`).set('Authorization', bearer);
  assert.equal(unlocked.status, 200, unlocked.text);

  const listedOpen = await request(app).get('/api/users?limit=200').set('Authorization', bearer);
  assert.equal(listedOpen.body.data.items.find((item) => item.email === EMAILS[2]).locked, false);
  assert.equal((await login(EMAILS[2], PASSWORD)).status, 200, 'an unlocked account can sign in again');
});
