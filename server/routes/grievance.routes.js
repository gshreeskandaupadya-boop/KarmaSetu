const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { createGrievance } = require('../controllers/issue.controller');

const router = express.Router();
router.use(authenticate);
router.post('/', requireRole('Admin', 'Officer', 'Supervisor', 'Worker'), createGrievance);

module.exports = { router, basePath: '/grievances' };
