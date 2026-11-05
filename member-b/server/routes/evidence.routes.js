const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { singlePhoto } = require('../middleware/upload');
const {
  submitEvidence,
  listEvidenceForTask,
  getRequirements,
} = require('../controllers/evidence.controller');

const router = express.Router();

router.use(authenticate);

router.post('/', requireRole('Supervisor'), singlePhoto('photo'), submitEvidence);
router.get('/task/:taskId', requireRole('Supervisor', 'Officer', 'Admin'), listEvidenceForTask);
router.get('/requirements/:scheme', requireRole('Supervisor', 'Officer', 'Admin'), getRequirements);

module.exports = { router, basePath: '/evidence' };
