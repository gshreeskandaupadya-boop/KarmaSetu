import assert from 'node:assert/strict';

/**
 * Browser-suite fixtures. The browser test must not depend on rows left behind
 * by the server integration suite: several of those suites clean up every task
 * on the shared JJM scheme when they finish, so whatever ran last decides what
 * the browser sees. This helper wipes the isolated _test database and creates
 * exactly the accounts and records the browser journey asserts on.
 */
export async function seedBrowserFixtures({ connection, serverRequire, demoPassword, workerPassword }) {
  assert.match(connection.name, /_test$/i, 'browser fixtures must use an isolated _test database');
  await connection.db.dropDatabase();

  const model = (name) => connection.models[name] || connection.model(name, serverRequire(`./models/${name}.js`).schema);
  const Scheme = model('Scheme');
  const User = model('User');
  const WorkflowDefinition = model('WorkflowDefinition');
  const Task = model('Task');
  const Evidence = model('Evidence');
  const Issue = model('Issue');
  await Promise.all([Scheme, User, WorkflowDefinition, Task, Evidence, Issue].map((Model) => Model.init()));

  const bcrypt = serverRequire('bcrypt');
  const demoHash = await bcrypt.hash(demoPassword, 4);
  const workerHash = await bcrypt.hash(workerPassword, 4);

  const scheme = await Scheme.create({ code: 'JJM', name: 'Jal Jeevan Mission Test' });
  const foreignScheme = await Scheme.create({ code: 'SBMG', name: 'Foreign Scheme Scope Test' });

  const north = { district: 'Test District', block: 'North', gramPanchayat: 'GP-1' };
  const south = { district: 'Test District', block: 'South', gramPanchayat: 'GP-2' };
  const [worker, otherWorker] = await User.create([
    { name: 'Worker One', email: 'worker.one@example.test', passwordHash: workerHash, role: 'Worker', schemes: [scheme._id], jurisdiction: north },
    { name: 'Worker Two', email: 'worker.two@example.test', passwordHash: demoHash, role: 'Worker', schemes: [scheme._id], jurisdiction: south },
  ]);
  await User.create([
    { name: 'Test Admin', email: 'admin@example.test', passwordHash: demoHash, role: 'Admin', schemes: [] },
    { name: 'Scoped Officer', email: 'officer.scoped@example.test', passwordHash: demoHash, role: 'Officer', schemes: [scheme._id], jurisdiction: north },
    { name: 'Scoped Supervisor', email: 'supervisor.scoped@example.test', passwordHash: demoHash, role: 'Supervisor', schemes: [scheme._id], jurisdiction: north },
  ]);
  const officer = await User.findOne({ email: 'officer.scoped@example.test' }).lean();

  const workflow = await WorkflowDefinition.create({
    scheme: scheme._id,
    name: 'Browser integration workflow',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assigned', order: 0, permittedRoles: ['Officer', 'Admin'] },
      { key: 'execution', label: 'Execution', order: 1, permittedRoles: ['Worker', 'Supervisor'] },
      { key: 'closure', label: 'Closure', order: 2, permittedRoles: ['Officer', 'Admin'] },
      { key: 'complete', label: 'Complete', order: 3, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [
      { from: 'assignment', to: 'execution', permittedRoles: ['Worker', 'Supervisor'] },
      { from: 'closure', to: 'complete', permittedRoles: ['Officer', 'Admin'] },
    ],
    issueTransitions: [{ from: 'new', to: 'open', permittedRoles: ['Worker', 'Supervisor', 'Officer', 'Admin'] }],
    evidenceRequirements: { photo: false, geoTag: false, timestamp: true, remarks: false },
    escalationRules: [],
    isActive: true,
  });
  const foreignWorkflow = await WorkflowDefinition.create({
    scheme: foreignScheme._id,
    name: 'Foreign scheme test workflow',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assigned', order: 0, permittedRoles: ['Officer', 'Admin'] },
      { key: 'execution', label: 'Execution', order: 1, permittedRoles: ['Worker', 'Supervisor'] },
      { key: 'complete', label: 'Complete', order: 2, permittedRoles: ['Officer', 'Admin'] },
    ],
    transitions: [{ from: 'assignment', to: 'execution', permittedRoles: ['Worker', 'Supervisor'] }],
    issueTransitions: [{ from: 'new', to: 'open', permittedRoles: ['Worker', 'Supervisor', 'Officer', 'Admin'] }],
    evidenceRequirements: { photo: false, geoTag: false, timestamp: true, remarks: false },
    escalationRules: [],
    isActive: true,
  });

  const now = Date.now();
  const [ownTask, otherTask, foreignSchemeTask, urgentTask, undatedTask] = await Task.create([
    {
      title: 'Own task', description: 'Browser fixture', scheme: scheme._id, deadline: new Date(now + 3 * 86400000),
      worksite: { name: 'Site One', lat: 12.9, lng: 77.6 }, jurisdiction: north,
      assignedTo: worker._id, assignedBy: worker._id, status: 'assigned',
      currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1,
    },
    {
      title: 'Other task', description: 'Foreign jurisdiction fixture', scheme: scheme._id,
      worksite: { name: 'Site Two', lat: 13.0, lng: 77.7 }, jurisdiction: south,
      assignedTo: otherWorker._id, assignedBy: otherWorker._id, status: 'assigned',
      currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1,
    },
    {
      title: 'Cross-scheme assigned fixture', description: 'Worker is assigned to an ungranted scheme for scope testing',
      scheme: foreignScheme._id, worksite: { name: 'Foreign scheme site', lat: 12.8, lng: 77.5 }, jurisdiction: north,
      assignedTo: worker._id, assignedBy: officer._id, status: 'assigned',
      currentStage: { key: 'assignment', label: 'Assigned' }, workflow: foreignWorkflow._id, workflowVersion: 1,
    },
    {
      title: 'Urgent task', description: 'Officer ordering fixture', scheme: scheme._id, deadline: new Date(now + 86400000),
      worksite: { name: 'Site Three', lat: 12.91, lng: 77.61 }, jurisdiction: north,
      assignedTo: worker._id, assignedBy: officer._id, status: 'in_progress',
      currentStage: { key: 'execution', label: 'Execution' }, workflow: workflow._id, workflowVersion: 1,
    },
    {
      title: 'Undated task', description: 'Officer ordering fixture', scheme: scheme._id,
      worksite: { name: 'Site Four', lat: 12.92, lng: 77.62 }, jurisdiction: north,
      assignedTo: worker._id, assignedBy: officer._id, status: 'assigned',
      currentStage: { key: 'assignment', label: 'Assigned' }, workflow: workflow._id, workflowVersion: 1,
    },
  ]);

  await Evidence.create([
    { task: ownTask._id, submittedBy: worker._id, lat: 12.9, lng: 77.6, capturedAt: new Date(), status: 'submitted', purpose: 'original' },
    { task: otherTask._id, submittedBy: otherWorker._id, storageKey: 'other-jurisdiction-fixture.jpg', originalName: 'other-jurisdiction-fixture.jpg', mimeType: 'image/jpeg', sizeBytes: 100, lat: 13.0, lng: 77.7, capturedAt: new Date(), status: 'submitted', purpose: 'original' },
    { task: foreignSchemeTask._id, submittedBy: worker._id, storageKey: 'foreign-scope-fixture.jpg', originalName: 'foreign-scope-fixture.jpg', mimeType: 'image/jpeg', sizeBytes: 100, lat: 12.8, lng: 77.5, capturedAt: new Date(), status: 'submitted', purpose: 'original' },
  ]);

  await Issue.create([
    { task: foreignSchemeTask._id, workflow: foreignWorkflow._id, workflowVersion: 1, raisedBy: worker._id, referenceNumber: 'KS-TEST-CROSS-SCHEME', type: 'quality', severity: 'low', description: 'Foreign scheme issue scope fixture', status: 'open' },
    { task: otherTask._id, workflow: workflow._id, workflowVersion: 1, raisedBy: otherWorker._id, referenceNumber: 'KS-TEST-OTHER-JURISDICTION', type: 'quality', severity: 'low', description: 'Other jurisdiction issue scope fixture', status: 'open' },
  ]);

  return { workerPasswordHash: workerHash };
}
