const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listAudit, getChain, getAuditDetail } = require('../controllers/audit.controller');

const router = express.Router();

router.use(authenticate);
router.use(requireRole('Admin'));

router.get('/', listAudit);
router.get('/chain', getChain);
router.get('/:sequence', getAuditDetail);

module.exports = { router, basePath: '/audit' };
