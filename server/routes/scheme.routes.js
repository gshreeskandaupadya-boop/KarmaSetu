const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listSchemes, listAllSchemes, updateScheme } = require('../controllers/scheme.controller');

const router = express.Router();

router.get('/admin', authenticate, requireRole('Admin'), listAllSchemes);
router.patch('/:id', authenticate, requireRole('Admin'), updateScheme);
router.get('/', authenticate, listSchemes);

module.exports = { router, basePath: '/schemes' };
