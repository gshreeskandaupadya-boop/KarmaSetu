const express = require('express');
const { authenticate } = require('../middleware/auth');
const { listNotifications, markNotificationRead, markAllRead } = require('../controllers/notification.controller');
const router = express.Router();
router.use(authenticate);
router.get('/', listNotifications);
router.patch('/read-all', markAllRead);
router.patch('/:id/read', markNotificationRead);
// Contract §7 uses POST for mark-read; PATCH stays as an alias until the UI moves.
router.post('/read-all', markAllRead);
router.post('/:id/read', markNotificationRead);
module.exports = { router, basePath: '/notifications' };
