const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { getPermissionMatrix, updatePermissionMatrix } = require('../controllers/permissionMatrix.controller');
const router = express.Router();
router.use(authenticate, requireRole('Admin'));
router.get('/', getPermissionMatrix);
router.put('/', updatePermissionMatrix);
module.exports = { router, basePath: '/permissions' };
