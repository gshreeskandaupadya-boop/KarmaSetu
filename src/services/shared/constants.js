export const ROLES = ['Admin', 'Officer', 'Supervisor', 'Worker'];

export const VILLAGES = ['Rampur', 'Sitapur', 'Devpur'];

export const BLOCK_LABEL = 'Block A';

export const LANDING_BY_ROLE = {
  Admin: '/admin/overview',
  Officer: '/officer',
  Supervisor: '/supervisor',
  Worker: '/worker',
};

export const LANDING_LABEL_BY_ROLE = {
  Admin: 'Overview',
  Officer: 'Dashboard',
  Supervisor: 'My queue',
  Worker: 'My tasks',
};

/** Canonical workflow chain from task brief: Draft → Assigned → In progress → Submitted → Review → Verification → Closed (plus Correction loop). */
export const STAGE_LABELS = {
  draft: 'Draft',
  assigned: 'Assigned',
  in_progress: 'In progress',
  submitted: 'Submitted',
  review: 'Review',
  correction: 'Correction',
  verification: 'Verification',
  closed: 'Closed',
};

/** Seven visual nodes matching design reference 10 / 13 / 14. */
export const STEPPER_LABELS = [
  'Assigned',
  'In progress',
  'Submitted',
  'Review',
  'Correction',
  'Verified',
  'Closed',
];

export const STAGE_POSITION = {
  draft: { completedThrough: 0, current: 0 },
  assigned: { completedThrough: 0, current: 1 },
  in_progress: { completedThrough: 1, current: 2 },
  submitted: { completedThrough: 2, current: 3 },
  review: { completedThrough: 3, current: 4 },
  correction: { completedThrough: 4, current: 5 },
  verification: { completedThrough: 5, current: 6 },
  closed: { completedThrough: 7, current: 7 },
};

export const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

export const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

export const ISSUE_CATEGORIES = [
  'Incomplete work',
  'Quality defect',
  'Surface compaction',
  'Location mismatch',
  'Safety concern',
  'Other',
];

export const GRIEVANCE_CATEGORIES = [
  'Site access',
  'Material shortage',
  'Safety concern',
  'Quality of work',
  'Measurement concern',
  'Other',
];

/** Numbered, unique demo usernames: worker1.demo, worker2.demo, ... (Admin is a single account). */
export function workerUsername(n) {
  return `worker${Number(n)}.demo`;
}

export function supervisorUsername(n) {
  return `supervisor${Number(n)}.demo`;
}

export function officerUsername(n) {
  return `officer${Number(n)}.demo`;
}

export const DEMO_USERNAME_BY_ROLE = {
  Admin: 'admin.demo',
  Officer: officerUsername(1),
  Supervisor: supervisorUsername(1),
  Worker: workerUsername(1),
};

export const DEMO_PASSWORD = import.meta.env?.VITE_API_MODE === 'http' ? '' : 'Demo@12345';

export const DEMO_DISCLAIMER = 'College project demo · sample data · not a government portal';

export const STAGES_FOR_BUILDER = [
  { key: 'assigned', label: 'Assigned', responsibleRole: 'Officer', slaHours: 24 },
  { key: 'in_progress', label: 'In progress', responsibleRole: 'Worker', slaHours: 120 },
  { key: 'submitted', label: 'Evidence submitted', responsibleRole: 'Worker', slaHours: 48 },
  {
    key: 'review',
    label: 'Review',
    responsibleRole: 'Supervisor',
    slaHours: 48,
    approveTo: 'verification',
    rejectTo: 'correction',
  },
  {
    key: 'correction',
    label: 'Correction (if rejected)',
    responsibleRole: 'Worker',
    slaHours: 72,
    approveTo: 'verification',
    rejectTo: 'correction',
  },
  { key: 'verification', label: 'Verification', responsibleRole: 'Supervisor', slaHours: 48 },
  { key: 'closed', label: 'Closed', responsibleRole: 'Officer', slaHours: null },
];
