const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listUsers, getUserById, getMySummary } = require('../controllers/user.controller');

const router = express.Router();

router.use(authenticate);

router.get('/me/summary', getMySummary);
router.get('/', requireRole('Admin', 'Officer', 'Supervisor'), listUsers);
router.get('/:id', requireRole('Admin', 'Officer'), getUserById);

module.exports = { router, basePath: '/users' };
