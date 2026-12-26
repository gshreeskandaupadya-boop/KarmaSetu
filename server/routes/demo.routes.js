const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { demoGate } = require('../middleware/demoGates');
const { getState, setOffline, advanceTime, failNextUpload, reset } = require('../controllers/demo.controller');

const router = express.Router();
router.use(authenticate);
router.use(demoGate);
// Demo switches change shared state, so every demo route is Admin only.
router.get('/state', requireRole('Admin'), getState);
router.post('/offline', requireRole('Admin'), setOffline);
router.post('/advance-time', requireRole('Admin'), advanceTime);
router.post('/fail-next-upload', requireRole('Admin'), failNextUpload);
router.post('/reset', requireRole('Admin'), reset);
module.exports = { router, basePath: '/demo' };
