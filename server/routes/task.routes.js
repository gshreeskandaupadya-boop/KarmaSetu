const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  createTask,
  listTasks,
  getTask,
  updateTask,
  advanceTask,
  updateStatus,
  assignTaskByRef,
  startTaskByRef,
  getFormOptions,
  addTaskComment,
} = require('../controllers/task.controller');

const { singlePhoto } = require('../middleware/upload');
const { offlineGate, failNextUploadGate } = require('../middleware/demoGates');
const { reviewStartByRef, reviewApproveByRef, reviewRejectByRef, submitTaskEvidence, listTaskEvidence, getTaskEvidenceRules, getVerification, verifyByRef, verificationRejectByRef, getCloseChecklist, closeByRef, getClosureRecord, getClosureRecordCsv, getClosureRecordPdf } = require('../controllers/taskReview.controller');

const { getTaskAudit } = require('../controllers/audit.controller');

const router = express.Router();

router.use(authenticate);

// Static paths must be declared before "/:id".
router.get('/meta/options', requireRole('Officer', 'Admin'), getFormOptions);

router.get('/', listTasks);
router.post('/', requireRole('Officer', 'Admin'), createTask);
router.post('/:id/comments', addTaskComment);
router.get('/:id', getTask);
router.patch('/:id', requireRole('Officer', 'Admin'), updateTask);
router.patch('/:id/status', requireRole('Supervisor', 'Worker', 'Officer', 'Admin'), updateStatus);
// Contract §3 task lifecycle (`:id` accepts the task code, e.g. KS-1042).
router.post('/:id/assign', requireRole('Officer', 'Admin'), assignTaskByRef);
router.post('/:id/start', requireRole('Supervisor', 'Worker', 'Officer', 'Admin'), startTaskByRef);
router.patch('/:id/advance', requireRole('Supervisor', 'Officer', 'Admin'), advanceTask);
// Contract §4 review (`:id` is the task code). Reviewer scope is checked in the service.
router.post('/:id/review/start', requireRole('Officer', 'Supervisor'), reviewStartByRef);
router.post('/:id/review/approve', requireRole('Supervisor'), reviewApproveByRef);
router.post('/:id/review/reject', requireRole('Supervisor'), reviewRejectByRef);
router.get('/:id/verification', requireRole('Supervisor', 'Officer', 'Admin'), getVerification);
router.post('/:id/verification/verify', requireRole('Supervisor'), verifyByRef);
router.post('/:id/verification/reject', requireRole('Supervisor'), verificationRejectByRef);
router.get('/:id/close-checklist', requireRole('Officer', 'Admin'), getCloseChecklist);
router.post('/:id/close', requireRole('Officer'), closeByRef);
router.get('/:id/closure-record', requireRole('Supervisor', 'Officer', 'Admin'), getClosureRecord);
router.get('/:id/closure-record.csv', requireRole('Supervisor', 'Officer', 'Admin'), getClosureRecordCsv);
router.get('/:id/closure-record.pdf', requireRole('Supervisor', 'Officer', 'Admin'), getClosureRecordPdf);
router.get('/:id/evidence-rules', requireRole('Supervisor', 'Worker', 'Officer', 'Admin'), getTaskEvidenceRules);
router.get('/:id/evidence', requireRole('Supervisor', 'Worker', 'Officer', 'Admin'), listTaskEvidence);
router.get('/:id/audit', requireRole('Supervisor', 'Officer', 'Admin'), getTaskAudit);
// Contract POST /tasks/:ref/evidence. Same demo gates as the legacy /evidence route, so offline and failed-upload demos work on the contract path.
router.post('/:id/evidence', requireRole('Supervisor', 'Worker'), offlineGate, failNextUploadGate, singlePhoto('photo'), submitTaskEvidence);

module.exports = { router, basePath: '/tasks' };
