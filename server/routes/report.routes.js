const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/role');
const { exportCsv, exportPdf, getReportSummary, getAdminOverview, exportCsvByQuery, exportPdfByQuery } = require('../controllers/report.controller');
const router = express.Router();
router.use(authenticate);
router.get('/summary', getReportSummary);
router.get('/admin-overview', requireRole('Admin'), getAdminOverview);
// Query-string exports (contract §7). Declared before /:type.csv so 'export' is not read as a report type.
router.get('/export.csv', exportCsvByQuery);
router.get('/export.pdf', exportPdfByQuery);
router.get('/:type.csv', exportCsv);
router.get('/:type.pdf', exportPdf);
module.exports = { router, basePath: '/reports' };
