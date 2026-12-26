const express = require('express');
const { authenticate } = require('../../../A/server/middleware/auth');
const { listNotifications, markNotificationRead, markAllRead } = require('../controllers/notification.controller');
const router = express.Router();
router.use(authenticate);
router.get('/', listNotifications);
router.patch('/read-all', markAllRead);
router.patch('/:id/read', markNotificationRead);
module.exports = { router, basePath: '/notifications' };
