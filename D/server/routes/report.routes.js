const express = require('express');
const { authenticate } = require('../../../A/server/middleware/auth');
const { exportCsv, exportPdf } = require('../controllers/report.controller');
const router = express.Router();
router.use(authenticate);
router.get('/:type.csv', exportCsv);
router.get('/:type.pdf', exportPdf);
module.exports = { router, basePath: '/reports' };
