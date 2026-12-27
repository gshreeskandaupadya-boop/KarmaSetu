const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  listAudit,
  verifyChainHandler,
  getChain,
  getAuditDetail,
  listAnchors,
  createAnchorHandler,
  verifyAnchorHandler,
} = require('../controllers/audit.controller');

const router = express.Router();

router.use(authenticate);
// Officers may read the audit list, limited to their scope (see listAudit). Everything else is Admin-only.
router.get('/', requireRole('Admin', 'Officer'), listAudit);

router.use(requireRole('Admin'));

router.get('/verify', verifyChainHandler);
router.get('/chain', getChain);
// Anchor routes must be declared before '/:sequence' captures them.
router.get('/anchors', listAnchors);
router.post('/anchors', createAnchorHandler);
router.get('/anchors/:id/verify', verifyAnchorHandler);
router.get('/:sequence', getAuditDetail);

module.exports = { router, basePath: '/audit' };
