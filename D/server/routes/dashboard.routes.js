const express = require('express');
const { authenticate } = require('../../../A/server/middleware/auth');
const { summary } = require('../controllers/dashboard.controller');
const router = express.Router();
router.use(authenticate);
router.get('/summary', summary);
module.exports = { router, basePath: '/dashboard' };
