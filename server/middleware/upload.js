const multer = require('multer');

/**
 * Photos are read into memory and written to GridFS by the controller
 * (services/photoStore.js). Nothing is written to the app server's disk.
 */
const ALLOWED_MIME = ['image/jpeg', 'image/png'];
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png'];
const MAX_BYTES = 5 * 1024 * 1024; // evidence photos
const PROFILE_MAX_BYTES = 2 * 1024 * 1024;
const MAX_PHOTOS = 5;

function fileFilter(label = 'Evidence') {
  return (req, file, cb) => {
    const ext = require('path').extname(file.originalname).toLowerCase();
    if (!ALLOWED_MIME.includes(file.mimetype) || !ALLOWED_EXT.includes(ext)) {
      const err = new Error(`${label} photo must be a JPG or PNG image`);
      err.status = 422;
      return cb(err);
    }
    return cb(null, true);
  };
}

function uploadMiddleware(uploader, fields, { profile = false } = {}) {
  const handler = uploader.fields(fields);
  return function upload(req, res, next) {
    handler(req, res, (err) => {
      if (!err) {
        const grouped = req.files || {};
        req.photoFiles = [...(grouped.photo || []), ...(grouped.photos || [])];
        req.file = req.photoFiles[0];
        return next();
      }
      let message = err.message || 'Upload failed';
      if (err.code === 'LIMIT_FILE_SIZE') message = profile ? 'Profile photo must be 2 MB or smaller' : 'Photo must be 5 MB or smaller';
      if (err.code === 'LIMIT_UNEXPECTED_FILE') message = `Unexpected file field "${err.field}"`;
      if (err.code === 'LIMIT_FILE_COUNT') message = profile ? 'Choose one profile photo' : `At most ${MAX_PHOTOS} photos per submission`;
      return res.status(err.status || 422).json({ success: false, message });
    });
  };
}

const evidenceUploader = multer({ storage: multer.memoryStorage(), fileFilter: fileFilter(), limits: { fileSize: MAX_BYTES, files: MAX_PHOTOS } });
const profileUploader = multer({ storage: multer.memoryStorage(), fileFilter: fileFilter('Profile'), limits: { fileSize: PROFILE_MAX_BYTES, files: 1 } });

/** Accepts `photo` (1 file) or `photos` (up to MAX_PHOTOS). */
function evidencePhotos() {
  return uploadMiddleware(evidenceUploader, [{ name: 'photo', maxCount: 1 }, { name: 'photos', maxCount: MAX_PHOTOS }]);
}

/** Single-photo upload kept for existing callers. */
function singlePhoto() {
  return evidencePhotos();
}

/** Profile photos have a separate, stricter 2 MB contract. */
function profilePhoto() {
  return uploadMiddleware(profileUploader, [{ name: 'photo', maxCount: 1 }], { profile: true });
}

module.exports = {
  singlePhoto,
  evidencePhotos,
  profilePhoto,
  MAX_BYTES,
  PROFILE_MAX_BYTES,
  MAX_PHOTOS,
  ALLOWED_MIME,
};
