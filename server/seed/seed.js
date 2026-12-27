/**
 * KarmaSetu Phase I seed — `npm run seed` from the repository root
 * (or `npm run seed` inside server/).
 *
 * Safe by default: creates demo fixtures only in an empty *_demo database;
 * reruns refuse to overwrite data. To repeat the demo, configure a fresh
 * disposable *_demo database and provide a fresh local DEMO_PASSWORD.
 *
 * Creates:
 *   - 3 schemes (VBGRAMG, JJM, SBMG)
 *   - 3 workflow definitions imported from Member A's workflows.data.js
 *   - 1 admin, 2 officers, 3 supervisors, 1 Worker (local DEMO_PASSWORD)
 *   - 10 tasks across schemes and statuses, 2 metadata-only evidence rows
 *   - 5 synthetic issues and 1 pending corrective action
 *   - audit entries forming a SHA-256 hash chain
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const connectDB = require('../config/db');
const { workflows } = require('./workflows.data');

const User = require('../models/User');
const Scheme = require('../models/Scheme');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const Issue = require('../models/Issue');
const AuditLog = require('../models/AuditLog');
const CorrectiveAction = require('../models/CorrectiveAction');
const { appendAudit } = require('../services/auditChain');
const { validateSeedConfig } = require('./seedPolicy');

const PASSWORD = String(process.env.DEMO_PASSWORD || '');
const DAY = 24 * 60 * 60 * 1000;

const SCHEMES = [
  {
    code: 'VBGRAMG',
    name: 'VB-G RAM G',
    description:
      'Village-level works under VB-G RAM G. Photo, geo-tag and remarks are mandatory evidence for each worksite.',
  },
  {
    code: 'JJM',
    name: 'Jal Jeevan Mission',
    description:
      'Rural household tap connections and water supply assets. Timestamped inspection photos; geo-tag optional.',
  },
  {
    code: 'SBMG',
    name: 'Swachh Bharat Mission (Gramin)',
    description:
      'Sanitation assets such as soak pits and toilets. Photo and remarks are required; lighter three-stage workflow.',
  },
];

function stageLabel(workflow, key, fallback) {
  return workflow?.stages?.find((stage) => stage.key === key)?.label || fallback;
}

async function seed() {
  // Validate the target before opening a connection. In addition to the `_demo`
  // suffix, only a loopback MongoDB host is accepted; this makes accidental
  // production/staging seeding fail closed before any database is contacted.
  const mongoUri = String(process.env.MONGO_URI || '');
  if (!mongoUri) throw new Error('MONGO_URI is not set. Configure a local MongoDB demo database first.');
  let configuredDatabase;
  try {
    configuredDatabase = decodeURIComponent(new URL(mongoUri).pathname.replace(/^\//, ''));
  } catch {
    throw new Error('Refusing to seed: MONGO_URI is not a valid MongoDB URI.');
  }
  validateSeedConfig(configuredDatabase, PASSWORD, mongoUri, process.env.NODE_ENV);
  await connectDB(mongoUri);
  // Validate the connected database name as well, to guard against URI/parser
  // differences and ensure the actual selected database remains the same.
  validateSeedConfig(mongoose.connection.name, PASSWORD, mongoUri, process.env.NODE_ENV);
  const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
  const existingCounts = await Promise.all(collections.map(({ name }) => mongoose.connection.db.collection(name).countDocuments()));
  if (existingCounts.some((count) => count > 0)) {
    throw new Error('Refusing to seed a non-empty database. Use a fresh development database; this seeder never deletes or overwrites records.');
  }
  // eslint-disable-next-line no-console
  console.log('[seed] connected to an empty *_demo database; creating synthetic demo records');

  /* ------------------------------------------------------------------ */
  /* Schemes + workflow definitions                                      */
  /* ------------------------------------------------------------------ */
  const schemeDocs = await Scheme.insertMany(SCHEMES);
  const schemeByCode = schemeDocs.reduce((acc, doc) => ({ ...acc, [doc.code]: doc }), {});

  const workflowDocs = [];
  for (const definition of workflows) {
    const scheme = schemeByCode[definition.scheme];
    // eslint-disable-next-line no-await-in-loop
    const doc = await WorkflowDefinition.create({
      scheme: scheme._id,
      name: definition.name,
      description: definition.description,
      version: definition.version || 1,
      stages: definition.stages,
      transitions: definition.transitions || [],
      issueTransitions: definition.issueTransitions || [],
      evidenceRequirements: definition.evidenceRequirements,
      escalationRules: definition.escalationRules,
      isActive: true,
    });
    workflowDocs.push(doc);
  }
  const workflowByCode = workflowDocs.reduce(
    (acc, doc) => ({
      ...acc,
      [Object.keys(schemeByCode).find((code) => String(schemeByCode[code]._id) === String(doc.scheme))]: doc,
    }),
    {}
  );

  /* ------------------------------------------------------------------ */
  /* Demo users                                                          */
  /* ------------------------------------------------------------------ */
  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  const userDocs = await User.insertMany([
    {
      name: 'Priya Menon',
      email: 'admin@karmasetu.dev',
      passwordHash,
      role: 'Admin',
      employeeId: 'admin.demo',
      phone: '+919876543210',
      language: 'en',
      schemes: schemeDocs.map((s) => s._id),
      jurisdiction: {},
    },
    {
      name: 'Ravi Kulkarni',
      email: 'officer.ramanagar@karmasetu.dev',
      passwordHash,
      role: 'Officer',
      employeeId: 'officer.ramanagar',
      phone: '+919876543211',
      language: 'en',
      schemes: [schemeByCode.VBGRAMG._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: '' },
    },
    {
      name: 'Sneha Gowda',
      email: 'officer.mysuru@karmasetu.dev',
      passwordHash,
      role: 'Officer',
      employeeId: 'officer.mysuru',
      phone: '+919876543212',
      language: 'en',
      schemes: [schemeByCode.JJM._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: '' },
    },
    {
      name: 'Lakshmi Manjula',
      email: 'supervisor.ramanagar@karmasetu.dev',
      passwordHash,
      role: 'Supervisor',
      employeeId: 'supervisor.ramanagar',
      phone: '+919876543213',
      language: 'en',
      schemes: [schemeByCode.VBGRAMG._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
    },
    {
      name: 'Kiran Devaraju',
      email: 'supervisor.mysuru@karmasetu.dev',
      passwordHash,
      role: 'Supervisor',
      employeeId: 'supervisor.mysuru',
      phone: '+919876543214',
      language: 'en',
      schemes: [schemeByCode.JJM._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: 'Hosahalli' },
    },
    {
      name: 'Tara Naik',
      email: 'supervisor.belagavi@karmasetu.dev',
      passwordHash,
      role: 'Supervisor',
      employeeId: 'supervisor.belagavi',
      phone: '+919876543215',
      language: 'en',
      schemes: [schemeByCode.VBGRAMG._id],
      jurisdiction: { district: 'Belagavi', block: 'Khanapur', gramPanchayat: 'Idnal' },
    },
    {
      name: 'Demo Worker One',
      email: 'worker.demo@karmasetu.dev',
      passwordHash,
      role: 'Worker',
      employeeId: 'worker.demo',
      phone: '+919876543216',
      language: 'en',
      schemes: [schemeByCode.SBMG._id],
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
    },
  ]);

  const byEmail = userDocs.reduce((acc, doc) => ({ ...acc, [doc.email]: doc }), {});
  const admin = byEmail['admin@karmasetu.dev'];
  const officerRam = byEmail['officer.ramanagar@karmasetu.dev'];
  const officerMys = byEmail['officer.mysuru@karmasetu.dev'];
  const supRam = byEmail['supervisor.ramanagar@karmasetu.dev'];
  const supMys = byEmail['supervisor.mysuru@karmasetu.dev'];
  const supBel = byEmail['supervisor.belagavi@karmasetu.dev'];
  const demoWorker = byEmail['worker.demo@karmasetu.dev'];

  // Every non-admin seed account has an explicit, role-valid reporting line.
  // Belagavi's supervisor uses the available Officer as its demo manager;
  // production installations should choose the manager through Admin UI.
  const seedManagers = {
    'officer.ramanagar@karmasetu.dev': admin,
    'officer.mysuru@karmasetu.dev': admin,
    'supervisor.ramanagar@karmasetu.dev': officerRam,
    'supervisor.mysuru@karmasetu.dev': officerMys,
    'supervisor.belagavi@karmasetu.dev': officerRam,
    'worker.demo@karmasetu.dev': supRam,
  };
  for (const doc of userDocs) {
    const manager = seedManagers[doc.email] || null;
    doc.reportsTo = manager?._id || null;
    doc.reportsToName = manager?.name || '';
    doc.reportsToRole = manager?.role || '';
    await doc.save();
  }

  /* ------------------------------------------------------------------ */
  /* Tasks                                                               */
  /* ------------------------------------------------------------------ */
  const now = Date.now();
  const taskSeeds = [
    {
      title: 'Verify soak pit construction — Chikkaballi Ward 4',
      description:
        'Twin-chamber soak pit reported complete by the village works committee. Photograph both chambers and confirm the lid is seated.',
      code: 'SBMG',
      worksite: { name: 'Ward 4 community soak pit, Chikkaballi', lat: 12.728812, lng: 77.264318 },
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
      assignedTo: demoWorker._id,
      assignedBy: supRam._id,
      priority: 'high',
      status: 'assigned',
      stageKey: 'assignment',
      deadline: new Date(now + 3 * DAY),
      externalRefs: { nmmsRef: 'NMMS/2026/KA/SBM/00412', eShramRef: '' },
    },
    {
      title: 'Farm pond recharge structure — survey 42/3',
      description:
        'Check that the recharge pit is desilted and the inlet channel is clear before the north-east monsoon.',
      code: 'VBGRAMG',
      worksite: { name: 'Survey 42/3, Chikkaballi', lat: 12.735102, lng: 77.281044 },
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
      assignedTo: supRam._id,
      assignedBy: officerRam._id,
      priority: 'medium',
      status: 'in_progress',
      stageKey: 'evidence',
      deadline: new Date(now + 5 * DAY),
      externalRefs: { nmmsRef: 'NMMS/2026/KA/VBG/00771', eShramRef: 'ESHRAM-KA-2291' },
    },
    {
      title: 'School compound soak pit — Chikkaballi',
      description: 'Verify the soak pit next to the government school kitchen shed after desilting.',
      code: 'SBMG',
      worksite: { name: 'Government School, Chikkaballi', lat: 12.701244, lng: 77.260911 },
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
      assignedTo: supRam._id,
      assignedBy: officerRam._id,
      priority: 'low',
      status: 'evidence_submitted',
      stageKey: 'evidence',
      deadline: new Date(now - 1 * DAY),
      externalRefs: { nmmsRef: 'NMMS/2026/KA/SBM/00387', eShramRef: '' },
    },
    {
      title: 'Tap stand functionality — Hosahalli hamlet',
      description:
        'Household connection 14 was reported non-functional. Confirm flow at the tap stand and record the meter reading.',
      code: 'JJM',
      worksite: { name: 'Hosahalli hamlet, tap stand 14', lat: 12.118902, lng: 76.234117 },
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: 'Hosahalli' },
      assignedTo: supMys._id,
      assignedBy: officerMys._id,
      priority: 'urgent',
      status: 'in_progress',
      stageKey: 'evidence',
      deadline: new Date(now + 1 * DAY),
      externalRefs: { nmmsRef: '', eShramRef: 'ESHRAM-KA-4471' },
    },
    {
      title: 'Overhead tank inspection — Hosahalli GP',
      description: 'Quarterly inspection of the 10,000 L overhead tank: leakage, chlorination log and fencing.',
      code: 'JJM',
      worksite: { name: 'OHT near Hosahalli GP office', lat: 12.120441, lng: 76.231908 },
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: 'Hosahalli' },
      assignedTo: supMys._id,
      assignedBy: officerMys._id,
      priority: 'medium',
      status: 'assigned',
      stageKey: 'assignment',
      deadline: new Date(now + 7 * DAY),
      externalRefs: { nmmsRef: '', eShramRef: '' },
    },
    {
      title: 'Individual household toilet — Idnal',
      description: 'Photograph the completed IHHL with the beneficiary name board visible.',
      code: 'SBMG',
      worksite: { name: 'Household 27, Idnal', lat: 15.639044, lng: 74.518822 },
      jurisdiction: { district: 'Belagavi', block: 'Khanapur', gramPanchayat: 'Idnal' },
      assignedTo: supBel._id,
      assignedBy: admin._id,
      priority: 'medium',
      status: 'evidence_submitted',
      stageKey: 'evidence',
      deadline: new Date(now - 2 * DAY),
      externalRefs: { nmmsRef: 'NMMS/2026/KA/SBM/00211', eShramRef: 'ESHRAM-KA-8812' },
    },
    {
      title: 'Check dam desilting — Idnal nala',
      description: 'Confirm machinery was deployed and the excavated silt is stacked away from the nala.',
      code: 'VBGRAMG',
      worksite: { name: 'Check dam across Idnal nala', lat: 15.644322, lng: 74.508776 },
      jurisdiction: { district: 'Belagavi', block: 'Khanapur', gramPanchayat: 'Idnal' },
      assignedTo: supBel._id,
      assignedBy: admin._id,
      priority: 'high',
      status: 'in_progress',
      stageKey: 'evidence',
      deadline: new Date(now + 2 * DAY),
      externalRefs: { nmmsRef: 'NMMS/2026/KA/VBG/00905', eShramRef: '' },
    },
    {
      title: 'Anganwadi kitchen shed — Chikkaballi',
      description: 'Verify the newly constructed kitchen shed against the approved drawing.',
      code: 'VBGRAMG',
      worksite: { name: 'Anganwadi centre, Chikkaballi', lat: 12.726600, lng: 77.269000 },
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
      assignedTo: supRam._id,
      assignedBy: officerRam._id,
      priority: 'low',
      status: 'assigned',
      stageKey: 'assignment',
      deadline: new Date(now + 12 * DAY),
      externalRefs: { nmmsRef: '', eShramRef: '' },
    },
    {
      title: 'Village water quality test — Hosahalli',
      description: 'Record the residual chlorine reading at the OHT outlet and photograph the test strip.',
      code: 'JJM',
      worksite: { name: 'OHT outlet, Hosahalli', lat: 12.119870, lng: 76.232550 },
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: 'Hosahalli' },
      assignedTo: supMys._id,
      assignedBy: officerMys._id,
      priority: 'urgent',
      status: 'assigned',
      stageKey: 'assignment',
      deadline: new Date(now + 2 * DAY),
      externalRefs: { nmmsRef: '', eShramRef: 'ESHRAM-KA-4471' },
    },
    {
      title: 'Demo worker task — Chikkaballi soak pit check',
      description: 'Synthetic demonstration task assigned to the demo Worker account.',
      code: 'SBMG',
      worksite: { name: 'Demo worksite, Chikkaballi', lat: 12.729100, lng: 77.263900 },
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
      assignedTo: demoWorker._id,
      assignedBy: officerRam._id,
      priority: 'medium',
      status: 'assigned',
      stageKey: 'assignment',
      deadline: new Date(now + 4 * DAY),
      externalRefs: { nmmsRef: '', eShramRef: '', misRef: '' },
    },
  ];

  const taskDocs = [];
  for (const seedTask of taskSeeds) {
    const scheme = schemeByCode[seedTask.code];
    const workflow = workflowByCode[seedTask.code];
    // eslint-disable-next-line no-await-in-loop
    const doc = await Task.create({
      title: seedTask.title,
      description: seedTask.description,
      scheme: scheme._id,
      worksite: seedTask.worksite,
      jurisdiction: seedTask.jurisdiction,
      assignedTo: seedTask.assignedTo,
      assignedBy: seedTask.assignedBy,
      priority: seedTask.priority,
      deadline: seedTask.deadline,
      status: seedTask.status,
      currentStage: {
        key: seedTask.stageKey,
        label: stageLabel(workflow, seedTask.stageKey, 'Evidence capture'),
      },
      workflow: workflow._id,
      workflowVersion: workflow.version,
      externalRefs: seedTask.externalRefs,
      statusHistory: [
        {
          status: 'assigned',
          stageKey: seedTask.stageKey === 'assignment' ? 'assignment' : 'assignment',
          at: new Date(now - 6 * DAY),
          by: seedTask.assignedBy,
          note: 'Task assigned',
        },
        ...(seedTask.status !== 'assigned'
          ? [
              {
                status: 'in_progress',
                stageKey: 'evidence',
                at: new Date(now - 4 * DAY),
                by: seedTask.assignedTo,
                note: 'Work started on site',
              },
            ]
          : []),
        ...(seedTask.status === 'evidence_submitted'
          ? [
              {
                status: 'evidence_submitted',
                stageKey: 'evidence',
                at: new Date(now - 1 * DAY),
                by: seedTask.assignedTo,
                note: 'Evidence submitted',
              },
            ]
          : []),
      ],
    });
    taskDocs.push(doc);
  }

  /* ------------------------------------------------------------------ */
  /* Evidence for the two evidence_submitted tasks                       */
  /* ------------------------------------------------------------------ */
  const evidenceTargets = taskDocs.filter((task) => task.status === 'evidence_submitted');
  const evidenceDocs = [];
  for (const [index, task] of evidenceTargets.entries()) {
    // eslint-disable-next-line no-await-in-loop
    const doc = await Evidence.create({
      task: task._id,
      submittedBy: task.assignedTo,
      // Seeder does not ship binary photos; the UI shows a "photo missing"
      // placeholder and a demo can upload a real one through the form.
      photoPath: '',
      originalName: `seed-evidence-${index + 1}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: 0,
      lat: task.worksite.lat,
      lng: task.worksite.lng,
      capturedAt: new Date(now - 1 * DAY),
      remarks:
        index === 0
          ? 'Chamber cleaned and lid refitted. Cracks in the inner wall were sealed before the photo.'
          : 'Completed toilet with name board visible; water connection verified by the household.',
      geoSource: 'browser',
    });
    evidenceDocs.push(doc);
  }

  /* ------------------------------------------------------------------ */
  /* Issues (Phase I schema + sample data)                               */
  /* ------------------------------------------------------------------ */
  const issueDocs = await Issue.insertMany([
    {
      isSynthetic: true,
      task: taskDocs[2]._id,
      raisedBy: officerRam._id,
      type: 'validation_failed',
      severity: 'high',
      description:
        'Evidence for the school soak pit was captured outside the worksite boundary; a fresh geo-tagged photo is required.',
      status: 'open',
      routedTo: officerRam._id,
      slaDueAt: new Date(now + 1 * DAY),
    },
    {
      isSynthetic: true,
      task: taskDocs[3]._id,
      raisedBy: supMys._id,
      type: 'grievance',
      severity: 'critical',
      description:
        'Household reports that tap stand 14 has had no supply for four days despite the scheme MIS marking it functional.',
      status: 'escalated',
      routedTo: officerMys._id,
      slaDueAt: new Date(now + 2 * DAY),
    },
    {
      isSynthetic: true,
      task: taskDocs[1]._id,
      raisedBy: officerRam._id,
      type: 'sla_breach',
      severity: 'medium',
      description: 'Evidence has not been submitted within the configured 72-hour window for the farm pond task.',
      status: 'open',
      routedTo: officerRam._id,
      slaDueAt: new Date(now + 3 * DAY),
    },
    {
      isSynthetic: true,
      task: taskDocs[5]._id,
      raisedBy: admin._id,
      type: 'quality',
      severity: 'low',
      description:
        'Toilet photo does not clearly show the ventilation pipe; requested a follow-up photograph during the next visit.',
      status: 'corrective_action',
      routedTo: admin._id,
      slaDueAt: new Date(now + 5 * DAY),
    },
    {
      isSynthetic: true,
      task: taskDocs[9]._id,
      raisedBy: officerRam._id,
      type: 'quality',
      severity: 'medium',
      description: 'Synthetic demo issue raised for the Worker task; capture a follow-up inspection photo.',
      status: 'corrective_action',
      routedTo: officerRam._id,
      slaDueAt: new Date(now + 3 * DAY),
    },
  ]);
  const correctiveActionDocs = await CorrectiveAction.create([{
    issue: issueDocs[4]._id,
    assignedTo: demoWorker._id,
    assignedBy: officerRam._id,
    description: 'Revisit the synthetic Chikkaballi worksite and submit corrective inspection evidence.',
    deadline: new Date(now + 2 * DAY),
    status: 'assigned',
    history: [{ status: 'assigned', at: new Date(now), by: officerRam._id, note: 'Synthetic demonstration assignment' }],
  }]);

  /* ------------------------------------------------------------------ */
  /* Audit log — use the same production append-only writer              */
  /* ------------------------------------------------------------------ */
  const auditSeeds = [
    { action: 'seed.run', entityType: 'System', entityId: 'seed', payload: { schemes: schemeDocs.length, users: userDocs.length, demo: true } },
    ...taskDocs.slice(0, 2).map((task) => ({ action: 'task.seed', entityType: 'Task', entityId: String(task._id), payload: { scheme: String(task.scheme), demo: true } })),
    ...evidenceDocs.map((evidence) => ({ action: 'evidence.seed', entityType: 'Evidence', entityId: String(evidence._id), payload: { task: String(evidence.task), demo: true } })),
    ...issueDocs.map((issue) => ({ action: 'issue.seed', entityType: 'Issue', entityId: String(issue._id), payload: { type: issue.type, demo: true } })),
    ...correctiveActionDocs.map((action) => ({ action: 'corrective_action.seed', entityType: 'CorrectiveAction', entityId: String(action._id), payload: { issue: String(action.issue), assignedTo: String(action.assignedTo), demo: true } })),
  ];
  for (const entry of auditSeeds) {
    // eslint-disable-next-line no-await-in-loop
    await appendAudit({ ...entry, actor: admin._id, actorName: admin.name });
  }
  const auditCount = auditSeeds.length;

  /* ------------------------------------------------------------------ */
  /* Summary                                                            */
  /* ------------------------------------------------------------------ */
  const summary = {
    schemes: schemeDocs.length,
    workflows: workflowDocs.length,
    users: userDocs.length,
    tasks: taskDocs.length,
    evidence: evidenceDocs.length,
    issues: issueDocs.length,
    correctiveActions: correctiveActionDocs.length,
    auditEntries: auditCount,
  };

  // eslint-disable-next-line no-console
  console.log('[seed] done', summary);

  if (require.main === module) {
    // eslint-disable-next-line no-console
    console.log(`
Demo credentials (password for all accounts is the local DEMO_PASSWORD)
  Admin       admin@karmasetu.dev
  Officer     officer.ramanagar@karmasetu.dev   (VB-G RAM G, SBM-G · Ramanagara)
  Officer     officer.mysuru@karmasetu.dev      (JJM, SBM-G · Mysuru)
  Supervisor  supervisor.ramanagar@karmasetu.dev
  Supervisor  supervisor.mysuru@karmasetu.dev
  Supervisor  supervisor.belagavi@karmasetu.dev
  Worker      worker.demo@karmasetu.dev        (SBM-G · Ramanagara)
`);
  }

  return summary;
}

// Only run when invoked as a script (`npm run seed`); importing the module
// (e.g. from a test harness) must not touch the database.
if (require.main === module) {
  seed()
    .then(async () => {
      await mongoose.connection.close();
      process.exit(0);
    })
    .catch(async (err) => {
      // eslint-disable-next-line no-console
      console.error('[seed] failed:', err);
      await mongoose.connection.close().catch(() => {});
      process.exit(1);
    });
}

module.exports = { seed };
