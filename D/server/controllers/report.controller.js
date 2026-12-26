const { reportRows, toCsv, pdfBuffer, columnsFor } = require('../services/reportService');
const { asyncHandler } = require('../../../A/server/utils/response');

const exportReport = (format) => asyncHandler(async (req, res) => {
  const type = String(req.params.type || '').toLowerCase();
  const rows = await reportRows(type, req);
  const columns = columnsFor(type);
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'csv') {
    const output = toCsv(rows, columns);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="karmasetu-${type}-${stamp}.csv"`, 'X-Content-Type-Options': 'nosniff' });
    return res.status(200).send(`\uFEFF${output}`);
  }
  const displayRows = rows.map((row) => columns.map((column) => `${column.label}: ${column.value(row) ?? ''}`).join(' | '));
  const output = pdfBuffer(`KarmaSetu ${type.toUpperCase()} report`, displayRows);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="karmasetu-${type}-${stamp}.pdf"`, 'X-Content-Type-Options': 'nosniff' });
  return res.status(200).send(output);
});

module.exports = { exportCsv: exportReport('csv'), exportPdf: exportReport('pdf') };
