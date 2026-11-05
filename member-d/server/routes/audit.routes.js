const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listAudit, getChain } = require('../controllers/audit.controller');

const router = express.Router();

router.use(authenticate);
router.use(requireRole('Admin', 'Officer', 'Supervisor'));

router.get('/', listAudit);
router.get('/chain', getChain);

module.exports = { router, basePath: '/audit' };
