const express = require('express');
const { authenticate } = require('../../../A/server/middleware/auth');
const { requireRole } = require('../../../A/server/middleware/role');
const {
  listAudit,
  getChain,
  getAuditDetail,
  listAnchors,
  createAnchorHandler,
  verifyAnchorHandler,
} = require('../controllers/audit.controller');

const router = express.Router();

router.use(authenticate);
router.use(requireRole('Admin'));

router.get('/', listAudit);
router.get('/chain', getChain);
// Anchor routes must be declared before '/:sequence' captures them.
router.get('/anchors', listAnchors);
router.post('/anchors', createAnchorHandler);
router.get('/anchors/:id/verify', verifyAnchorHandler);
router.get('/:sequence', getAuditDetail);

module.exports = { router, basePath: '/audit' };
