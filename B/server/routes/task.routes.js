const express = require('express');
const { authenticate } = require('../../../A/server/middleware/auth');
const { requireRole } = require('../../../A/server/middleware/role');
const {
  createTask,
  listTasks,
  getTask,
  updateTask,
  advanceTask,
  updateStatus,
  getFormOptions,
  addTaskComment,
} = require('../controllers/task.controller');

const router = express.Router();

router.use(authenticate);

// Static paths must be declared before "/:id".
router.get('/meta/options', requireRole('Officer', 'Admin'), getFormOptions);

router.get('/', listTasks);
router.post('/', requireRole('Officer', 'Admin'), createTask);
router.post('/:id/comments', addTaskComment);
router.get('/:id', getTask);
router.patch('/:id', requireRole('Officer', 'Admin'), updateTask);
router.patch('/:id/status', requireRole('Supervisor', 'Worker', 'Officer', 'Admin'), updateStatus);
router.patch('/:id/advance', requireRole('Supervisor', 'Officer', 'Admin'), advanceTask);

module.exports = { router, basePath: '/tasks' };
