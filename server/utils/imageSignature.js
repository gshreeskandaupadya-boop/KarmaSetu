'use strict';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Check the bytes as well as the declared MIME type. Multer and the browser
 * can both be supplied a misleading filename/type, so a signature check is
 * required before an image is persisted.
 */
function hasValidImageSignature(file) {
  const buffer = file?.buffer;
  if (!Buffer.isBuffer(buffer) || !buffer.length) return false;
  const jpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const png = buffer.length >= PNG_SIGNATURE.length && buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
  return (file.mimetype === 'image/jpeg' && jpg) || (file.mimetype === 'image/png' && png);
}

module.exports = { hasValidImageSignature };
