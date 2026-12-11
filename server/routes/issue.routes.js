const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  listIssues, getIssue, getIssueSummary, createIssue, decideEvidence, flagEvidenceDiscrepancy,
  escalateIssue, createCorrectiveAction, submitCorrectiveAction, verifyCorrectiveAction,
  getIssueAssignees, assignIssue,
} = require('../controllers/issue.controller');
const { singlePhoto } = require('../middleware/upload');
const { uploadCorrectiveEvidence } = require('../controllers/correctiveEvidence.controller');
const router = express.Router();
router.use(authenticate);
router.get('/', listIssues);
router.post('/', requireRole('Admin', 'Officer', 'Supervisor', 'Worker'), createIssue);
router.get('/meta/summary', getIssueSummary);
router.post('/evidence/:evidenceId/decision', requireRole('Officer', 'Admin'), decideEvidence);
router.post('/evidence/:evidenceId/flag', requireRole('Officer', 'Admin'), flagEvidenceDiscrepancy);
router.post('/corrective-actions/:actionId/evidence', requireRole('Supervisor', 'Worker', 'Admin'), singlePhoto('photo'), uploadCorrectiveEvidence);
router.post('/corrective-actions/:actionId/submit', requireRole('Supervisor', 'Worker', 'Admin'), submitCorrectiveAction);
router.post('/corrective-actions/:actionId/verify', requireRole('Officer', 'Admin'), verifyCorrectiveAction);
router.post('/:id/escalate', requireRole('Officer', 'Admin'), escalateIssue);
router.post('/:id/corrective-actions', requireRole('Officer', 'Admin'), createCorrectiveAction);
router.get('/:id/assignees', requireRole('Officer', 'Admin'), getIssueAssignees);
router.post('/:id/assign', requireRole('Officer', 'Admin'), assignIssue);
router.get('/:id', getIssue);
module.exports = { router, basePath: '/issues' };
