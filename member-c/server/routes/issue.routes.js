const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { listIssues, getIssue, getIssueSummary } = require('../controllers/issue.controller');

const router = express.Router();

router.use(authenticate);

// Phase I is read-only on purpose: no POST/PATCH/DELETE until Phase II.
router.get('/', listIssues);
// Unscoped aggregate -> Admin only (the per-role view is GET /api/issues).
router.get('/meta/summary', requireRole('Admin'), getIssueSummary);
router.get('/:id', getIssue);

module.exports = { router, basePath: '/issues' };
