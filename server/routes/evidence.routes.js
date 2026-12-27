const express = require('express');
const { offlineGate, failNextUploadGate } = require('../middleware/demoGates');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { singlePhoto } = require('../middleware/upload');
const {
  submitEvidence,
  validateEvidence,
  listEvidenceForTask,
  getRequirements,
  getEvidenceFile,
} = require('../controllers/evidence.controller');

const router = express.Router();

router.use(authenticate);

// Demo gates: simulated offline and the one-shot upload failure apply to online submissions only.
router.post('/', requireRole('Supervisor', 'Worker'), offlineGate, failNextUploadGate, singlePhoto('photo'), submitEvidence);
// Pre-check only: same rules as submit, nothing is written.
router.post('/validate', requireRole('Supervisor', 'Worker'), singlePhoto('photo'), validateEvidence);
router.get('/file/:id', requireRole('Supervisor', 'Officer', 'Admin', 'Worker'), getEvidenceFile);
router.get('/task/:taskId', requireRole('Supervisor', 'Officer', 'Admin', 'Worker'), listEvidenceForTask);
router.get('/requirements/:scheme', requireRole('Supervisor', 'Officer', 'Admin'), getRequirements);

module.exports = { router, basePath: '/evidence' };
