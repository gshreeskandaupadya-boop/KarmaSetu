const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const {
  listUsers,
  getUserById,
  getMySummary,
  createUser,
  updateOwnProfile,
  updateAdminUser,
  setUserStatus,
  resetUserPassword,
  anonymizeUser,
  unlockUser,
} = require('../controllers/user.controller');

const router = express.Router();

router.use(authenticate);

router.get('/me/summary', getMySummary);
router.patch('/me/profile', updateOwnProfile);
router.get('/', requireRole('Admin', 'Officer', 'Supervisor'), listUsers);
router.post('/', requireRole('Admin'), createUser);
router.patch('/:id', requireRole('Admin'), updateAdminUser);
router.patch('/:id/status', requireRole('Admin'), setUserStatus);
router.patch('/:id/password', requireRole('Admin'), resetUserPassword);
router.post('/:id/unlock', requireRole('Admin'), unlockUser);
// Erasure: irreversibly anonymize a departed user's personal data.
router.post('/:id/anonymize', requireRole('Admin'), anonymizeUser);
router.get('/:id', requireRole('Admin', 'Officer', 'Supervisor', 'Worker'), getUserById);

module.exports = { router, basePath: '/users' };
