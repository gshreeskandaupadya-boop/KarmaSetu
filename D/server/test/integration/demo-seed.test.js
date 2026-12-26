const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const path = require('node:path');

const testMongoUri = process.env.KARMASETU_TEST_MONGO_URI;
const canRun = Boolean(testMongoUri);
const root = path.resolve(__dirname, '../../../..');
const seedScript = path.join(root, 'D/server/seed/seed.js');

function databaseUri(name) {
  const url = new URL(testMongoUri);
  url.pathname = `/${name}`;
  return url.toString();
}

function invokeSeed(uri, password, { omitPassword = false, nodeEnv = 'test' } = {}) {
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: nodeEnv,
    MONGO_URI: uri,
  };
  // An explicit empty value prevents a developer's ignored .env from filling
  // the deliberately missing-secret case in this integration assertion.
  env.DEMO_PASSWORD = omitPassword ? '' : password;
  return spawnSync(process.execPath, [seedScript], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

test('demo seed refuses remote MongoDB hosts before making a network connection', () => {
  const result = invokeSeed('mongodb://demo-db.example.invalid:27017/karmasetu_demo', 'Local-test-demo-password!');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /local MongoDB host/);
  assert.doesNotMatch(result.stderr, /ENOTFOUND|ECONNREFUSED|Server selection timed out/);
});

test('demo seed refuses production mode before connecting to MongoDB', () => {
  const result = invokeSeed('mongodb://127.0.0.1:27017/karmasetu_demo', 'Local-test-demo-password!', { nodeEnv: 'production' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /NODE_ENV=production/);
  assert.doesNotMatch(result.stderr, /ECONNREFUSED|Server selection timed out/);
});

test('safe demo seed creates linked synthetic fixtures and refuses unsafe/repeated runs', { skip: !canRun }, async () => {
  const uri = databaseUri('karmasetu_e2e_test_demo');
  const password = `Local-E2E-${crypto.randomBytes(20).toString('hex')}!`;
  const mongoose = require('mongoose');
  const User = require('../../../../A/server/models/User');
  const Scheme = require('../../../../A/server/models/Scheme');
  const WorkflowDefinition = require('../../../../A/server/models/WorkflowDefinition');
  const Task = require('../../../../B/server/models/Task');
  const Evidence = require('../../../../B/server/models/Evidence');
  const Issue = require('../../../../C/server/models/Issue');
  const CorrectiveAction = require('../../../../C/server/models/CorrectiveAction');
  const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 10000 }).asPromise();
  const model = (name, schema) => connection.model(name, schema);

  try {
    const existingCollections = await connection.db.listCollections({}, { nameOnly: true }).toArray();
    for (const { name } of existingCollections) {
      const count = await connection.db.collection(name).countDocuments();
      assert.equal(count, 0, `Refusing test setup because ${name} in isolated demo DB is not empty`);
    }

    const noPassword = invokeSeed(databaseUri('karmasetu_e2e_no_password_test_demo'), undefined, { omitPassword: true });
    assert.notEqual(noPassword.status, 0);
    assert.match(noPassword.stderr, /DEMO_PASSWORD/);

    const wrongSuffix = invokeSeed(databaseUri('karmasetu_e2e_test'), password);
    assert.notEqual(wrongSuffix.status, 0);
    assert.match(wrongSuffix.stderr, /database name must end in _demo/);

    const seeded = invokeSeed(uri, password);
    assert.equal(seeded.status, 0, seeded.stderr);
    assert.match(seeded.stdout, /\[seed\] done/);
    assert.equal(seeded.stdout.includes(password), false, 'the configured demo password must never be printed');

    const UserModel = model('User', User.schema);
    const SchemeModel = model('Scheme', Scheme.schema);
    const WorkflowModel = model('WorkflowDefinition', WorkflowDefinition.schema);
    const TaskModel = model('Task', Task.schema);
    const EvidenceModel = model('Evidence', Evidence.schema);
    const IssueModel = model('Issue', Issue.schema);
    const ActionModel = model('CorrectiveAction', CorrectiveAction.schema);

    const [userCount, schemeCount, workflowCount, taskCount, evidenceCount, issueCount, actionCount] = await Promise.all([
      UserModel.countDocuments({}), SchemeModel.countDocuments({}), WorkflowModel.countDocuments({}),
      TaskModel.countDocuments({}), EvidenceModel.countDocuments({}), IssueModel.countDocuments({ isSynthetic: true }),
      ActionModel.countDocuments({}),
    ]);
    assert.equal(userCount, 7);
    assert.equal(schemeCount, 3);
    assert.equal(workflowCount, 3);
    assert.equal(taskCount, 10);
    assert.equal(evidenceCount, 2);
    assert.equal(issueCount, 5);
    assert.equal(actionCount, 1);

    const roleCounts = await UserModel.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]);
    assert.deepEqual(Object.fromEntries(roleCounts.map(({ _id, count }) => [_id, count])), { Admin: 1, Officer: 2, Supervisor: 3, Worker: 1 });
    const bcrypt = require('bcrypt');
    const accounts = await UserModel.find({}).select('+passwordHash').lean();
    for (const account of accounts) assert.equal(await bcrypt.compare(password, account.passwordHash), true);

    const worker = await UserModel.findOne({ email: 'worker.demo@karmasetu.dev' }).lean();
    assert.ok(worker);
    const workerTask = await TaskModel.findOne({ assignedTo: worker._id, title: /Demo worker task/ }).lean();
    assert.ok(workerTask);
    assert.ok(await SchemeModel.exists({ _id: workerTask.scheme, code: 'SBMG' }));
    assert.ok(await WorkflowModel.exists({ _id: workerTask.workflow, scheme: workerTask.scheme }));
    const action = await ActionModel.findOne({ assignedTo: worker._id }).lean();
    assert.ok(action);
    const linkedIssue = await IssueModel.findById(action.issue).lean();
    assert.ok(linkedIssue?.isSynthetic);
    assert.equal(String(linkedIssue.task), String(workerTask._id));

    const rerun = invokeSeed(uri, password);
    assert.notEqual(rerun.status, 0);
    assert.match(rerun.stderr, /non-empty database/);
    assert.equal(await UserModel.countDocuments({}), 7, 'repeat must refuse without duplicating or deleting fixtures');
  } finally {
    await connection.close();
  }
});
