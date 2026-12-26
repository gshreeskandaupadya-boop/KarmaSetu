/**
 * Client-side CSV and PDF builders. No third-party PDF service or network call.
 * CSV cell escaping (including formula-prefix protection) and minimal PDF object
 * structure adapted from server/services/reportService.js.
 */
import { DEMO_DISCLAIMER } from '../../../../A/frontend/services/shared/constants';

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCsvBlob(headers, rows) {
  const lines = [
    headers.map((h) => csvCell(h.label)).join(','),
    ...rows.map((row) =>
      headers.map((h) => csvCell(typeof h.value === 'function' ? h.value(row) : row[h.key])).join(',')
    ),
  ];
  const content = '\uFEFF' + lines.join('\r\n');
  return new Blob([content], { type: 'text/csv;charset=utf-8;' });
}

function ascii(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/[\\()]/g, (m) => (m === '\\' ? '\\\\' : m === '(' ? '\\(' : '\\)'));
}

function wrapLine(text, maxChars = 96) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = '';
  for (const word of words) {
    if (word.length > maxChars) {
      if (line) {
        lines.push(line);
        line = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        const piece = word.slice(i, i + maxChars);
        if (piece.length === maxChars) lines.push(piece);
        else line = piece;
      }
      continue;
    }
    if (!line) line = word;
    else if (`${line} ${word}`.length <= maxChars) line = `${line} ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Simple, valid multi-page PDF 1.4 generator.
 * sections: [{ title?, lines?: string[], headers?: string[], rows?: string[][] }]
 */
export function buildPdfBlob(title, sections = [], filename = 'karmasetu-report.pdf') {
  const commands = []; // array of lines of text drawing commands
  const drawOps = [];

  const emitText = (text, x, y, font = 'F1', size = 10) => {
    drawOps.push(`BT /${font} ${size} Tf 40 ${y} Td (${ascii(text)}) Tj ET`);
  };

  const pushLine = (fn) => commands.push(fn);

  // Flatten sections into lines with page breaks.
  const pages = [];
  let current = [];
  const MAX_PER_PAGE = 50;

  const pushLineItem = (item) => {
    if (current.length >= MAX_PER_PAGE) {
      pages.push(current);
      current = [];
    }
    current.push(item);
  };

  for (const section of sections) {
    if (section.title) {
      pushLineItem({ kind: 'spacer' });
      for (const line of wrapLine(section.title, 78)) {
        pushLineItem({ kind: 'heading', text: line });
      }
    }
    for (const line of section.lines || []) {
      for (const wrapped of wrapLine(line, 102)) {
        pushLineItem({ kind: 'text', text: wrapped });
      }
    }
    if (section.headers) {
      for (const wrapped of wrapLine(section.headers.join(' | '), 104)) {
        pushLineItem({ kind: 'subheading', text: wrapped });
      }
    }
    for (const row of section.rows || []) {
      for (const wrapped of wrapLine(row.join(' | '), 104)) {
        pushLineItem({ kind: 'text', text: wrapped });
      }
    }
  }
  if (current.length || !pages.length) pages.push(current);

  // Build PDF byte offsets accurately using binary string (ASCII only).
  const objects = {};
  const pageRefs = [];
  const totalPages = pages.length;

  pages.forEach((pageLines, pageIndex) => {
    const pageObjId = 5 + pageIndex * 2;
    const streamObjId = pageObjId + 1;
    pageRefs.push(`${pageObjId} 0 R`);

    let y = 800;
    let content = `BT /F1 15 Tf 40 ${y} Td (${ascii(title)}) Tj ET\n`;
    y -= 24;
    for (const item of pageLines) {
      if (item.kind === 'spacer') {
        y -= 8;
        continue;
      }
      if (y < 56) break;
      if (item.kind === 'heading') content += `BT /F2 11 Tf 40 ${y} Td (${ascii(item.text)}) Tj ET\n`;
      else if (item.kind === 'subheading') content += `BT /F2 8 Tf 40 ${y} Td (${ascii(item.text)}) Tj ET\n`;
      else content += `BT /F1 9 Tf 40 ${y} Td (${ascii(item.text)}) Tj ET\n`;
      y -= item.kind === 'heading' ? 18 : 14;
    }
    content += `BT /F1 8 Tf 40 30 Td (${ascii(`${DEMO_DISCLAIMER} · Page ${pageIndex + 1} of ${totalPages}`)}) Tj ET\n`;

    objects[pageObjId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamObjId} 0 R >>`;
    objects[streamObjId] = `<< /Length ${content.length} >>\nstream\n${content}endstream`;
  });

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageRefs.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';

  const maxObjId = Math.max(...Object.keys(objects).map(Number));
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id <= maxObjId; id += 1) {
    offsets[id] = pdf.length;
    if (objects[id]) pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${maxObjId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxObjId; id += 1) {
    pdf += `${String(offsets[id] || 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${maxObjId + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  void emitText;
  return new Blob([pdf], { type: 'application/pdf' });
}

/** Browser download helper used inside services so UI only calls services. */
export function downloadBlob(blob, filename) {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}
