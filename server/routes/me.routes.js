const express = require('express');
const { authenticate } = require('../middleware/auth');
const { getMe, updateMe, changeMyPassword } = require('../controllers/account.controller');

const router = express.Router();

// Self-service only: every handler acts on the authenticated caller.
// Permission-matrix gating (resource `me`) runs before this router in
// app.js; `authenticate` is declared here as well so the route inventory
// audit can see the gate on the router itself.
router.use(authenticate);

router.get('/', getMe);
router.patch('/', updateMe);
router.post('/password', changeMyPassword);

module.exports = { router, basePath: '/me' };
