const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { evidencePhotos } = require('../middleware/upload');
const { offlineGate } = require('../middleware/demoGates');
const { enqueueEvidence, listQueue, retryItem, syncQueue } = require('../controllers/sync.controller');

const router = express.Router();
router.use(authenticate);
// Only the roles that submit evidence online can queue or sync it offline.
const EVIDENCE_ROLES = requireRole('Supervisor', 'Worker');
router.get('/queue', EVIDENCE_ROLES, listQueue);
router.post('/queue', EVIDENCE_ROLES, evidencePhotos(), enqueueEvidence);
router.post('/queue/sync', EVIDENCE_ROLES, offlineGate, syncQueue);
router.post('/queue/:id/retry', EVIDENCE_ROLES, retryItem);
module.exports = { router, basePath: '/sync' };
