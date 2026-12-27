const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { saveDraft, getDraft, discardDraft } = require('../controllers/draft.controller');

const router = express.Router();
router.use(authenticate);
const ANY_ROLE = requireRole('Admin', 'Officer', 'Supervisor', 'Worker');
router.put('/:key', ANY_ROLE, saveDraft);
router.get('/:key', ANY_ROLE, getDraft);
router.post('/:key/discard', ANY_ROLE, discardDraft);
module.exports = { router, basePath: '/drafts' };
