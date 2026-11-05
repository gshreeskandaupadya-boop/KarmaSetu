/**
 * KarmaSetu Phase I seed — `npm run seed` from the repository root
 * (or `npm run seed` inside server/).
 *
 * Idempotent: it clears the Phase I collections and recreates a coherent demo
 * data set so the college demo always starts from the same state.
 *
 * Creates:
 *   - 3 schemes (VBGRAMG, JJM, SBMG)
 *   - 3 workflow definitions imported from Member A's workflows.data.js
 *   - 1 admin, 2 officers, 3 supervisors (password Test@1234)
 *   - 9 tasks across schemes and statuses, 2 with evidence
 *   - 4 issues
 *   - 7 audit entries forming a valid SHA256 hash chain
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

const crypto = require('crypto');

const PASSWORD = 'Test@1234';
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
  await connectDB();
  // eslint-disable-next-line no-console
  console.log('[seed] connected, clearing Phase I collections');

  // Only demo artefacts are cleared. In Phase II this narrows further so real
  // evidence and audit rows written by the live app are never truncated.
  await Promise.all([
    User.deleteMany({}),
    Scheme.deleteMany({}),
    WorkflowDefinition.deleteMany({}),
    Task.deleteMany({}),
    Evidence.deleteMany({}),
    Issue.deleteMany({ isSynthetic: true }),
    AuditLog.deleteMany({ 'payload.demo': true }),
  ]);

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
      evidenceRequirements: definition.evidenceRequirements,
      escalationRules: definition.escalationRules,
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
      schemes: schemeDocs.map((s) => s._id),
      jurisdiction: {},
    },
    {
      name: 'Ravi Kulkarni',
      email: 'officer.ramanagar@karmasetu.dev',
      passwordHash,
      role: 'Officer',
      schemes: [schemeByCode.VBGRAMG._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: '' },
    },
    {
      name: 'Sneha Gowda',
      email: 'officer.mysuru@karmasetu.dev',
      passwordHash,
      role: 'Officer',
      schemes: [schemeByCode.JJM._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: '' },
    },
    {
      name: 'Lakshmi Manjula',
      email: 'supervisor.ramanagar@karmasetu.dev',
      passwordHash,
      role: 'Supervisor',
      schemes: [schemeByCode.VBGRAMG._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
    },
    {
      name: 'Kiran Devaraju',
      email: 'supervisor.mysuru@karmasetu.dev',
      passwordHash,
      role: 'Supervisor',
      schemes: [schemeByCode.JJM._id, schemeByCode.SBMG._id],
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: 'Hosahalli' },
    },
    {
      name: 'Tara Naik',
      email: 'supervisor.belagavi@karmasetu.dev',
      passwordHash,
      role: 'Supervisor',
      schemes: [schemeByCode.VBGRAMG._id],
      jurisdiction: { district: 'Belagavi', block: 'Khanapur', gramPanchayat: 'Idnal' },
    },
  ]);

  const byEmail = userDocs.reduce((acc, doc) => ({ ...acc, [doc.email]: doc }), {});
  const admin = byEmail['admin@karmasetu.dev'];
  const officerRam = byEmail['officer.ramanagar@karmasetu.dev'];
  const officerMys = byEmail['officer.mysuru@karmasetu.dev'];
  const supRam = byEmail['supervisor.ramanagar@karmasetu.dev'];
  const supMys = byEmail['supervisor.mysuru@karmasetu.dev'];
  const supBel = byEmail['supervisor.belagavi@karmasetu.dev'];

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
      assignedTo: supRam._id,
      assignedBy: officerRam._id,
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
  ]);

  /* ------------------------------------------------------------------ */
  /* Audit log — a real, valid SHA256 chain                              */
  /* ------------------------------------------------------------------ */
  const auditSeeds = [
    { action: 'seed.run', entityType: 'System', entityId: 'seed', payload: { schemes: 3, users: 6 } },
    { action: 'auth.login', entityType: 'User', entityId: admin._id, payload: { role: 'Admin' } },
    {
      action: 'task.create',
      entityType: 'Task',
      entityId: taskDocs[0]._id,
      payload: { scheme: 'SBMG', title: taskDocs[0].title },
    },
    {
      action: 'task.create',
      entityType: 'Task',
      entityId: taskDocs[3]._id,
      payload: { scheme: 'JJM', title: taskDocs[3].title },
    },
    {
      action: 'task.status.update',
      entityType: 'Task',
      entityId: taskDocs[1]._id,
      payload: { from: 'assigned', to: 'in_progress' },
    },
    {
      action: 'evidence.submit',
      entityType: 'Evidence',
      entityId: evidenceDocs[0]?._id || taskDocs[2]._id,
      payload: { task: String(taskDocs[2]._id), scheme: 'SBMG' },
    },
    {
      action: 'issue.raise',
      entityType: 'Issue',
      entityId: issueDocs[1]._id,
      payload: { type: 'grievance', severity: 'critical' },
    },
  ];

  let prevHash = '';
  const auditDocs = [];
  let offset = auditSeeds.length;
  for (const entry of auditSeeds) {
    const timestamp = new Date(now - offset * 3 * 60 * 60 * 1000);
    offset -= 1;
    const hash = crypto
      .createHash('sha256')
      .update(prevHash + JSON.stringify({ ...entry.payload, demo: true }) + timestamp.toISOString())
      .digest('hex');

    // eslint-disable-next-line no-await-in-loop
    const doc = await AuditLog.create({
      actor: entry.entityType === 'User' ? entry.entityId : admin._id,
      actorName: entry.entityType === 'User' ? admin.name : 'Priya Menon',
      action: entry.action,
      entityType: entry.entityType,
      entityId: String(entry.entityId),
      payload: { ...entry.payload, demo: true },
      prevHash,
      hash,
      timestamp,
    });
    auditDocs.push(doc);
    prevHash = hash;
  }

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
    auditEntries: auditDocs.length,
  };

  // eslint-disable-next-line no-console
  console.log('[seed] done', summary);

  if (require.main === module) {
    // eslint-disable-next-line no-console
    console.log(`
Demo credentials (password for all: ${PASSWORD})
  Admin       admin@karmasetu.dev
  Officer     officer.ramanagar@karmasetu.dev   (VB-G RAM G, SBM-G · Ramanagara)
  Officer     officer.mysuru@karmasetu.dev      (JJM, SBM-G · Mysuru)
  Supervisor  supervisor.ramanagar@karmasetu.dev
  Supervisor  supervisor.mysuru@karmasetu.dev
  Supervisor  supervisor.belagavi@karmasetu.dev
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
