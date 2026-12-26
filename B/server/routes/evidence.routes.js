const express = require('express');
const { authenticate } = require('../../../A/server/middleware/auth');
const { requireRole } = require('../../../A/server/middleware/role');
const { singlePhoto } = require('../middleware/upload');
const {
  submitEvidence,
  listEvidenceForTask,
  getRequirements,
  getEvidenceFile,
} = require('../controllers/evidence.controller');

const router = express.Router();

router.use(authenticate);

router.post('/', requireRole('Supervisor', 'Worker'), singlePhoto('photo'), submitEvidence);
router.get('/file/:id', requireRole('Supervisor', 'Officer', 'Admin', 'Worker'), getEvidenceFile);
router.get('/task/:taskId', requireRole('Supervisor', 'Officer', 'Admin', 'Worker'), listEvidenceForTask);
router.get('/requirements/:scheme', requireRole('Supervisor', 'Officer', 'Admin'), getRequirements);

module.exports = { router, basePath: '/evidence' };
