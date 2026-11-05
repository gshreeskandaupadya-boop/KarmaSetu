const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listWorkflows, getWorkflowByScheme } = require('../controllers/workflow.controller');

const router = express.Router();

router.use(authenticate);

// Read-only in Phase I; the configuration engine is Phase II/Final scope.
router.get('/', requireRole('Admin', 'Officer', 'Supervisor'), listWorkflows);
router.get('/:scheme', requireRole('Admin', 'Officer', 'Supervisor'), getWorkflowByScheme);

module.exports = { router, basePath: '/workflows' };
