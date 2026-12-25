/* Quiet Streams: one generative drawing per project, grown from the project's name.
   A seeded noise field steers a few hundred thin strands from the right edge towards the left,
   the way small streams gather into one flow. Strands that meet bunch into darker channels, the rest thin out
   before they reach the text side. Same name, same drawing, on every device.
   Cost: drawn once per name, size and theme (a few milliseconds), then kept as an image. Nothing animates. */

const cache = new Map();

function rng(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (const c of seedText) { h = Math.imul(h ^ c.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* smooth value noise on a seeded lattice */
function noise2(rand) {
  const N = 256, perm = new Uint8Array(N * 2), val = new Float32Array(N);
  for (let i = 0; i < N; i++) { perm[i] = i; val[i] = rand(); }
  for (let i = N - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < N; i++) perm[i + N] = perm[i];
  const s = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
    const v = (i, j) => val[perm[perm[X + i] + Y + j]];
    const u = s(xf), w = s(yf);
    return (v(0, 0) * (1 - u) + v(1, 0) * u) * (1 - w) + (v(0, 1) * (1 - u) + v(1, 1) * u) * w;
  };
}

/* returns a data URL; hue is the project's own colour */
export function streams(name, { w = 720, h = 360, hue = 255, light = false } = {}) {
  const key = [name, w, h, hue, light].join('|');
  if (cache.has(key)) return cache.get(key);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const rand = rng('multiflow:' + name);
  const n = noise2(rand);
  /* every project gets its own temperament: how wide the field turns, how fine, which way it leans */
  const scale = 0.0026 + rand() * 0.0022, turn = 1.6 + rand() * 1.8, lean = Math.PI + (rand() - 0.5) * 0.7;
  const count = 220 + ((rand() * 80) | 0), steps = 170, step = 3.2;
  const sat = light ? 55 : 60, lum = light ? 42 : 72;
  g.lineCap = 'round';
  for (let k = 0; k < count; k++) {
    /* start along the right edge, a few from the top and bottom so the field reads as a basin */
    let x = w * (0.72 + rand() * 0.34), y = h * (-0.1 + rand() * 1.2);
    const weight = 0.35 + rand() * rand() * 1.4;
    g.beginPath(); g.moveTo(x, y);
    let len = 0;
    for (let s = 0; s < steps; s++) {
      const a = lean + (n(x * scale, y * scale) - 0.5) * turn * 2 + (n(x * scale * 3.1 + 40, y * scale * 3.1) - 0.5) * 0.5;
      x += Math.cos(a) * step; y += Math.sin(a) * step;
      if (x < -20 || y < -20 || y > h + 20) break;
      g.lineTo(x, y); len++;
    }
    if (len < 8) continue;
    /* strands fade as they travel left, so the words in front stay clear */
    const grad = g.createLinearGradient(w, 0, w * 0.25, 0);
    grad.addColorStop(0, `hsla(${hue} ${sat}% ${lum}% / ${light ? 0.26 : 0.2})`);
    grad.addColorStop(1, `hsla(${hue} ${sat}% ${lum}% / 0)`);
    g.strokeStyle = grad; g.lineWidth = weight;
    g.stroke();
  }
  const url = cv.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
