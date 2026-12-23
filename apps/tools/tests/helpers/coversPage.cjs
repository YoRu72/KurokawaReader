// The covers' page in the built app, for tests/mangacovers.cjs: the app's own shell and styles from dist/, the page's code
// bundled from src/, the two catalogues answered by coversFake.cjs, and every picture drawn here — stripes that have
// exactly the looks (the difference hash) the catalogue says the real one has, so what belongs together is found.
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib'); const esbuild = require('esbuild');
const F = require('./coversFake.cjs'); const ROOT = path.join(__dirname, '..', '..'); const DIST = path.join(ROOT, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }); s.listen(0, () => res(s)); });

/* ---------- a picture ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const part = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = rgb(x, y); const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', ih), part('IDAT', zlib.deflateSync(raw, { level: 6 })), part('IEND', Buffer.alloc(0))]);
}
/** 9 × 8 greys whose neighbours differ as the hash says, tinted by `hue`. */
function draw(hash, w, h, hue) {
  const bits = [...hash].flatMap((c) => { const n = parseInt(c, 16); return [8, 4, 2, 1].map((b) => (n & b ? 1 : 0)); }); const g = [];
  for (let y = 0; y < 8; y++) { const row = [0]; for (let x = 0; x < 8; x++) row.push(row[x] + (bits[y * 8 + x] ? 1 : -1)); const lo = Math.min(...row), hi = Math.max(...row); g.push(row.map((v) => 50 + (v - lo) / Math.max(1, hi - lo) * 150)); }
  const t = [hue * 40 % 60, hue * 25 % 50, hue * 70 % 55]; return png(w, h, (x, y) => { const v = g[Math.min(7, y * 8 / h | 0)][Math.min(8, x * 9 / w | 0)]; return [v + t[0] | 0, v + t[1] | 0, v + t[2] | 0]; });
}
const SIZE = { small: [160, 240], big: [340, 510], full: [900, 1350] }; const made = new Map();
/** What each address shows: which work, volume and language, how large, and the looks it has. */
const PICS = new Map(); const near = (k, vol, lang) => F.DATA[k].mbImages.find((m) => m[1] === vol && m[2] === 'volume' && m[3] === lang && m[4] !== 'Digital Cover');
const rnd = (s) => { let a = 2166136261; for (const c of s) a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; let o = ''; for (let i = 0; i < 16; i++) { a = Math.imul(a ^ (a >>> 13), 1540483477) >>> 0; o += (a >>> 28).toString(16); } return o; };
for (const k of Object.keys(F.DATA)) {
  for (const [vol, lang, file] of F.DATA[k].mdCovers) { const twin = k === 'be' && vol === '14' ? F.DATA.be.mbImages.find((m) => m[1] === '14' && m[4] === 'Digital Cover') : near(k, vol, lang); PICS.set(`md/${file}`, { k, vol, lang, hash: twin?.[6] ?? rnd(file) }); }
  for (const [id, vol, type, lang, , , hash] of F.DATA[k].mbImages) PICS.set(`mb/${id}`, { k, vol, lang, type, hash: hash ?? rnd(String(id)) });
  const one = near(k, '1', 'ja'); PICS.set(`al/${k}`, { k, vol: '1', lang: 'ja', hash: one?.[6] ?? rnd(k) });
}
function pictureOf(url) {
  const u = new URL(url); let key, size = 'full', m;
  if (u.hostname === 'uploads.mangadex.org' && (m = /\/([^/]+?)(?:\.(256|512)\.jpg)?$/.exec(u.pathname))) { key = `md/${m[1]}`; size = m[2] === '256' ? 'small' : m[2] ? 'big' : 'full'; }
  else if (u.hostname === 'cdn.mangabaka.dev' && (m = /\/x(\d+)@\d\/mb(\d+)$/.exec(u.pathname))) { key = `mb/${m[2]}`; size = m[1] === '350' ? 'big' : 'small'; }
  else if (u.hostname === 'images.mangabaka.dev' && (m = /\/mb(\d+)$/.exec(u.pathname))) key = `mb/${m[1]}`;
  else if (u.hostname === 's4.anilist.co' && (m = /\/([a-z]+)\.jpg$/.exec(u.pathname))) { key = `al/${m[1]}`; size = 'big'; }
  const p = key && PICS.get(key); return p ? { ...p, size, key } : null;
}
const stand = (p) => { const id = `${p.key}|${p.size}`; if (!made.has(id)) { const wide = p.type === 'banner'; const [w, h] = SIZE[p.size]; made.set(id, draw(p.hash, wide ? h * 2 : w, h, Number(p.vol) || 0)); } return made.get(id); };

/* ---------- the page ---------- */
let bundle = null;
async function code() {
  bundle ??= (await esbuild.build({ stdin: { contents: `
    export { openCovers, setCoverEngine, langName } from './src/views/manga/covers'; export { coverName } from './src/views/manga/coverSave'; export { openPictures } from './src/views/pictureViewer';
    export { chosenCover, coverUrlOf } from './src/manga/coverSet'; export { goBack } from './src/ui/backnav'; import { loadLang, loadRest, getLang } from './src/i18n'; export const ready = () => loadLang(getLang()).then(loadRest);`, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: '__mc', platform: 'browser', target: 'es2022', define: { 'import.meta.url': '"/"' }, banner: { js: 'globalThis.__ktKeep = globalThis.__ktLazy;' }, footer: { js: 'globalThis.__ktLazy = globalThis.__ktKeep;' /* the app loads its own chunks */ }, logLevel: 'error' })).outputFiles[0].text;
  return bundle;
}
/** A page of the app with the covers' code beside it. `real(p)`: another picture in place of the drawn one (or null).
 *  `net`: what was asked and what fails: { asked: [], down: (url) => boolean, change: (url, body) => body }. */
async function open(br, base, { lang = 'en', pc = false, real, net = { asked: [] }, scale = 1, size, before, dark = false } = {}) {
  const ctx = await br.newContext({ viewport: size ?? (pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }), deviceScaleFactor: scale, colorScheme: dark ? 'dark' : 'light', locale: lang === 'en' ? 'en-US' : lang, ...(pc ? {} : { hasTouch: true, isMobile: true }) });
  if (pc) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.replace(/\/$/, '') });
  const cors = { 'access-control-allow-origin': '*' };
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const url = r.request().url(); net.asked.push(url); if (net.down?.(url)) return r.abort(); if (net.wait) await net.wait(url);
    if (url.startsWith('https://graphql.anilist.co')) { const id = JSON.parse(r.request().postData() || '{}').variables?.id; const k = Object.keys(F.DATA).find((x) => F.DATA[x].al === id); return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ data: { Media: k ? { coverImage: { large: F.work(k).cover, extraLarge: F.work(k).cover } } : null } }) }); }
    const a = F.answer(url); if (a) return r.fulfill({ status: a.status, headers: cors, contentType: 'application/json', body: net.change ? net.change(url, a.body) : a.body });
    const p = pictureOf(url); if (p) { const b = real?.(p); return r.fulfill({ status: 200, headers: cors, contentType: b ? 'image/jpeg' : 'image/png', body: b ?? stand(p) }); }
    return r.fulfill({ status: 404, headers: cors, body: '' });
  });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); p.net = net;
  await p.addInitScript((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); }, lang);
  await p.goto(`${base}#/`); await p.waitForSelector('.downloads-view'); if (before) await p.evaluate(before);
  await p.addScriptTag({ content: await code() }); await p.evaluate(() => window.__mc.ready()); return p;
}
/** Until nothing is waited for: everybody has answered, the covers on the screen are drawn and looked at. */
const settled = (p) => p.waitForFunction(() => { const n = document.querySelector('.mc-chip[data-key="all"]')?.textContent; const s = (window.__still ??= { n, at: performance.now() }); if (s.n !== n) { s.n = n; s.at = performance.now(); } if (performance.now() - s.at < 700) return false; const w = document.querySelector('.mc-wait'); const b = document.querySelector('.mc .mc-body')?.getBoundingClientRect(); return w && w.hidden && b && [...document.querySelectorAll('.mc-card')].filter((c) => { const r = c.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom; }).every((c) => c.classList.contains('in') || c.classList.contains('fail')); }, null, { timeout: 30000 });

/* ---------- fingers ---------- */
/** Real touches, sent the way a screen sends them. */
async function fingers(p) {
  const cdp = await p.context().newCDPSession(p); const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) }); const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  return {
    /** From one place to another in `ms`; `mid` is called half way with the finger down; `hold` rests before it lifts. */
    async drag(a, b, { ms = 160, steps = 10, mid, hold = 0 } = {}) { await send('touchStart', [a]); for (let i = 1; i <= steps; i++) { await nap(ms / steps); await send('touchMove', [[a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]]); if (mid && i === (steps >> 1)) await mid(); } if (hold) await nap(hold); await send('touchEnd', []); },
    async tap(a, times = 1) { for (let i = 0; i < times; i++) { await send('touchStart', [a]); await nap(30); await send('touchEnd', []); if (i < times - 1) await nap(90); } },
    async pinch([x, y], from, to, { steps = 10 } = {}) { const at = (d) => [[x - d / 2, y], [x + d / 2, y]]; await send('touchStart', at(from)); for (let i = 1; i <= steps; i++) { await nap(16); await send('touchMove', at(from + (to - from) * i / steps)); } await send('touchEnd', []); },
  };
}
module.exports = { serve, open, settled, fingers, F, pictureOf };
