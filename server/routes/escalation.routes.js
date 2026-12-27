const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listEscalations, resolveEscalation } = require('../controllers/escalation.controller');

const router = express.Router();
router.use(authenticate);
router.get('/', listEscalations);
router.post('/:id/resolve', requireRole('Officer', 'Admin'), resolveEscalation);

module.exports = { router, basePath: '/escalations' };
