/**
 * Generates local PNG sample photos on a canvas (matching the flat vector road
 * illustrations in design-reference 08, 09, 10 and 13). No network or external
 * asset fetch is ever needed, and the resulting PNG data URLs are stored in
 * IndexedDB just like real uploads.
 */

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function drawSample(kind, variant = 0) {
  if (typeof document === 'undefined') {
    // 1x1 PNG fallback (only used outside browser environments)
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  }
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(42 + variant * 97);

  // Sky
  ctx.fillStyle = '#CFE6F2';
  ctx.fillRect(0, 0, 640, 222);

  // Soft distant clouds
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillRect(60 + variant * 15, 40, 110, 14);
  ctx.fillRect(430 - variant * 12, 62, 130, 12);

  // Grass field
  ctx.fillStyle = '#A7B77B';
  ctx.fillRect(0, 206, 640, 154);
  ctx.fillStyle = '#93A869';
  ctx.fillRect(0, 206, 640, 12);

  if (kind === 'drain') {
    // Grass banks and concrete drain channel with water flow
    ctx.fillStyle = '#8E9B64';
    ctx.beginPath();
    ctx.moveTo(0, 300);
    ctx.lineTo(260, 224);
    ctx.lineTo(380, 224);
    ctx.lineTo(640, 300);
    ctx.lineTo(640, 360);
    ctx.lineTo(0, 360);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#B7BEC2';
    ctx.beginPath();
    ctx.moveTo(110, 360);
    ctx.lineTo(268, 220);
    ctx.lineTo(372, 220);
    ctx.lineTo(530, 360);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = variant % 2 === 0 ? '#7E9398' : '#6E888E';
    ctx.beginPath();
    ctx.moveTo(180, 360);
    ctx.lineTo(292, 224);
    ctx.lineTo(348, 224);
    ctx.lineTo(460, 360);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'tap') {
    // Platform slab + handpump/pipe tap stand
    ctx.fillStyle = '#C8CDD0';
    ctx.fillRect(180, 250, 280, 70);
    ctx.fillStyle = '#AEB5B9';
    ctx.fillRect(170, 312, 300, 18);
    ctx.fillStyle = '#5D737A';
    ctx.fillRect(300, 128, 22, 130);
    ctx.fillStyle = '#48636B';
    ctx.fillRect(288, 122, 46, 18);
    ctx.fillStyle = '#6F8A92';
    ctx.fillRect(320, 142, 48, 12);
    ctx.fillRect(360, 142, 10, 26);
    ctx.fillStyle = '#47525B';
    ctx.fillRect(258, 104, 100, 10);
  } else if (kind === 'soakpit') {
    // Masonry ring soak pit
    ctx.fillStyle = '#B6C186';
    ctx.fillRect(0, 206, 640, 154);
    ctx.fillStyle = '#9AA4A9';
    ctx.beginPath();
    ctx.ellipse(320, 270, 150, 64, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5B656B';
    ctx.beginPath();
    ctx.ellipse(320, 272, 106, 42, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Perspective asphalt road — matches reference illustrations
    ctx.fillStyle = '#6E777B'; // left shoulder
    ctx.beginPath();
    ctx.moveTo(20, 360);
    ctx.lineTo(252, 206);
    ctx.lineTo(388, 206);
    ctx.lineTo(620, 360);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#60676C'; // asphalt surface
    ctx.beginPath();
    ctx.moveTo(48, 360);
    ctx.lineTo(260, 208);
    ctx.lineTo(380, 208);
    ctx.lineTo(592, 360);
    ctx.closePath();
    ctx.fill();

    // Subtle asphalt grain
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 60; i += 1) {
      const x = 90 + rand() * 460;
      const y = 225 + rand() * 130;
      ctx.fillRect(x, y, 3, 2);
    }

    // Cream center marking strip
    ctx.fillStyle = '#F3EFD6';
    ctx.beginPath();
    ctx.moveTo(317, 208);
    ctx.lineTo(323, 208);
    ctx.lineTo(333, 360);
    ctx.lineTo(305, 360);
    ctx.closePath();
    ctx.fill();

    // Potholes / unfinished patch for before evidence and reference photos
    const isBefore = kind.includes('before') || kind === 'road-unfinished';
    if (isBefore) {
      ctx.fillStyle = '#8C6D48';
      ctx.beginPath();
      ctx.moveTo(330, 252);
      ctx.lineTo(438, 256);
      ctx.lineTo(560, 360);
      ctx.lineTo(326, 360);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6B5236';
      ctx.beginPath();
      ctx.ellipse(452, 316, 30, 11, 0.04, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Subtle compacted lane variation for clean after photos
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.beginPath();
      ctx.moveTo(335, 215);
      ctx.lineTo(365, 215);
      ctx.lineTo(495, 360);
      ctx.lineTo(455, 360);
      ctx.closePath();
      ctx.fill();
    }
  }

  return canvas.toDataURL('image/png');
}

const cache = new Map();

export function makeSampleDataUrl(kind = 'road-clean', variant = 0) {
  const key = `${kind}:${variant}`;
  if (!cache.has(key)) cache.set(key, drawSample(kind, variant));
  return cache.get(key);
}

export function makeSamplePhotoObjects(kind = 'road-clean', count = 2, startVariant = 0) {
  const list = [];
  for (let i = 0; i < count; i += 1) {
    const dataUrl = makeSampleDataUrl(kind, startVariant + i);
    list.push({
      id: `sample_${kind}_${startVariant + i}`,
      name: `sample-${kind}-${startVariant + i + 1}.png`,
      type: 'image/png',
      size: Math.round((dataUrl.length * 3) / 4),
      dataUrl,
      isSample: true,
    });
  }
  return list;
}

export function kindForTask(task) {
  const text = `${task?.title || ''} ${task?.description || ''}`.toLowerCase();
  if (text.includes('tap') || text.includes('water') || text.includes('pipeline')) return 'tap';
  if (text.includes('soak')) return 'soakpit';
  if (text.includes('drain') || text.includes('desilt')) return 'drain';
  return 'road-clean';
}
