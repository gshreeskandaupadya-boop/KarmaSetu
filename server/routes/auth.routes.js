const express = require('express');
const { authenticate } = require('../middleware/auth');
const { login, me, loginRules } = require('../controllers/auth.controller');

const router = express.Router();

router.post('/login', loginRules, login);
router.get('/me', authenticate, me);

module.exports = { router, basePath: '/auth' };
