const mongoose = require('mongoose');

/**
 * Evidence photos live in MongoDB GridFS (bucket "photos"), not on the app
 * server's disk, so they survive restarts and multiple instances. The stored
 * id is the value kept in Evidence.storageKey and used as the :photoId route key.
 */
const BUCKET_NAME = 'photos';

function bucket() {
  if (mongoose.connection.readyState !== 1) throw Object.assign(new Error('Database is not connected'), { status: 503 });
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET_NAME });
}

/** Writes the buffer and returns its GridFS id (ObjectId). */
async function savePhoto(buffer, { filename, contentType }) {
  const id = new mongoose.Types.ObjectId();
  await new Promise((resolve, reject) => {
    const upload = bucket().openUploadStreamWithId(id, filename, { metadata: { contentType } });
    upload.once('error', reject);
    upload.once('finish', resolve);
    upload.end(buffer);
  });
  return id;
}

/** Deletes a stored photo; missing ids are ignored (used to roll back a failed write). */
async function deletePhoto(id) {
  if (!mongoose.isValidObjectId(id)) return;
  await bucket().delete(new mongoose.Types.ObjectId(id)).catch(() => {});
}

/** Returns { buffer, contentType, sizeBytes } or null when the photo is not stored. */
async function loadPhoto(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  const objectId = new mongoose.Types.ObjectId(id);
  const found = await mongoose.connection.db.collection(`${BUCKET_NAME}.files`).findOne({ _id: objectId });
  if (!found) return null;
  const chunks = [];
  await new Promise((resolve, reject) => {
    const stream = bucket().openDownloadStream(objectId);
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.once('error', reject);
    stream.once('end', resolve);
  });
  return { buffer: Buffer.concat(chunks), contentType: found.metadata?.contentType || 'application/octet-stream', sizeBytes: found.length };
}

module.exports = { savePhoto, deletePhoto, loadPhoto, BUCKET_NAME };
