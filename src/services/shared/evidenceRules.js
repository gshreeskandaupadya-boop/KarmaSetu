export const ALLOWED_MIME = ['image/jpeg', 'image/png'];
export const ALLOWED_EXT = ['.jpg', '.jpeg', '.png'];
export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB, matching server/middleware/upload.js

export const DEFAULT_EVIDENCE_RULES = {
  minPhotos: 2,
  requireLocation: true,
  requireRemark: true,
  maxSizeMb: 5,
  allowedFormats: ['jpg', 'jpeg', 'png'],
};

export function normalizeEvidenceRules(input = {}) {
  const raw = input.requiredEvidence || input;
  return {
    minPhotos: Number.isFinite(Number(raw.minPhotos)) ? Number(raw.minPhotos) : DEFAULT_EVIDENCE_RULES.minPhotos,
    requireLocation: raw.requireLocation !== undefined ? Boolean(raw.requireLocation) : true,
    requireRemark: raw.requireRemark !== undefined ? Boolean(raw.requireRemark) : true,
    maxSizeMb: Number(raw.maxSizeMb) || 5,
    allowedFormats: ['jpg', 'jpeg', 'png'],
  };
}

export function evidenceSummaryText(rulesInput) {
  const rules = normalizeEvidenceRules(rulesInput);
  const bits = [];
  if (rules.minPhotos > 0) bits.push(`Min ${rules.minPhotos} photo${rules.minPhotos === 1 ? '' : 's'}`);
  if (rules.requireLocation) bits.push('location');
  if (rules.requireRemark) bits.push('remark');
  return bits.length ? bits.join(' · ') : 'Optional photo record';
}

/** Client-side synchronous check for enabling buttons + server-side mock uses same rules. */
export function checkEvidenceSubmission({ photos = [], remark = '', location }, rulesInput) {
  const rules = normalizeEvidenceRules(rulesInput);
  const list = Array.isArray(photos) ? photos : [];
  const errors = {};
  const validTypePhotos = list.filter((p) => {
    if (!p) return false;
    const name = String(p.name || 'photo.jpg').toLowerCase();
    const type = String(p.type || (p.mimeType || '')).toLowerCase();
    const extOk = ALLOWED_EXT.some((ext) => name.endsWith(ext)) || name.startsWith('sample-');
    const mimeOk = !type || ALLOWED_MIME.includes(type) || type.startsWith('image/png');
    return extOk && mimeOk;
  });

  if (validTypePhotos.length !== list.length) {
    errors.photos = 'Evidence photo must be a JPG or PNG image';
  }

  const maxBytes = rules.maxSizeMb * 1024 * 1024;
  const tooBig = list.some((p) => Number(p?.size || 0) > maxBytes);
  if (tooBig) errors.photos = `Photo must be ${rules.maxSizeMb} MB or smaller`;

  if (rules.minPhotos > 0 && list.length < rules.minPhotos) {
    errors.photosCount = `Add at least ${rules.minPhotos} photo${rules.minPhotos === 1 ? '' : 's'}`;
  }
  if (list.length > 10) {
    errors.photosCount = 'Add up to 10 photos per submission';
  }
  if (rules.requireLocation && (!location || typeof location.lat !== 'number')) {
    errors.location = 'Device-reported location is required';
  }
  if (rules.requireRemark && !String(remark || '').trim()) {
    errors.remark = 'Remark is required';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    rules,
    checks: {
      minPhotos: list.length >= rules.minPhotos,
      location: !rules.requireLocation || Boolean(location && typeof location.lat === 'number'),
      remark: !rules.requireRemark || Boolean(String(remark || '').trim()),
      typeAndSize: !tooBig && validTypePhotos.length === list.length,
    },
  };
}

export function passwordRules(password = '') {
  const value = String(password || '');
  const lengthOk = value.length >= 10;
  const numberOk = /\d/.test(value);
  const symbolOk = /[^A-Za-z0-9]/.test(value);
  let score = 0;
  if (lengthOk) score += 1;
  if (numberOk) score += 1;
  if (symbolOk) score += 1;
  if (value.length >= 14 && /[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  const labels = ['weak', 'weak', 'fair', 'good', 'strong'];
  const label = !value ? 'weak' : labels[score];
  const percent = !value ? 8 : Math.min(100, 25 * score);
  return {
    lengthOk,
    numberOk,
    symbolOk,
    allOk: lengthOk && numberOk && symbolOk,
    label,
    percent,
  };
}
