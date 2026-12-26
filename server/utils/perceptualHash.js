// Perceptual (difference) hash helpers for duplicate-photo detection.
// The 64-bit dHash is computed in the browser from the photo pixels (see
// src/services/shared/perceptualHash.js) and sent with the upload. The
// server validates the format and compares Hamming distances. The result
// is only a similarity signal for human reviewers — it never auto-rejects
// an upload, because crops/re-frames of the same scene legitimately differ.
const HASH_RE = /^[0-9a-f]{16}$/i;
const DUPLICATE_THRESHOLD = 10; // of 64 bits

function isValidPerceptualHash(value) {
  return typeof value === 'string' && HASH_RE.test(value.trim());
}

function normalizeHash(value) {
  return isValidPerceptualHash(value) ? value.trim().toLowerCase() : '';
}

function hammingDistance(a, b) {
  const ha = normalizeHash(a);
  const hb = normalizeHash(b);
  if (!ha || !hb) return null;
  let x = BigInt(`0x${ha}`) ^ BigInt(`0x${hb}`);
  let distance = 0;
  while (x) {
    x &= x - 1n;
    distance += 1;
  }
  return distance;
}

// candidates: [{ id, hash }]. Returns the closest { id, distance } within
// the threshold, or null when nothing is similar enough.
function findClosestDuplicate(hash, candidates, threshold = DUPLICATE_THRESHOLD) {
  const target = normalizeHash(hash);
  if (!target) return null;
  let best = null;
  for (const candidate of candidates || []) {
    const distance = hammingDistance(target, candidate.hash);
    if (distance === null) continue;
    if (!best || distance < best.distance) best = { id: candidate.id, distance };
  }
  return best && best.distance <= threshold ? best : null;
}

module.exports = {
  isValidPerceptualHash,
  normalizeHash,
  hammingDistance,
  findClosestDuplicate,
  DUPLICATE_THRESHOLD,
};
