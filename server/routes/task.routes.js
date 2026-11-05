const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  createTask,
  listTasks,
  getTask,
  updateStatus,
  getFormOptions,
} = require('../controllers/task.controller');

const router = express.Router();

router.use(authenticate);

// Static paths must be declared before "/:id".
router.get('/meta/options', requireRole('Officer', 'Admin'), getFormOptions);

router.get('/', listTasks);
router.post('/', requireRole('Officer', 'Admin'), createTask);
router.get('/:id', getTask);
router.patch('/:id/status', requireRole('Supervisor', 'Officer', 'Admin'), updateStatus);

module.exports = { router, basePath: '/tasks' };
