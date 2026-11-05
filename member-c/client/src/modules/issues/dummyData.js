/**
 * Static demo data for the Phase II screens.
 * Every screen labels itself "Coming in Phase II"; when the seeded
 * /api/issues rows exist the UI shows those instead, with no layout change.
 */
export const LIFECYCLE_STEPS = [
  { key: 'assignment', label: 'Assignment' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'validation', label: 'Validation' },
  { key: 'issue', label: 'Issue' },
  { key: 'escalation', label: 'Escalation' },
  { key: 'corrective_action', label: 'Corrective action' },
  { key: 'verification', label: 'Verification' },
  { key: 'closure', label: 'Closure' },
];

export const DUMMY_ISSUES = [
  {
    _id: 'dummy-1',
    type: 'validation_failed',
    severity: 'high',
    status: 'open',
    description:
      'Soak pit photo shows an incomplete twin-chamber layout; the second chamber is missing from the evidence frame.',
    createdAt: '2026-10-28T09:40:00.000Z',
    raisedBy: { name: 'R. Kulkarni', role: 'Officer' },
    routedTo: { name: 'S. Gowda', role: 'Officer' },
    slaDueAt: '2026-10-30T09:40:00.000Z',
    task: {
      title: 'Verify soak pit construction — Ward 4',
      worksite: { name: 'Keregodu GP, Ward 4' },
      jurisdiction: { district: 'Mandya', block: 'Keregodu', gramPanchayat: 'Keregodu' },
      scheme: { code: 'SBMG', name: 'Swachh Bharat Mission (Gramin)' },
      assignedTo: { name: 'L. Manjula' },
    },
  },
  {
    _id: 'dummy-2',
    type: 'grievance',
    severity: 'critical',
    status: 'escalated',
    description:
      'Household reports that the piped water connection marked complete has no functional tap stand.',
    createdAt: '2026-10-25T06:15:00.000Z',
    raisedBy: { name: 'T. Naik', role: 'Supervisor' },
    routedTo: { name: 'Block Officer, Mysuru', role: 'Officer' },
    slaDueAt: '2026-10-27T06:15:00.000Z',
    task: {
      title: 'Tap stand functionality check — Hosahalli',
      worksite: { name: 'Hosahalli hamlet' },
      jurisdiction: { district: 'Mysuru', block: 'Heggadadevanakote', gramPanchayat: 'Hosahalli' },
      scheme: { code: 'JJM', name: 'Jal Jeevan Mission' },
      assignedTo: { name: 'K. Devaraju' },
    },
  },
  {
    _id: 'dummy-3',
    type: 'sla_breach',
    severity: 'medium',
    status: 'corrective_action',
    description:
      'Evidence was submitted 31 hours after the 72-hour SLA window; supervisor has been asked to re-confirm site status.',
    createdAt: '2026-10-20T11:05:00.000Z',
    raisedBy: { name: 'System rule: evidence_overdue', role: 'Admin' },
    routedTo: { name: 'S. Gowda', role: 'Officer' },
    slaDueAt: '2026-10-24T11:05:00.000Z',
    task: {
      title: 'Check farm pond recharge structure',
      worksite: { name: 'Chikkaballi survey 42/3' },
      jurisdiction: { district: 'Ramanagara', block: 'Ramanagara', gramPanchayat: 'Chikkaballi' },
      scheme: { code: 'VBGRAMG', name: 'VB-G RAM G' },
      assignedTo: { name: 'L. Manjula' },
    },
  },
  {
    _id: 'dummy-4',
    type: 'quality',
    severity: 'low',
    status: 'verification',
    description:
      'Corrective action (fresh geo-tagged photo with the chamber lid removed) is awaiting officer verification.',
    createdAt: '2026-10-18T14:20:00.000Z',
    raisedBy: { name: 'R. Kulkarni', role: 'Officer' },
    routedTo: { name: 'S. Gowda', role: 'Officer' },
    slaDueAt: '2026-10-22T14:20:00.000Z',
    task: {
      title: 'Community soak pit — school compound',
      worksite: { name: 'Government School, Keregodu' },
      jurisdiction: { district: 'Mandya', block: 'Keregodu', gramPanchayat: 'Keregodu' },
      scheme: { code: 'SBMG', name: 'Swachh Bharat Mission (Gramin)' },
      assignedTo: { name: 'L. Manjula' },
    },
  },
];

/** Fallback chain entries so the static screens always have something to show. */
export const DUMMY_CORRECTIVE_ACTIONS = [
  {
    issueId: 'dummy-3',
    action: 'Supervisor re-visited the site and captured a new geo-tagged photo of the recharge structure.',
    evidenceLabel: 'VS-2026-0042.jpg · 12.7351, 77.2810',
    status: 'Submitted · awaiting verification',
    dueBy: '2026-11-02',
  },
  {
    issueId: 'dummy-4',
    action: 'Chamber lid opened and photographed as instructed; remark added by supervisor.',
    evidenceLabel: 'VS-2026-0038.jpg · 12.7288, 77.2643',
    status: 'Verified by officer',
    dueBy: 'Closed 2026-10-24',
  },
];

export const SEVERITY_TONE = {
  low: 'border-slate-200 bg-slate-50 text-slate-600',
  medium: 'border-amber-200 bg-amber-50 text-amber-700',
  high: 'border-orange-200 bg-orange-50 text-orange-700',
  critical: 'border-rose-200 bg-rose-50 text-rose-700',
};

export const ISSUE_STATUS_LABEL = {
  open: 'Open',
  escalated: 'Escalated',
  corrective_action: 'Corrective action',
  verification: 'Verification',
  closed: 'Closed',
};

/** Which lifecycle step each issue status maps onto, for the stepper. */
export const STATUS_TO_STEP = {
  open: 'issue',
  escalated: 'escalation',
  corrective_action: 'corrective_action',
  verification: 'verification',
  closed: 'closure',
};
