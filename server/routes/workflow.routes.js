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
  getBuilder,
  createDraft,
  saveDraft,
  validateBuilder,
  publishWorkflow,
} = require('../controllers/workflow.controller');

const router = express.Router();
router.use(authenticate);
router.get('/', requireRole('Admin', 'Officer', 'Supervisor', 'Worker'), listWorkflows);
router.post('/', requireRole('Admin'), createWorkflow);
router.post('/:id/versions', requireRole('Admin'), createWorkflowVersion);
router.patch('/:id/activate', requireRole('Admin'), activateWorkflowEndpoint);
router.patch('/:id/deactivate', requireRole('Admin'), deactivateWorkflow);
// Builder routes are Admin only and must be registered before GET /:scheme.
router.get('/builder', requireRole('Admin'), getBuilder);
router.post('/drafts', requireRole('Admin'), createDraft);
router.put('/draft', requireRole('Admin'), saveDraft);
router.post('/validate', requireRole('Admin'), validateBuilder);
router.post('/publish', requireRole('Admin'), publishWorkflow);
router.get('/:scheme', requireRole('Admin', 'Officer', 'Supervisor', 'Worker'), getWorkflowByScheme);
module.exports = { router, basePath: '/workflows' };
