import {
  DEFAULT_ANCHOR_MS,
  appendAuditInternal,
  getDb,
  setClockFromSeed,
} from './db';
import { passwordHash } from './sha256';
import { buildWorkflowStages, pushHistory, sendNotifications, syncWorkflowEvidenceSummary } from './engine';
import { makeSampleDataUrl, makeSamplePhotoObjects } from './placeholders';
import { evidenceSummaryText } from '../shared/evidenceRules';
import { formatDateTime } from '../shared/format';
import { DEMO_PASSWORD } from '../shared/constants';

const HOUR = 3600000;
const DAY = 24 * HOUR;

function isoAt(offsetMs) {
  return new Date(DEFAULT_ANCHOR_MS + offsetMs).toISOString();
}

function fixedLocal(y, m, d, hh = 12, mm = 0) {
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}

export async function seedDatabase() {
  const db = await getDb();
  setClockFromSeed(DEFAULT_ANCHOR_MS);

  // 1. Schemes — VB-G RAM G primary, JJM & SBM-G explicitly simulated.
  const schemes = [
    {
      id: 'sch-vbgramg',
      code: 'VBGRAMG',
      name: 'VB-G RAM G',
      label: 'VB-G RAM G',
      isPrimary: true,
      simulated: false,
      isActive: true,
      description: 'Primary village works scheme — village roads, side drains and culverts.',
    },
    {
      id: 'sch-jjm',
      code: 'JJM',
      name: 'JJM',
      label: 'JJM (simulated)',
      isPrimary: false,
      simulated: true,
      isActive: true,
      description: 'Simulated drinking-water asset works inspired by Jal Jeevan Mission.',
    },
    {
      id: 'sch-sbmg',
      code: 'SBMG',
      name: 'SBM-G',
      label: 'SBM-G (simulated)',
      isPrimary: false,
      simulated: true,
      isActive: true,
      description: 'Simulated sanitation asset works inspired by Swachh Bharat Mission (Gramin).',
    },
  ];
  for (const s of schemes) await db.put('schemes', s);

  // 2. Workflow definitions (v3 active for VB-G RAM G, Draft v4 ready in builder, v1 active for simulated schemes).
  const vbRules = {
    minPhotos: 2,
    requireLocation: true,
    requireRemark: true,
    maxSizeMb: 5,
    allowedFormats: ['jpg', 'jpeg', 'png'],
  };
  const vbChecklist = ['Photos are clear', 'Full 200 m is covered', 'Surface is compacted'];

  const makeWf = (id, schemeId, name, version, status, isActive, evidenceRules, checklist, reviewSla, correctionSla, fieldSla) => {
    const wf = {
      id,
      schemeId,
      schemeCode: schemes.find((s) => s.id === schemeId)?.code || '',
      name,
      version,
      status,
      isActive,
      evidenceRules,
      requiredEvidence: evidenceSummaryText(evidenceRules),
      reviewChecklist: checklist,
      stages: buildWorkflowStages(evidenceRules, { reviewSla, correctionSla, fieldSla }),
      escalationTarget: 'Officer',
      createdAt: fixedLocal(2026, 11, 10, 10, 0),
      publishedAt: status === 'published' ? fixedLocal(2026, 11, 20, 10, 12) : null,
    };
    if (version === 3 && schemeId === 'sch-vbgramg') wf.publishedAt = isoAt(-2 * HOUR + 12 * 60000);
    syncWorkflowEvidenceSummary(wf);
    return wf;
  };

  const wfVbV1 = makeWf('wf-vb-v1', 'sch-vbgramg', 'Village road', 1, 'published', false, vbRules, vbChecklist, 48, 72, 120);
  const wfVbV2 = makeWf('wf-vb-v2', 'sch-vbgramg', 'Village road', 2, 'published', false, vbRules, vbChecklist, 48, 72, 120);
  const wfVbV3 = makeWf('wf-vb-v3', 'sch-vbgramg', 'Village road', 3, 'published', true, vbRules, vbChecklist, 48, 72, 120);
  wfVbV3.publishedAt = isoAt(-2 * HOUR);
  const wfVbDraft = {
    ...JSON.parse(JSON.stringify(wfVbV3)),
    id: 'wf-vb-draft-v4',
    version: 4,
    status: 'draft',
    isActive: false,
    publishedAt: null,
    updatedAt: isoAt(-3 * HOUR),
  };

  const jjmRules = {
    minPhotos: 1,
    requireLocation: true,
    requireRemark: true,
    maxSizeMb: 5,
    allowedFormats: ['jpg', 'jpeg', 'png'],
  };
  const wfJjm = makeWf(
    'wf-jjm-v1',
    'sch-jjm',
    'Water asset check',
    1,
    'published',
    true,
    jjmRules,
    ['Photos are clear', 'Asset is clearly visible', 'Surroundings are clean'],
    24,
    48,
    120
  );

  const sbmRules = {
    minPhotos: 2,
    requireLocation: false,
    requireRemark: true,
    maxSizeMb: 5,
    allowedFormats: ['jpg', 'jpeg', 'png'],
  };
  const wfSbm = makeWf(
    'wf-sbm-v1',
    'sch-sbmg',
    'Sanitation asset check',
    1,
    'published',
    true,
    sbmRules,
    ['Photos are clear', 'Asset structure is complete', 'Surroundings are clean'],
    72,
    96,
    168
  );

  for (const wf of [wfVbV1, wfVbV2, wfVbV3, wfVbDraft, wfJjm, wfSbm]) {
    await db.put('workflows', wf);
  }

  const clone = (v) => JSON.parse(JSON.stringify(v));

  // 3. Users (9). Passwords stored ONLY as salted SHA-256 hashes.
  // Hierarchy: Officer -> Admin, Supervisor -> Officer, Worker -> Supervisor
  const userDefs = [
    ['u_admin', 'Arjun Deshmukh', 'admin.demo', 'Admin', [], 'All schemes', 10, true, true, null, null, null, 'admin@karmasetu.gov.in'],
    ['u_officer', 'Priya Sharma', 'officer1.demo', 'Officer', ['Rampur', 'Sitapur', 'Devpur'], 'Block A', 20, true, true, 'u_admin', 'Arjun Deshmukh', 'Admin', 'officer1.demo@karmasetu.gov.in'],
    ['u_supervisor', 'Ravi Kumar', 'supervisor1.demo', 'Supervisor', ['Rampur', 'Sitapur', 'Devpur'], '3 villages', 30, true, true, 'u_officer', 'Priya Sharma', 'Officer', 'supervisor1.demo@karmasetu.gov.in'],
    ['u_vikram', 'Vikram Rao', 'supervisor2.demo', 'Supervisor', ['Devpur'], 'Devpur', 40, true, false, 'u_officer', 'Priya Sharma', 'Officer', 'vikram.rao@karmasetu.gov.in'],
    ['u_meena', 'Meena Devi', 'worker1.demo', 'Worker', ['Rampur'], 'Rampur', 50, true, true, 'u_supervisor', 'Ravi Kumar', 'Supervisor', 'worker1.demo@karmasetu.gov.in'],
    ['u_suresh', 'Suresh Lal', 'worker2.demo', 'Worker', ['Rampur'], 'Rampur', 60, true, false, 'u_supervisor', 'Ravi Kumar', 'Supervisor', 'suresh.lal@karmasetu.gov.in'],
    ['u_anil', 'Anil Verma', 'worker3.demo', 'Worker', ['Sitapur'], 'Sitapur', 70, false, false, 'u_supervisor', 'Ravi Kumar', 'Supervisor', 'anil.verma@karmasetu.gov.in'],
    ['u_kavita', 'Kavita Singh', 'worker4.demo', 'Worker', ['Devpur'], 'Devpur', 80, true, false, 'u_vikram', 'Vikram Rao', 'Supervisor', 'kavita.singh@karmasetu.gov.in'],
    ['u_ram', 'Ram Prakash', 'worker5.demo', 'Worker', ['Sitapur'], 'Sitapur', 90, true, false, 'u_supervisor', 'Ravi Kumar', 'Supervisor', 'ram.prakash@karmasetu.gov.in'],
  ];

  const users = userDefs.map(([id, name, username, role, villages, scopeLabel, sortOrder, isActive, isDemo, reportsTo, reportsToName, reportsToRole, email], idx) => ({
    id,
    name,
    username,
    usernameLower: username.toLowerCase(),
    employeeId: username,
    passwordHash: passwordHash(username, DEMO_PASSWORD),
    role,
    villages,
    scopeLabel,
    reportsTo: reportsTo || null,
    reportsToName: reportsToName || null,
    reportsToRole: reportsToRole || null,
    email: email || `${username}@karmasetu.gov.in`,
    photo: '',
    avatarUrl: '',
    phone: ['+919876543210', '+919876543211', '+919876543212', '+919876543213', '+919876543214', '+919876543215', '+919876543216', '+919876543217', '+919876543218'][idx] || '',
    language: 'en',
    schemeIds: ['sch-vbgramg', 'sch-jjm', 'sch-sbmg'],
    isActive,
    mustChangePassword: false,
    failedAttempts: 0,
    lockUntil: id === 'u_suresh' ? DEFAULT_ANCHOR_MS + 20 * DAY : 0,
    listSortOrder: sortOrder,
    createdAt: fixedLocal(2026, 11, 1, 9, 0 + idx * 7),
    lastLoginAt: isActive ? fixedLocal(2026, 12, 21, 16, 0) : null,
    seedUser: true,
    isDemo,
  }));
  for (const u of users) await db.put('users', u);

  // 4. Tasks — 16 tasks across all 8 stages (Draft + 7 lifecycle nodes incl. Correction loop).
  const photoIndex = new Map(); // url -> photoId
  const photosStoreCache = [];

  const storePhotoSet = (kind, count, seedOffset = 0) => {
    const ids = [];
    for (let i = 0; i < count; i += 1) {
      const variant = seedOffset + i;
      const key = `${kind}:${variant}`;
      const url = makeSampleDataUrl(kind, variant);
      if (!photoIndex.has(key)) {
        const pid = `ph_${kind}_${variant}`;
        photoIndex.set(key, pid);
        photosStoreCache.push({
          id: pid,
          name: `sample-${kind}-${variant + 1}.png`,
          type: 'image/png',
          size: Math.round((url.length * 3) / 4),
          dataUrl: url,
          isSample: true,
        });
      }
      ids.push(photoIndex.get(key));
    }
    return ids;
  };

  const tasks = [];
  const evidence = [];
  const issues = [];
  const cas = [];
  const escalations = [];
  const auditSpecs = [];
  let photoSeedCounter = 10;

  const addTaskAudit = (task, spec) => {
    auditSpecs.push({
      action: spec.action,
      label: spec.label,
      entityType: 'Task',
      entityId: task.id,
      actorId: spec.actorId ?? null,
      actorName: spec.actorName || 'Priya Sharma',
      timestamp: spec.at,
      payload: { taskId: task.id, taskCode: task.code, ...(spec.extra || {}) },
      _sort: spec.at,
      _order: auditSpecs.length,
    });
  };

  const addEvidenceRecord = (task, { kind, count, status, round, remark, at, byId, byName, isSample = true }) => {
    const photoIds = storePhotoSet(kind, count, photoSeedCounter++);
    const batchId = `batch_${task.code}_${round}_${Math.round(new Date(at).getTime() / 60000)}`;
    const ids = [];
    for (let i = 0; i < count; i += 1) {
      const id = `ev_${task.code.toLowerCase()}_${round}_${i}_${Math.floor(new Date(at).getTime() / 1000)}`;
      ids.push(id);
      evidence.push({
        id,
        taskId: task.id,
        taskCode: task.code,
        batchId,
        photoId: photoIds[i],
        photoIds: [photoIds[i]],
        name: `photo-${i + 1}.png`,
        type: 'image/png',
        size: 0,
        remark: i === 0 ? remark : remark,
        location: {
          lat: task.latitude,
          lng: task.longitude,
          accuracyM: 18,
          label: 'Device-reported',
        },
        geoSource: 'device-reported',
        locationLabel: 'Device-reported',
        capturedAt: at,
        createdAt: at,
        submittedById: byId,
        submittedByName: byName,
        status,
        round,
        isSample,
      });
    }
    return ids;
  };

  const baseTask = ({
    id,
    code,
    title,
    description,
    landmark,
    schemeId,
    wf,
    stage,
    village,
    workerId,
    supervisorId = 'u_supervisor',
    priority,
    dueDate,
    progress = 0,
    createdAt,
    lat = 26.8467,
    lng = 80.9462,
    refKind = 'road-before',
  }) => {
    const scheme = schemes.find((s) => s.id === schemeId);
    const workerRecord = users.find((u) => u.id === workerId);
    const workerName = workerRecord?.name || null;
    const chainSupervisor = users.find((u) => u.id === workerRecord?.reportsTo || u.username === workerRecord?.reportsTo);
    const resolvedSupervisorId = chainSupervisor?.id || supervisorId;
    const created = createdAt || isoAt(-8 * HOUR);
    const t = {
      id,
      code,
      title,
      description,
      landmark: landmark || `${village} village site`,
      schemeId,
      schemeCode: scheme.code,
      schemeName: scheme.name,
      simulatedScheme: Boolean(scheme.simulated),
      workflowId: wf.id,
      workflowVersion: wf.version,
      workflowName: wf.name,
      workflowSnapshot: clone(wf),
      evidenceRules: clone(wf.evidenceRules),
      checklistItems: [...wf.reviewChecklist],
      stage,
      status: stage,
      stageLabel: stage === 'in_progress' ? 'In progress' : stage === 'submitted' ? 'Submitted' : stage[0].toUpperCase() + stage.slice(1),
      workerId,
      supervisorId: resolvedSupervisorId,
      officerId: chainSupervisor?.reportsTo || 'u_officer',
      createdById: chainSupervisor?.reportsTo || 'u_officer',
      createdByName: 'Priya Sharma',
      village,
      priority,
      dueDate,
      stageDueAt: dueDate,
      latitude: lat,
      longitude: lng,
      progress,
      referencePhotoUrl: makeSampleDataUrl(refKind, 1),
      createdAt: created,
      updatedAt: created,
      assignedAt: workerId && stage !== 'draft' ? created : null,
      startedAt: ['in_progress', 'submitted', 'review', 'correction', 'verification', 'closed'].includes(stage) ? created : null,
      stageEnteredAt: created,
      submittedAt: null,
      isEscalated: false,
      escalatedAt: null,
      slaBreaches: 0,
      evidenceApproved: false,
      verificationPassed: false,
      activeIssueId: null,
      lastRejection: null,
      lastSubmittedById: null,
      lastSubmittedByName: null,
      closedAt: null,
      closedById: null,
      closedByName: null,
      closingRemark: null,
      closure: null,
      reviewNote: '',
    };
    tasks.push(t);

    if (stage !== 'draft') {
      addTaskAudit(t, {
        action: 'task.assigned',
        label: workerId ? 'Created and assigned task' : 'Task created',
        actorId: 'u_officer',
        actorName: 'Priya Sharma',
        at: created,
      });
    } else {
      addTaskAudit(t, {
        action: 'task.draft',
        label: 'Created task draft',
        actorId: 'u_officer',
        actorName: 'Priya Sharma',
        at: created,
      });
    }
    if (t.startedAt) {
      addTaskAudit(t, {
        action: 'task.started',
        label: 'Started task',
        actorId: workerId,
        actorName: workerName || 'Worker',
        at: t.startedAt,
      });
    }
    void refKind;
    return t;
  };

  // KS-1042: ready for the full demo (In progress, Meena Devi, VB-G RAM G v3 pinned).
  const ks1042 = baseTask({
    id: 'task_ks1042',
    code: 'KS-1042',
    title: 'Road repair, 200 m',
    description: 'Fill potholes and compact surface from school gate to panchayat office.',
    landmark: 'School gate to panchayat office',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'in_progress',
    village: 'Rampur',
    workerId: 'u_meena',
    priority: 'High',
    dueDate: fixedLocal(2027, 1, 5, 18, 0),
    progress: 60,
    createdAt: fixedLocal(2026, 12, 22, 10, 0),
    refKind: 'road-before',
  });
  ks1042.startedAt = fixedLocal(2026, 12, 22, 10, 20);
  ks1042.stageDueAt = fixedLocal(2027, 1, 5, 18, 0);

  const ks1047 = baseTask({
    id: 'task_ks1047',
    code: 'KS-1047',
    title: 'Clear side drain',
    description: 'Remove silt and vegetation along the side drain near Ward 2.',
    landmark: 'Ward 2 side drain',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'assigned',
    village: 'Rampur',
    workerId: 'u_meena',
    priority: 'Medium',
    dueDate: fixedLocal(2026, 12, 29, 18, 0),
    progress: 0,
    createdAt: isoAt(-20 * HOUR),
    refKind: 'drain-clean',
  });
  ks1047.startedAt = null;

  const ks1031 = baseTask({
    id: 'task_ks1031',
    code: 'KS-1031',
    title: 'Fix broken edge',
    description: 'Repair broken road shoulder edge near the culvert bend.',
    landmark: 'Culvert bend',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'correction',
    village: 'Rampur',
    workerId: 'u_meena',
    priority: 'High',
    dueDate: isoAt(18 * HOUR),
    progress: 40,
    createdAt: isoAt(-96 * HOUR),
    refKind: 'road-before',
  });
  ks1031.submittedAt = isoAt(-60 * HOUR);
  ks1031.stageDueAt = isoAt(18 * HOUR);
  ks1031.lastRejection = {
    reason: '20 m near the culvert is unfinished.',
    byName: 'Ravi Kumar',
    byId: 'u_supervisor',
    at: isoAt(-54 * HOUR),
  };
  const ks1031BeforeIds = addEvidenceRecord(ks1031, {
    kind: 'road-before',
    count: 2,
    status: 'rejected',
    round: 'initial',
    remark: 'Potholes filled and compacted.',
    at: isoAt(-60 * HOUR),
    byId: 'u_meena',
    byName: 'Meena Devi',
  });
  const iss201 = {
    id: 'iss_seed_201',
    reference: 'ISS-201',
    type: 'issue',
    category: 'Incomplete work',
    severity: 'High',
    status: 'open',
    title: 'Incomplete work',
    reason: '20 m near the culvert is unfinished.',
    description: '20 m near the culvert is unfinished.',
    instruction: 'Finish the last 20 m and send 2 new photos.',
    taskId: ks1031.id,
    taskCode: ks1031.code,
    taskTitle: ks1031.title,
    village: ks1031.village,
    raisedById: 'u_supervisor',
    raisedByName: 'Ravi Kumar',
    assigneeId: 'u_meena',
    assigneeName: 'Meena Devi',
    correctionHours: 72,
    slaDueAt: isoAt(18 * HOUR),
    isEscalated: false,
    beforeEvidenceIds: ks1031BeforeIds,
    createdAt: isoAt(-54 * HOUR),
    updatedAt: isoAt(-54 * HOUR),
    resolvedAt: null,
    history: [],
  };
  pushHistory(iss201, { title: 'Issue created', actorName: 'Ravi Kumar', at: isoAt(-54 * HOUR) });
  pushHistory(iss201, { title: 'Correction assigned to Meena Devi', context: '72 h limit', at: isoAt(-53.98 * HOUR) });
  pushHistory(iss201, { title: 'Worker notified', actorName: 'System', at: isoAt(-53.9 * HOUR) });
  issues.push(iss201);

  const ca80 = {
    id: 'ca_seed_80',
    code: 'CA-80',
    issueId: iss201.id,
    issueReference: iss201.reference,
    taskId: ks1031.id,
    taskCode: ks1031.code,
    taskTitle: ks1031.title,
    village: ks1031.village,
    assigneeId: 'u_meena',
    assigneeName: 'Meena Devi',
    instruction: 'Finish the last 20 m and send 2 new photos.',
    status: 'assigned',
    deadlineAt: isoAt(18 * HOUR),
    createdAt: isoAt(-54 * HOUR),
    updatedAt: isoAt(-54 * HOUR),
    beforeEvidenceIds: ks1031BeforeIds,
    afterEvidenceIds: [],
    submittedBy: null,
    submittedAt: null,
    verifiedAt: null,
    round: 1,
  };
  cas.push(ca80);
  ks1031.activeIssueId = iss201.id;
  ks1031.activeCorrectiveActionId = ca80.id;
  addTaskAudit(ks1031, {
    action: 'task.submitted',
    label: 'Submitted evidence',
    actorId: 'u_meena',
    actorName: 'Meena Devi',
    at: isoAt(-60 * HOUR),
  });
  addTaskAudit(ks1031, {
    action: 'task.rejected',
    label: `Rejected; raised ${iss201.reference}`,
    actorId: 'u_supervisor',
    actorName: 'Ravi Kumar',
    at: isoAt(-54 * HOUR),
    extra: { issueId: iss201.id, issueReference: iss201.reference, reason: iss201.reason },
  });

  const ks1043 = baseTask({
    id: 'task_ks1043',
    code: 'KS-1043',
    title: 'Drain cleaning',
    description: 'Clean and desilt the branch drain along Sitapur main lane.',
    landmark: 'Branch drain',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'review',
    village: 'Sitapur',
    workerId: 'u_ram',
    priority: 'Medium',
    dueDate: isoAt(6 * HOUR),
    progress: 100,
    createdAt: isoAt(-80 * HOUR),
    refKind: 'drain-clean',
  });
  ks1043.submittedAt = isoAt(-2 * HOUR);
  ks1043.stageDueAt = isoAt(6 * HOUR);
  ks1043.stageEnteredAt = isoAt(-2 * HOUR);
  ks1043.lastSubmittedById = 'u_ram';
  ks1043.lastSubmittedByName = 'Ram Prakash';
  addEvidenceRecord(ks1043, {
    kind: 'drain-clean',
    count: 2,
    status: 'submitted',
    round: 'initial',
    remark: 'Drain cleared and compacted.',
    at: isoAt(-2 * HOUR),
    byId: 'u_ram',
    byName: 'Ram Prakash',
  });
  addTaskAudit(ks1043, {
    action: 'task.submitted',
    label: 'Submitted evidence',
    actorId: 'u_ram',
    actorName: 'Ram Prakash',
    at: isoAt(-2 * HOUR),
  });

  const ks1044 = baseTask({
    id: 'task_ks1044',
    code: 'KS-1044',
    title: 'Approach road patching',
    description: 'Patch approach stretch to the school building.',
    landmark: 'School approach',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'submitted',
    village: 'Devpur',
    workerId: 'u_kavita',
    priority: 'Medium',
    dueDate: isoAt(96 * HOUR),
    progress: 100,
    createdAt: isoAt(-50 * HOUR),
  });
  ks1044.submittedAt = isoAt(-5 * HOUR);
  ks1044.stageDueAt = isoAt(96 * HOUR);
  ks1044.lastSubmittedById = 'u_kavita';
  ks1044.lastSubmittedByName = 'Kavita Singh';
  addEvidenceRecord(ks1044, {
    kind: 'road-clean',
    count: 2,
    status: 'submitted',
    round: 'initial',
    remark: 'Approach patch compacted.',
    at: isoAt(-5 * HOUR),
    byId: 'u_kavita',
    byName: 'Kavita Singh',
  });
  addTaskAudit(ks1044, {
    action: 'task.submitted',
    label: 'Submitted evidence',
    actorId: 'u_kavita',
    actorName: 'Kavita Singh',
    at: isoAt(-5 * HOUR),
  });

  const ks1038 = baseTask({
    id: 'task_ks1038',
    code: 'KS-1038',
    title: 'Culvert work',
    description: 'Complete headwall concreting and apron work at the culvert crossing.',
    landmark: 'Village cross-drain',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'in_progress',
    village: 'Rampur',
    workerId: 'u_suresh',
    priority: 'High',
    dueDate: isoAt(-25 * HOUR),
    progress: 50,
    createdAt: isoAt(-5 * DAY),
    refKind: 'drain-clean',
  });
  ks1038.isEscalated = true;
  ks1038.escalatedAt = isoAt(-1 * HOUR);
  ks1038.slaBreaches = 1;
  ks1038.stageDueAt = isoAt(-25 * HOUR);
  escalations.push({
    id: 'esc_seed_1038',
    taskId: ks1038.id,
    issueId: null,
    entityType: 'task',
    reason: 'Work order time limit missed',
    dueAt: ks1038.stageDueAt,
    breachKey: `task:${ks1038.id}:${new Date(ks1038.stageDueAt).getTime()}`,
    escalatedAt: isoAt(-1 * HOUR),
    targetRole: 'Officer',
    status: 'open',
  });
  addTaskAudit(ks1038, {
    action: 'sla.escalated',
    label: 'Escalated (SLA missed)',
    actorId: null,
    actorName: 'System',
    at: isoAt(-1 * HOUR),
    extra: { targetRole: 'Officer' },
  });

  const ks1051 = baseTask({
    id: 'task_ks1051',
    code: 'KS-1051',
    title: 'Tap stand (JJM sim.)',
    description: 'Construct and level new tap stand platform in Devpur hamlet.',
    landmark: 'Devpur hamlet',
    schemeId: 'sch-jjm',
    wf: wfJjm,
    stage: 'in_progress',
    village: 'Devpur',
    workerId: 'u_kavita',
    priority: 'Low',
    dueDate: isoAt(5 * DAY),
    progress: 35,
    createdAt: isoAt(-24 * HOUR),
    refKind: 'tap',
  });
  ks1051.stageDueAt = isoAt(5 * DAY);

  const ks1054 = baseTask({
    id: 'task_ks1054',
    code: 'KS-1054',
    title: 'Internal road repair',
    description: 'Resurface shoulder section near Sitapur market turn.',
    landmark: 'Market turn',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'verification',
    village: 'Sitapur',
    workerId: 'u_ram',
    priority: 'High',
    dueDate: isoAt(30 * HOUR),
    progress: 90,
    createdAt: isoAt(-5 * DAY),
  });
  ks1054.submittedAt = isoAt(-70 * HOUR);
  ks1054.stageDueAt = isoAt(30 * HOUR);
  ks1054.lastSubmittedById = 'u_ram';
  ks1054.lastSubmittedByName = 'Ram Prakash';
  const before1054 = addEvidenceRecord(ks1054, {
    kind: 'road-before',
    count: 2,
    status: 'rejected',
    round: 'initial',
    remark: 'Shoulder repaired and levelled.',
    at: isoAt(-70 * HOUR),
    byId: 'u_ram',
    byName: 'Ram Prakash',
  });
  const after1054 = addEvidenceRecord(ks1054, {
    kind: 'road-clean',
    count: 2,
    status: 'submitted',
    round: 'correction',
    remark: 'Shoulder compacted and finished along full stretch.',
    at: isoAt(-2 * HOUR),
    byId: 'u_ram',
    byName: 'Ram Prakash',
  });
  const iss202 = {
    id: 'iss_seed_202',
    reference: 'ISS-202',
    type: 'issue',
    category: 'Incomplete work',
    severity: 'High',
    status: 'verification',
    title: 'Incomplete work',
    reason: '20 m near the culvert is unfinished.',
    description: 'Shoulder compaction was incomplete.',
    instruction: 'Compact shoulder edge and upload 2 photos.',
    taskId: ks1054.id,
    taskCode: ks1054.code,
    taskTitle: ks1054.title,
    village: ks1054.village,
    raisedById: 'u_supervisor',
    raisedByName: 'Ravi Kumar',
    assigneeId: 'u_ram',
    assigneeName: 'Ram Prakash',
    correctionHours: 72,
    slaDueAt: isoAt(30 * HOUR),
    isEscalated: false,
    beforeEvidenceIds: before1054,
    createdAt: isoAt(-72 * HOUR),
    updatedAt: isoAt(-2 * HOUR),
    resolvedAt: null,
    history: [],
  };
  pushHistory(iss202, { title: 'Issue created', actorName: 'Ravi Kumar', context: '', at: isoAt(-72 * HOUR) });
  pushHistory(iss202, { title: 'Correction assigned to Ram Prakash', context: '72 h limit', at: isoAt(-71.95 * HOUR) });
  pushHistory(iss202, { title: 'Corrective evidence submitted', actorName: 'Ram Prakash', at: isoAt(-2 * HOUR) });
  issues.push(iss202);

  const ca75 = {
    id: 'ca_seed_75',
    code: 'CA-75',
    issueId: iss202.id,
    issueReference: iss202.reference,
    taskId: ks1054.id,
    taskCode: ks1054.code,
    taskTitle: ks1054.title,
    village: ks1054.village,
    assigneeId: 'u_ram',
    assigneeName: 'Ram Prakash',
    instruction: 'Compact shoulder edge and upload 2 photos.',
    status: 'submitted',
    deadlineAt: isoAt(30 * HOUR),
    createdAt: isoAt(-72 * HOUR),
    updatedAt: isoAt(-2 * HOUR),
    beforeEvidenceIds: before1054,
    afterEvidenceIds: after1054,
    submittedBy: 'u_ram',
    submittedByName: 'Ram Prakash',
    submittedAt: isoAt(-2 * HOUR),
    verifiedAt: null,
    round: 1,
  };
  cas.push(ca75);
  ks1054.activeIssueId = iss202.id;
  ks1054.activeCorrectiveActionId = ca75.id;
  ks1054.reviewedByName = 'Ravi Kumar';
  addTaskAudit(ks1054, {
    action: 'task.submitted',
    label: 'Submitted evidence',
    actorId: 'u_ram',
    actorName: 'Ram Prakash',
    at: isoAt(-70 * HOUR),
  });
  addTaskAudit(ks1054, {
    action: 'task.rejected',
    label: `Rejected; raised ${iss202.reference}`,
    actorId: 'u_supervisor',
    actorName: 'Ravi Kumar',
    at: isoAt(-72 * HOUR),
    extra: { issueId: iss202.id, issueReference: iss202.reference },
  });
  addTaskAudit(ks1054, {
    action: 'task.correction_submitted',
    label: 'Submitted correction evidence',
    actorId: 'u_ram',
    actorName: 'Ram Prakash',
    at: isoAt(-2 * HOUR),
  });

  const ks1055 = baseTask({
    id: 'task_ks1055',
    code: 'KS-1055',
    title: 'Pond bund strengthening',
    description: 'Strengthen and level pond embankment along north bund.',
    landmark: 'North bund',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'draft',
    village: 'Devpur',
    workerId: null,
    supervisorId: null,
    priority: 'Medium',
    dueDate: fixedLocal(2027, 1, 8, 18, 0),
    progress: 0,
    createdAt: isoAt(-6 * HOUR),
  });
  ks1055.stageDueAt = null;

  const ks1056 = baseTask({
    id: 'task_ks1056',
    code: 'KS-1056',
    title: 'Soak pit cover slab',
    description: 'Cast and place cover slab on sanitation soak pit.',
    landmark: 'Ward 4',
    schemeId: 'sch-sbmg',
    wf: wfSbm,
    stage: 'assigned',
    village: 'Sitapur',
    workerId: 'u_ram',
    priority: 'Low',
    dueDate: isoAt(3 * DAY),
    progress: 0,
    createdAt: isoAt(-10 * HOUR),
    refKind: 'soakpit',
  });
  ks1056.startedAt = null;
  ks1056.stageDueAt = isoAt(3 * DAY);

  const ks1057 = baseTask({
    id: 'task_ks1057',
    code: 'KS-1057',
    title: 'Handpump apron repair',
    description: 'Repair broken cement concrete apron around handpump.',
    landmark: 'Handpump Ward 1',
    schemeId: 'sch-jjm',
    wf: wfJjm,
    stage: 'assigned',
    village: 'Rampur',
    workerId: 'u_meena',
    priority: 'Medium',
    dueDate: isoAt(8 * DAY),
    progress: 0,
    createdAt: isoAt(-12 * HOUR),
    refKind: 'tap',
  });
  ks1057.startedAt = null;
  ks1057.stageDueAt = isoAt(8 * DAY);

  const ks1029 = baseTask({
    id: 'task_ks1029',
    code: 'KS-1029',
    title: 'Soak pit (SBM-G sim.)',
    description: 'Reconstruct soak pit masonry and refill filter media.',
    landmark: 'Devpur gram sabha site',
    schemeId: 'sch-sbmg',
    wf: wfSbm,
    stage: 'closed',
    village: 'Devpur',
    workerId: 'u_meena',
    priority: 'Low',
    dueDate: fixedLocal(2026, 12, 24, 18, 0),
    progress: 100,
    createdAt: fixedLocal(2026, 12, 15, 10, 0),
    refKind: 'soakpit',
  });
  const ks1029ClosedAt = fixedLocal(2026, 12, 20, 11, 5);
  ks1029.closedAt = ks1029ClosedAt;
  ks1029.closedById = 'u_officer';
  ks1029.closedByName = 'Priya Sharma';
  ks1029.evidenceApproved = true;
  ks1029.verificationPassed = true;
  ks1029.closingRemark = 'Work completed and verified.';
  const ev1029 = addEvidenceRecord(ks1029, {
    kind: 'soakpit',
    count: 2,
    status: 'approved',
    round: 'initial',
    remark: 'Soak pit constructed and covered with filter media.',
    at: fixedLocal(2026, 12, 19, 14, 0),
    byId: 'u_meena',
    byName: 'Meena Devi',
  });
  void ev1029;
  ks1029.submittedAt = fixedLocal(2026, 12, 19, 14, 0);
  ks1029.stageDueAt = null;
  ks1029.closure = {
    closedAt: ks1029ClosedAt,
    closedByName: 'Priya Sharma',
    closingRemark: 'Work completed and verified.',
    assignedToClosedMs: new Date(ks1029ClosedAt).getTime() - new Date(ks1029.createdAt).getTime(),
    evidenceCount: 2,
    rounds: 1,
    issuesCount: 0,
    slaBreaches: 0,
    verifiedCorrection: false,
  };
  addTaskAudit(ks1029, {
    action: 'task.submitted',
    label: 'Submitted evidence',
    actorId: 'u_meena',
    actorName: 'Meena Devi',
    at: fixedLocal(2026, 12, 19, 14, 0),
  });
  addTaskAudit(ks1029, {
    action: 'task.approved',
    label: 'Evidence approved',
    actorId: 'u_supervisor',
    actorName: 'Ravi Kumar',
    at: fixedLocal(2026, 12, 20, 9, 30),
  });
  addTaskAudit(ks1029, {
    action: 'task.closed',
    label: 'Closed task',
    actorId: 'u_officer',
    actorName: 'Priya Sharma',
    at: ks1029ClosedAt,
  });

  const ks1028 = baseTask({
    id: 'task_ks1028',
    code: 'KS-1028',
    title: 'Community soak pit',
    description: 'Build community soak pit next to public washing place.',
    landmark: 'Sitapur common land',
    schemeId: 'sch-sbmg',
    wf: wfSbm,
    stage: 'closed',
    village: 'Sitapur',
    workerId: 'u_ram',
    priority: 'Medium',
    dueDate: fixedLocal(2026, 12, 21, 18, 0),
    progress: 100,
    createdAt: fixedLocal(2026, 12, 14, 9, 30),
    refKind: 'soakpit',
  });
  const ks1028ClosedAt = fixedLocal(2026, 12, 19, 16, 20);
  ks1028.closedAt = ks1028ClosedAt;
  ks1028.closedById = 'u_officer';
  ks1028.closedByName = 'Priya Sharma';
  ks1028.evidenceApproved = true;
  ks1028.verificationPassed = true;
  ks1028.closingRemark = 'Work completed and verified.';
  addEvidenceRecord(ks1028, {
    kind: 'soakpit',
    count: 2,
    status: 'approved',
    round: 'initial',
    remark: 'Soak pit completed.',
    at: fixedLocal(2026, 12, 19, 10, 0),
    byId: 'u_ram',
    byName: 'Ram Prakash',
  });
  ks1028.submittedAt = fixedLocal(2026, 12, 19, 10, 0);
  ks1028.stageDueAt = null;
  ks1028.closure = {
    closedAt: ks1028ClosedAt,
    closedByName: 'Priya Sharma',
    closingRemark: 'Work completed and verified.',
    assignedToClosedMs: new Date(ks1028ClosedAt).getTime() - new Date(ks1028.createdAt).getTime(),
    evidenceCount: 2,
    rounds: 1,
    issuesCount: 0,
    slaBreaches: 0,
    verifiedCorrection: false,
  };
  addTaskAudit(ks1028, {
    action: 'task.submitted',
    label: 'Submitted evidence',
    actorId: 'u_ram',
    actorName: 'Ram Prakash',
    at: fixedLocal(2026, 12, 19, 10, 0),
  });
  addTaskAudit(ks1028, {
    action: 'task.closed',
    label: 'Closed task',
    actorId: 'u_officer',
    actorName: 'Priya Sharma',
    at: ks1028ClosedAt,
  });

  const ks1040 = baseTask({
    id: 'task_ks1040',
    code: 'KS-1040',
    title: 'Culvert wing wall',
    description: 'Repair wing wall pointing and apron joints.',
    landmark: 'Sitapur crossing',
    schemeId: 'sch-vbgramg',
    wf: wfVbV3,
    stage: 'review',
    village: 'Sitapur',
    workerId: 'u_ram',
    priority: 'High',
    dueDate: isoAt(20 * HOUR),
    progress: 100,
    createdAt: isoAt(-60 * HOUR),
  });
  ks1040.submittedAt = isoAt(-3 * HOUR);
  ks1040.stageDueAt = isoAt(20 * HOUR);
  ks1040.lastSubmittedById = 'u_ram';
  ks1040.lastSubmittedByName = 'Ram Prakash';
  addEvidenceRecord(ks1040, {
    kind: 'drain-clean',
    count: 2,
    status: 'submitted',
    round: 'initial',
    remark: 'Culvert wing wall joints repaired and pointed.',
    at: isoAt(-3 * HOUR),
    byId: 'u_ram',
    byName: 'Ram Prakash',
  });
  addTaskAudit(ks1040, {
    action: 'task.submitted',
    label: 'Submitted evidence',
    actorId: 'u_ram',
    actorName: 'Ram Prakash',
    at: isoAt(-3 * HOUR),
  });

  const ks1048 = baseTask({
    id: 'task_ks1048',
    code: 'KS-1048',
    title: 'Pipeline leak repair',
    description: 'Isolate and replace leaking branch joint near Sitapur crossing.',
    landmark: 'Sitapur crossing',
    schemeId: 'sch-jjm',
    wf: wfJjm,
    stage: 'in_progress',
    village: 'Sitapur',
    workerId: 'u_ram',
    priority: 'Medium',
    dueDate: isoAt(4 * DAY),
    progress: 45,
    createdAt: isoAt(-18 * HOUR),
    refKind: 'tap',
  });
  ks1048.stageDueAt = isoAt(4 * DAY);

  const ks1059 = baseTask({
    id: 'task_ks1059',
    code: 'KS-1059',
    title: 'Tank inlet cleaning',
    description: 'Clean storage tank inlet screen and flush sediment.',
    landmark: 'Village tank',
    schemeId: 'sch-jjm',
    wf: wfJjm,
    stage: 'assigned',
    village: 'Devpur',
    workerId: 'u_kavita',
    priority: 'Medium',
    dueDate: isoAt(6 * DAY),
    progress: 0,
    createdAt: isoAt(-8 * HOUR),
    refKind: 'tap',
  });
  ks1059.startedAt = null;
  ks1059.stageDueAt = isoAt(6 * DAY);

  for (const t of tasks) await db.put('tasks', t);
  for (const ev of evidence) await db.put('evidence', ev);
  for (const item of issues) await db.put('issues', item);
  for (const ca of cas) await db.put('correctiveActions', ca);
  for (const esc of escalations) await db.put('escalations', esc);

  // Also persist generic sample photo objects & reference photos into IndexedDB `photos` store.
  const genericSamples = [
    ...makeSamplePhotoObjects('road-clean', 4, 100),
    ...makeSamplePhotoObjects('road-before', 4, 110),
  ];
  for (const p of photosStoreCache) await db.put('photos', p);
  for (const p of genericSamples) await db.put('photos', p);

  // 5. Seeded grievance with reference number GR-101.
  const grievance = {
    id: 'grv_seed_101',
    reference: 'GR-101',
    type: 'grievance',
    category: 'Material shortage',
    severity: 'Medium',
    status: 'open',
    title: 'Material shortage',
    reason: 'Gravel delivery delayed at Devpur ward site.',
    description: 'Gravel delivery delayed at Devpur ward site.',
    instruction: '',
    taskId: ks1057.id,
    taskCode: ks1057.code,
    taskTitle: ks1057.title,
    village: ks1057.village,
    raisedById: 'u_meena',
    raisedByName: 'Meena Devi',
    assigneeId: 'u_officer',
    assigneeName: 'Priya Sharma',
    slaDueAt: isoAt(96 * HOUR),
    isEscalated: false,
    createdAt: isoAt(-30 * HOUR),
    updatedAt: isoAt(-30 * HOUR),
    resolvedAt: null,
    history: [
      {
        id: 'hist_grv1',
        title: 'Grievance registered',
        actorName: 'Kavita Singh',
        at: isoAt(-30 * HOUR),
        meta: `Kavita Singh · ${formatDateTime(isoAt(-30 * HOUR))}`,
      },
    ],
  };
  await db.put('issues', grievance);

  // 6. Global audit entries + chronological hashing of all seeded audit specs.
  auditSpecs.push({
    action: 'workflow.published',
    label: 'Workflow v3 published',
    entityType: 'Workflow',
    entityId: 'wf-vb-v3',
    actorId: 'u_admin',
    actorName: 'Admin',
    timestamp: isoAt(-2 * HOUR + 12 * 60000),
    payload: { workflowId: 'wf-vb-v3', scheme: 'VB-G RAM G', version: 3 },
    _sort: isoAt(-2 * HOUR + 12 * 60000),
    _order: auditSpecs.length,
  });
  auditSpecs.push({
    action: 'user.activated',
    label: 'User worker5.demo activated',
    entityType: 'User',
    entityId: 'u_ram',
    actorId: 'u_admin',
    actorName: 'Admin',
    timestamp: isoAt(-2.33 * HOUR),
    payload: {},
    _sort: isoAt(-2.33 * HOUR),
    _order: auditSpecs.length,
  });
  auditSpecs.push({
    action: 'auth.lock',
    label: 'User Suresh Lal locked after failed logins',
    entityType: 'User',
    entityId: 'u_suresh',
    actorId: null,
    actorName: 'System',
    timestamp: isoAt(-4 * HOUR),
    payload: {},
    _sort: isoAt(-4 * HOUR),
    _order: auditSpecs.length,
  });

  auditSpecs.sort((a, b) => (a.timestamp || a._sort).localeCompare(b.timestamp || b._sort) || a._order - b._order);
  for (const spec of auditSpecs) {
    await appendAuditInternal({
      action: spec.action,
      label: spec.label,
      entityType: spec.entityType,
      entityId: spec.entityId,
      actorId: spec.actorId,
      actorName: spec.actorName,
      timestamp: spec.timestamp || spec._sort,
      payload: spec.payload || {},
    });
  }

  // 7. Seed notifications (3 unread per demo role on first login, with real links via kind/taskCode).
  const seedNotifs = [
    // Officer Priya — 3 unread
    ['u_officer', 'KS-1038 escalated', 'KS-1038 Culvert work missed its SLA and was escalated', 'Task', 'KS-1038', '', 'sla.escalated', 0.1],
    ['u_officer', 'KS-1043 submitted for review', 'Drain cleaning is ready for supervisor review', 'Task', 'KS-1043', '', 'review', 6],
    ['u_officer', 'GR-101 registered', 'Material shortage · linked to KS-1057', 'Issue', '', 'GR-101', 'grievance', 30],
    ['u_officer', 'KS-1029 closed', 'Soak pit closed after verified evidence', 'Task', 'KS-1029', '', 'task.closed', 26],
    // Admin — 3 unread
    ['u_admin', 'Workflow v3 published', 'Village road v3 is now live for new tasks', 'Workflow', '', '', 'workflow', 2],
    ['u_admin', 'User worker5.demo activated', 'Account worker5.demo is active', 'User', '', '', 'user', 3],
    ['u_admin', 'KS-1038 escalated', 'Culvert work missed its SLA', 'Task', 'KS-1038', '', 'sla.escalated', 1],
    // Supervisor Ravi — 3 unread
    ['u_supervisor', 'KS-1043 submitted for review', 'Drain cleaning · submitted evidence ready', 'Task', 'KS-1043', '', 'review', 2],
    ['u_supervisor', 'KS-1040 submitted for review', 'Culvert wing wall · submitted evidence ready', 'Task', 'KS-1040', '', 'review', 3],
    ['u_supervisor', 'KS-1044 submitted for review', 'Approach road patching · awaiting review', 'Task', 'KS-1044', '', 'review', 5],
    ['u_supervisor', 'CA-75 submitted for verification', 'Ram Prakash submitted correction evidence', 'Task', 'KS-1054', 'ISS-202', 'correction', 2.2],
    // Worker Meena — 3 unread
    ['u_meena', 'Correction requested on KS-1031', 'Ravi Kumar: 20 m near the culvert is unfinished.', 'Issue', 'KS-1031', 'ISS-201', 'issue', 54],
    ['u_meena', 'KS-1047 assigned', 'Clear side drain assigned to you', 'Task', 'KS-1047', '', 'task.assigned', 20],
    ['u_meena', 'KS-1029 closed', 'Your task KS-1029 was closed', 'Task', 'KS-1029', '', 'task.closed', 48],
  ];
  for (let i = 0; i < seedNotifs.length; i += 1) {
    const [uidVal, title, message, entityType, taskCode, issueReference, kind, hoursAgo] = seedNotifs[i];
    await sendNotifications(db, {
      recipientIds: [uidVal],
      title,
      message,
      entityType,
      entityId: taskCode || issueReference || '',
      taskId: taskCode ? tasks.find((t) => t.code === taskCode)?.id || '' : '',
      taskCode,
      issueReference,
      kind,
      type: kind === 'sla.escalated' || kind === 'issue' ? 'warning' : 'info',
      createdAt: isoAt(-hoursAgo * HOUR),
      timestamp: isoAt(-hoursAgo * HOUR),
    });
  }

  // Meta counters & clock & flags.
  await db.put('meta', {
    key: 'counters',
    task: 1060,
    issue: 206,
    grievance: 101,
    ca: 87,
  });
  await db.put('meta', {
    key: 'clock',
    baseMs: DEFAULT_ANCHOR_MS,
    offsetMs: 0,
  });
  await db.put('meta', { key: 'flags', demoOffline: false, failNextUpload: false });
  await db.put('meta', { key: 'processedSubmissions', map: {} });
}
