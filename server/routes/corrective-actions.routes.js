const express = require('express');
const { authenticate } = require('../middleware/auth');
const { listCorrectiveActions, getCorrectiveAction } = require('../controllers/issue.controller');

// Contract §6: corrective actions by CA code or record id. Scope is checked in the controller.
const router = express.Router();
router.use(authenticate);
router.get('/', listCorrectiveActions);
router.get('/:ref', getCorrectiveAction);

module.exports = { router, basePath: '/corrective-actions' };
