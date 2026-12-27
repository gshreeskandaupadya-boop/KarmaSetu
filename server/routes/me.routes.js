const express = require('express');
const { authenticate } = require('../middleware/auth');
const { getMe, updateMe, changeMyPassword, uploadProfilePhoto, getProfilePhoto, exportMyData } = require('../controllers/account.controller');
const { profilePhoto } = require('../middleware/upload');

const router = express.Router();

// Self-service only: every handler acts on the authenticated caller.
// Permission-matrix gating (resource `me`) runs before this router in
// app.js; `authenticate` is declared here as well so the route inventory
// audit can see the gate on the router itself.
router.use(authenticate);

router.get('/', getMe);
router.patch('/', updateMe);
router.post('/photo', profilePhoto(), uploadProfilePhoto);
router.get('/photo/:id', getProfilePhoto);
router.post('/password', changeMyPassword);
// Access right: download everything the system holds about the caller.
router.get('/export', exportMyData);

module.exports = { router, basePath: '/me' };
