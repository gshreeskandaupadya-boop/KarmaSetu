// Client-side perceptual (difference) hash for duplicate-photo detection.
// Computes a 64-bit dHash from the image pixels via canvas: shrink to
// 9x8 grayscale, then record whether each pixel is brighter than its
// right-hand neighbour. Re-shots of the same scene produce hashes with a
// small Hamming distance. This is an advisory signal for reviewers —
// never an automatic rejection — and mirrors server/utils/perceptualHash.js.

export const DUPLICATE_THRESHOLD = 10; // of 64 bits

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let objectUrl = '';
    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    if (typeof source === 'string') {
      img.src = source;
    } else if (typeof Blob !== 'undefined' && source instanceof Blob) {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    } else {
      reject(new Error('Unsupported image source'));
    }
  });
}

export async function computePerceptualHash(source) {
  try {
    if (!source || typeof document === 'undefined') return '';
    const img = await loadImage(source);
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, 9, 8);
    const { data } = ctx.getImageData(0, 0, 9, 8);
    const gray = new Array(72);
    for (let i = 0; i < 72; i += 1) {
      const o = i * 4;
      gray[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    }
    let bits = '';
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        bits += gray[y * 9 + x] > gray[y * 9 + x + 1] ? '1' : '0';
      }
    }
    let hex = '';
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    return '';
  }
}

const HASH_RE = /^[0-9a-f]{16}$/i;

export function hammingDistance(a, b) {
  if (!HASH_RE.test(a || '') || !HASH_RE.test(b || '')) return null;
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let distance = 0;
  while (x) {
    x &= x - 1n;
    distance += 1;
  }
  return distance;
}

export function findClosestDuplicate(hash, candidates, threshold = DUPLICATE_THRESHOLD) {
  if (!HASH_RE.test(hash || '')) return null;
  let best = null;
  for (const candidate of candidates || []) {
    const distance = hammingDistance(hash, candidate.hash);
    if (distance === null) continue;
    if (!best || distance < best.distance) best = { id: candidate.id, distance };
  }
  return best && best.distance <= threshold ? best : null;
}

// Best-effort extraction of a computable image source from the payload
// shapes used by the upload UI (File/Blob, { file }, dataUrl, url).
export function photoSourceOf(photo) {
  if (!photo) return '';
  if (typeof photo === 'string') return photo;
  if (typeof Blob !== 'undefined' && photo instanceof Blob) return photo;
  if (photo.file) return photoSourceOf(photo.file);
  return photo.dataUrl || photo.url || '';
}
