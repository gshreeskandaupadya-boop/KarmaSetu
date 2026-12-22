const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  listWorkflows,
  getWorkflowByScheme,
  createWorkflow,
  createWorkflowVersion,
  activateWorkflowEndpoint,
  deactivateWorkflow,
} = require('../controllers/workflow.controller');

const router = express.Router();
router.use(authenticate);
router.get('/', requireRole('Admin', 'Officer', 'Supervisor', 'Worker'), listWorkflows);
router.post('/', requireRole('Admin'), createWorkflow);
router.post('/:id/versions', requireRole('Admin'), createWorkflowVersion);
router.patch('/:id/activate', requireRole('Admin'), activateWorkflowEndpoint);
router.patch('/:id/deactivate', requireRole('Admin'), deactivateWorkflow);
router.get('/:scheme', requireRole('Admin', 'Officer', 'Supervisor', 'Worker'), getWorkflowByScheme);
module.exports = { router, basePath: '/workflows' };
