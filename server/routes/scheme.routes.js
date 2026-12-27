const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listSchemes, listAllSchemes, getSchemeByIdOrCode, createScheme, updateScheme } = require('../controllers/scheme.controller');

const router = express.Router();

router.use(authenticate);
router.get('/admin', requireRole('Admin'), listAllSchemes);
router.post('/', requireRole('Admin'), createScheme);
router.get('/:idOrCode', getSchemeByIdOrCode);
router.patch('/:id', requireRole('Admin'), updateScheme);
router.get('/', listSchemes);

module.exports = { router, basePath: '/schemes' };
