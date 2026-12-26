/**
 * The three configurable workflow definitions.
 *
 * This file is the single source of truth for Phase I demo data and is
 * imported by server/seed/seed.js (Member D). The shapes intentionally differ
 * per scheme (different stages, evidence rules and SLA values) so the
 * configurability of KarmaSetu is visible in the admin screen.
 *
 * scheme = scheme CODE; the seeder resolves it to a Scheme document.
 */
const workflows = [
  {
    scheme: 'VBGRAMG',
    name: 'VB-G RAM G worksite verification',
    description:
      'Five-stage worksite lifecycle for VB-G RAM G works. Geo-tagged photo evidence is mandatory and the district officer must review within 48 hours of submission.',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'], slaHours: 24 },
      { key: 'evidence', label: 'Evidence capture', order: 2, permittedRoles: ['Supervisor', 'Worker'], slaHours: 72 },
      { key: 'validation', label: 'Validation', order: 3, permittedRoles: ['Officer'], slaHours: 48 },
      { key: 'verification', label: 'Field verification', order: 4, permittedRoles: ['Officer', 'Supervisor'], slaHours: 96 },
      { key: 'closure', label: 'Closure', order: 5, permittedRoles: ['Officer', 'Admin'], slaHours: 24 },
      { key: 'complete', label: 'Complete', order: 6, permittedRoles: ['Officer', 'Admin'], slaHours: 24 },
    ],
    transitions: [
      { from: 'assignment', to: 'evidence', permittedRoles: ['Supervisor', 'Worker'] },
      { from: 'evidence', to: 'validation', permittedRoles: ['Officer'], requiresEvidence: true },
      { from: 'validation', to: 'verification', permittedRoles: ['Officer', 'Supervisor'] },
      { from: 'verification', to: 'closure', permittedRoles: ['Officer', 'Admin'] },
      { from: 'closure', to: 'complete', permittedRoles: ['Officer', 'Admin'] },
    ],
    issueTransitions: [
      { from: 'new', to: 'open', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'open', to: 'escalated', permittedRoles: ['Admin', 'Officer'], requiresNote: true },
      { from: 'escalated', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
      { from: 'open', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
      { from: 'corrective_action', to: 'verification', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'verification', to: 'closed', permittedRoles: ['Admin', 'Officer'] },
      { from: 'verification', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'], requiresNote: true },
    ],
    evidenceRequirements: {
      photo: true,
      geoTag: true,
      timestamp: true,
      remarks: true,
      maxPhotoMb: 5,
      allowedFormats: ['jpg', 'jpeg', 'png'],
    },
    escalationRules: [
      { key: 'evidence_overdue', label: 'Evidence not submitted in 72h', afterHours: 72, toRole: 'Officer', severity: 'high' },
      { key: 'validation_overdue', label: 'Validation pending beyond 48h', afterHours: 48, toRole: 'Admin', severity: 'critical' },
    ],
  },
  {
    scheme: 'JJM',
    name: 'JJM water asset inspection',
    description:
      'Four-stage inspection workflow for Jal Jeevan Mission assets. A timestamped photo is required, geo-tagging is recommended but optional, and validation SLA is tighter (24 hours).',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer'], slaHours: 12 },
      { key: 'evidence', label: 'Inspection evidence', order: 2, permittedRoles: ['Supervisor', 'Worker'], slaHours: 48 },
      { key: 'validation', label: 'Technical validation', order: 3, permittedRoles: ['Officer'], slaHours: 24 },
      { key: 'closure', label: 'Closure', order: 4, permittedRoles: ['Officer', 'Admin'], slaHours: 12 },
      { key: 'complete', label: 'Complete', order: 5, permittedRoles: ['Officer', 'Admin'], slaHours: 12 },
    ],
    transitions: [
      { from: 'assignment', to: 'evidence', permittedRoles: ['Supervisor', 'Worker'] },
      { from: 'evidence', to: 'validation', permittedRoles: ['Officer'], requiresEvidence: true },
      { from: 'validation', to: 'closure', permittedRoles: ['Officer', 'Admin'] },
      { from: 'closure', to: 'complete', permittedRoles: ['Officer', 'Admin'] },
    ],
    issueTransitions: [
      { from: 'new', to: 'open', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'open', to: 'escalated', permittedRoles: ['Admin', 'Officer'], requiresNote: true },
      { from: 'escalated', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
      { from: 'open', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
      { from: 'corrective_action', to: 'verification', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'verification', to: 'closed', permittedRoles: ['Admin', 'Officer'] },
      { from: 'verification', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'], requiresNote: true },
    ],
    evidenceRequirements: {
      photo: true,
      geoTag: false,
      timestamp: true,
      remarks: true,
      maxPhotoMb: 5,
      allowedFormats: ['jpg', 'jpeg', 'png'],
    },
    escalationRules: [
      { key: 'inspection_overdue', label: 'Inspection not submitted in 48h', afterHours: 48, toRole: 'Officer', severity: 'medium' },
    ],
  },
  {
    scheme: 'SBMG',
    name: 'SBM-G sanitation asset check',
    description:
      'Five-stage workflow for Swachh Bharat Mission (Gramin) sanitation assets. Photo + remarks are required; geo-tag is optional and the SLA is the most relaxed.',
    version: 1,
    stages: [
      { key: 'assignment', label: 'Assignment', order: 1, permittedRoles: ['Officer', 'Admin'], slaHours: 48 },
      { key: 'evidence', label: 'Photo evidence', order: 2, permittedRoles: ['Supervisor', 'Worker'], slaHours: 120 },
      { key: 'validation', label: 'Validation', order: 3, permittedRoles: ['Officer'], slaHours: 72 },
      { key: 'closure', label: 'Closure', order: 4, permittedRoles: ['Officer', 'Admin'], slaHours: 24 },
      { key: 'complete', label: 'Complete', order: 5, permittedRoles: ['Officer', 'Admin'], slaHours: 24 },
    ],
    transitions: [
      { from: 'assignment', to: 'evidence', permittedRoles: ['Supervisor', 'Worker'] },
      { from: 'evidence', to: 'validation', permittedRoles: ['Officer'], requiresEvidence: true },
      { from: 'validation', to: 'closure', permittedRoles: ['Officer', 'Admin'] },
      { from: 'closure', to: 'complete', permittedRoles: ['Officer', 'Admin'] },
    ],
    issueTransitions: [
      { from: 'new', to: 'open', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'open', to: 'escalated', permittedRoles: ['Admin', 'Officer'], requiresNote: true },
      { from: 'escalated', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
      { from: 'open', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'] },
      { from: 'corrective_action', to: 'verification', permittedRoles: ['Admin', 'Officer', 'Supervisor', 'Worker'] },
      { from: 'verification', to: 'closed', permittedRoles: ['Admin', 'Officer'] },
      { from: 'verification', to: 'corrective_action', permittedRoles: ['Admin', 'Officer'], requiresNote: true },
    ],
    evidenceRequirements: {
      photo: true,
      geoTag: false,
      timestamp: true,
      remarks: true,
      maxPhotoMb: 5,
      allowedFormats: ['jpg', 'jpeg', 'png'],
    },
    escalationRules: [
      { key: 'evidence_overdue', label: 'Evidence not submitted in 120h', afterHours: 120, toRole: 'Officer', severity: 'low' },
    ],
  },
];

/** Convenience for seeders that need the first stage of a scheme. */
function firstStageFor(schemeCode) {
  const workflow = workflows.find((w) => w.scheme === schemeCode);
  return workflow?.stages?.[0] || { key: 'assignment', label: 'Assignment' };
}

module.exports = { workflows, firstStageFor };
