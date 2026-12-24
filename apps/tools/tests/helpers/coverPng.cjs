// Covers for tests that need a real picture (the app takes no other for a cover): nothing licensed is kept here.
/** A drawn cover as a PNG: a ground, a disc, a band. */
const pngs = new Map(); const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
function png(n) {
  if (pngs.has(n)) return pngs.get(n); const w = 340, h = 510, raw = Buffer.alloc((w * 3 + 1) * h), hue = (x) => [0, 8, 4].map((k) => { const a = (k + (x % 360) / 30) % 12; return Math.round(255 * (0.45 - 0.32 * Math.max(-1, Math.min(a - 3, 9 - a, 1)))); }), A = hue(n * 47), B = hue(n * 47 + 80), C = hue(n * 47 + 200);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = (x - 170) ** 2 + (y - 200) ** 2 < (60 + (n % 70)) ** 2 ? B : y > 400 ? C : A, i = y * (w * 3 + 1) + 1 + x * 3, f = 0.7 + (0.3 * ((y + (n % 7) * 9) % 90)) / 90; for (let k = 0; k < 3; k++) raw[i + k] = c[k] * f; }
  const part = (t, d) => { const l = Buffer.alloc(4), e = Buffer.alloc(4), b = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([l, b, e]); }; const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const out = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', require('node:zlib').deflateSync(raw, { level: 1 })), part('IEND', Buffer.alloc(0))]); pngs.set(n, out); return out;
}
/** The page thinks it has a network: a test may run where there is none, and then nothing is asked for. */
const HERE = () => { const was = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine'); Object.defineProperty(Navigator.prototype, 'onLine', { ...was, get: () => true }); };
module.exports = { png, HERE };
