const multer = require('multer');

/**
 * Photos are read into memory and written to GridFS by the controller
 * (services/photoStore.js). Nothing is written to the app server's disk.
 *
 * Accepted multipart fields: `photo` (one file) or `photos` (up to MAX_PHOTOS).
 * req.photoFiles holds every accepted file; req.file is the first one, so
 * single-photo callers keep working.
 */
const ALLOWED_MIME = ['image/jpeg', 'image/png'];
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png'];
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PHOTOS = 5;

function fileFilter(req, file, cb) {
  const ext = require('path').extname(file.originalname).toLowerCase();
  if (!ALLOWED_MIME.includes(file.mimetype) || !ALLOWED_EXT.includes(ext)) {
    const err = new Error('Evidence photo must be a JPG or PNG image');
    err.status = 422;
    return cb(err);
  }
  return cb(null, true);
}

const uploader = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: MAX_BYTES, files: MAX_PHOTOS },
});

/** Accepts `photo` (1 file) or `photos` (up to MAX_PHOTOS); converts Multer errors into the shared envelope. */
function evidencePhotos() {
  const handler = uploader.fields([{ name: 'photo', maxCount: 1 }, { name: 'photos', maxCount: MAX_PHOTOS }]);
  return function uploadMiddleware(req, res, next) {
    handler(req, res, (err) => {
      if (!err) {
        const grouped = req.files || {};
        req.photoFiles = [...(grouped.photo || []), ...(grouped.photos || [])];
        req.file = req.photoFiles[0];
        return next();
      }
      let message = err.message || 'Upload failed';
      if (err.code === 'LIMIT_FILE_SIZE') message = 'Photo must be 5 MB or smaller';
      if (err.code === 'LIMIT_UNEXPECTED_FILE') message = `Unexpected file field "${err.field}", use "photo" or "photos"`;
      if (err.code === 'LIMIT_FILE_COUNT') message = `At most ${MAX_PHOTOS} photos per submission`;
      return res.status(err.status || 422).json({ success: false, message });
    });
  };
}

/** Single-photo upload kept for existing callers; same field rules as evidencePhotos. */
function singlePhoto() {
  return evidencePhotos();
}

module.exports = {
  singlePhoto,
  evidencePhotos,
  MAX_BYTES,
  MAX_PHOTOS,
  ALLOWED_MIME,
};
