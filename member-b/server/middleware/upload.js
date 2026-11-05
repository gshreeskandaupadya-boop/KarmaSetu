const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME = ['image/jpeg', 'image/png'];
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png'];
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const random = crypto.randomBytes(4).toString('hex');
    cb(null, `evidence-${stamp}-${random}${ext}`);
  },
});

function fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_MIME.includes(file.mimetype) || !ALLOWED_EXT.includes(ext)) {
    const err = new Error('Evidence photo must be a JPG or PNG image');
    err.status = 422;
    return cb(err);
  }
  return cb(null, true);
}

const uploader = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_BYTES, files: 1 },
});

/** Single-photo upload; converts Multer's own errors into the shared envelope. */
function singlePhoto(field = 'photo') {
  const handler = uploader.single(field);
  return function uploadMiddleware(req, res, next) {
    handler(req, res, (err) => {
      if (!err) return next();

      let message = err.message || 'Upload failed';
      if (err.code === 'LIMIT_FILE_SIZE') message = 'Photo must be 5 MB or smaller';
      if (err.code === 'LIMIT_UNEXPECTED_FILE') message = `Unexpected file field "${err.field}", use "${field}"`;

      return res.status(err.status || 422).json({ success: false, message });
    });
  };
}

module.exports = {
  singlePhoto,
  UPLOAD_DIR,
  MAX_BYTES,
  ALLOWED_MIME,
  publicPath: (filename) => `/uploads/${filename}`,
};
