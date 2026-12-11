const express = require('express');
const { authenticate } = require('../middleware/auth');
const { loginRateLimit } = require('../middleware/loginRateLimit');
const { login, me, logout, changePassword, loginRules, changePasswordRules } = require('../controllers/auth.controller');

const router = express.Router();

router.post('/login', loginRateLimit, loginRules, login);
router.get('/me', authenticate, me);
router.post('/logout', authenticate, logout);
router.post('/change-password', authenticate, changePasswordRules, changePassword);

module.exports = { router, basePath: '/auth' };
