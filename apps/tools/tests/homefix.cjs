// Shared fixtures of the home tests (homehero, homerows, homescrub): a static server for dist/, generated pictures (PNG
// backdrops in bright gradients with shapes, SVG logos with made-up names), made-up catalogue titles, and the routes that
// answer every request of the page here (nothing real is reached).
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

// ---- PNG
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
/** A PNG of w x h whose pixel (x, y) is `px(x, y)` → [r, g, b]. */
function png(w, hgt, px) {
  const raw = Buffer.alloc((w * 3 + 1) * hgt);
  for (let y = 0; y < hgt; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y); const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(hgt, 4); ih[8] = 8; ih[9] = 2; ih[10] = 0; ih[11] = 0; ih[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hsl = (h, s, l) => { s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)); };
// (Cool, bright hues only: teal, blue, violet, magenta, green.)
const HUES = [190, 215, 260, 300, 150, 235, 330, 175];
/** A backdrop: a diagonal gradient between two cool hues, a soft disc of light and a band, 480 x 270. */
const backdropCache = new Map();
function backdrop(i) {
  if (backdropCache.has(i)) return backdropCache.get(i);
  const h1 = HUES[i % HUES.length], h2 = (h1 + 40) % 360; const W = 480, H = 270; const cx = 320 + (i % 3) * 30, cy = 110;
  const b = png(W, H, (x, y) => { const t = (x / W) * 0.6 + (y / H) * 0.4; let [r, g, bl] = hsl(h1 + (h2 - h1) * t, 70, 58 - 34 * t); const d = Math.hypot(x - cx, y - cy); if (d < 70) { const k = 1 - d / 70; r += (255 - r) * k * 0.45; g += (255 - g) * k * 0.45; bl += (255 - bl) * k * 0.45; } if (Math.abs(y - 0.8 * x + 60) < 6) { r *= 0.7; g *= 0.7; bl *= 0.7; } return [r | 0, g | 0, bl | 0]; });
  backdropCache.set(i, b); return b;
}
/** A solid PNG (the fade test reads its colour back). */
const solid = (rgb) => png(64, 36, () => rgb);
const NAMES = ['Glass Harbour', 'The Quiet Orbit', 'Northbound Lanterns', 'Saltwater Kings', 'Paper Comets', 'Echo Valley', 'Midnight Cartography', 'The Ninth Tide', 'Velvet Static', 'Hollow Meridian', 'Lumen Street', 'Cinder Atlas', 'Blue Hour Club', 'Iron Orchard'];
/** A logo: the made-up name in heavy letters, white with a dark edge, on transparent. */
const logo = (i) => `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="120" viewBox="0 0 560 120"><text x="0" y="74" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="50" fill="#fff" stroke="#0b1020" stroke-width="2" letter-spacing="-1">${NAMES[i % NAMES.length].toUpperCase()}</text><rect x="2" y="92" width="${120 + (i % 4) * 40}" height="8" rx="4" fill="hsl(${HUES[i % HUES.length]},80%,70%)"/></svg>`;
/** A made-up catalogue title; even ones have a logo, odd ones none (the name stands in). */
const TV = (i, type, extra = {}) => ({ id: `tt3${type === 'movie' ? 1 : 0}000${i}`, imdb_id: `tt3${type === 'movie' ? 1 : 0}000${i}`, type, name: `${NAMES[i % NAMES.length]}${type === 'movie' ? '' : ''}`, poster: `https://img.example/poster/${i}.png`, background: `https://img.example/bg/${i}.png`, ...(i % 2 === 0 ? { logo: `https://img.example/logo/${i}.svg` } : {}), releaseInfo: '2024', imdbRating: (7 + (i % 3) * 0.4).toFixed(1), genres: ['Drama', 'Mystery'], runtime: '52 min', status: type === 'series' ? 'Continuing' : undefined, description: 'A long synopsis that keeps going so that it needs more than three lines on the hero: a harbour town, a missing lighthouse keeper, a map drawn in salt, and a family that keeps its secrets folded in paper boats sent out every night.', ...extra });

/** Answers every request of a page (or a context): the app from dist, the pictures generated, the catalogue made up. */
async function routes(target, o = {}) {
  const n = o.count ?? 14;
  await target.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith('http://127.0.0.1:')) return r.continue(); return r.fulfill({ status: 404, headers: cors, body: '' }); });
  await target.route('https://img.example/**', (r) => {
    const u = new URL(r.request().url()); const [, kind, file] = u.pathname.split('/'); const i = parseInt(file, 10) || 0;
    if (kind === 'missing') return r.fulfill({ status: 404, headers: cors, body: '' });
    if (kind === 'logo') return r.fulfill({ headers: cors, contentType: 'image/svg+xml', body: logo(i) });
    if (kind === 'solid') { const [rr, g, b] = file.replace('.png', '').split('-').map(Number); return r.fulfill({ headers: cors, contentType: 'image/png', body: solid([rr, g, b]) }); }
    if (o.slowArt && kind === 'bg') return setTimeout(() => r.fulfill({ headers: cors, contentType: 'image/png', body: backdrop(i) }), o.slowArt);
    return r.fulfill({ headers: cors, contentType: 'image/png', body: backdrop(kind === 'poster' ? i + 3 : i) });
  });
  const answer = (r) => { const u = r.request().url(); const type = u.includes('/movie/') ? 'movie' : 'series'; const off = type === 'movie' ? 7 : 0; const metas = Array.from({ length: n }, (_, i) => TV(i + off, type, o.meta ? o.meta(i + off, type) : {})); r.fulfill({ headers: cors, json: { metas } }); };
  await target.route('https://cinemeta-catalogs.strem.io/**', answer);
  await target.route('https://v3-cinemeta.strem.io/**', (r) => r.fulfill({ headers: cors, json: { meta: TV(1, 'series') } }));
}
/** AniList answered here (the anime home): trending, airing, season, top, films; studios and tile art counted. */
const now = Math.floor(Date.now() / 1000);
const media = (i, extra = {}) => ({ id: 100 + i, idMal: null, title: { romaji: NAMES[i % NAMES.length], english: NAMES[i % NAMES.length], native: null, userPreferred: NAMES[i % NAMES.length] }, synonyms: [], coverImage: { large: `https://img.example/poster/${i}.png`, extraLarge: `https://img.example/poster/${i}.png`, color: '#446688' }, bannerImage: `https://img.example/bg/${i}.png`, format: i % 5 ? 'TV' : 'MOVIE', status: 'RELEASING', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026 }, genres: ['Action', 'Drama'], averageScore: 70 + (i % 20), popularity: 1000, isAdult: false, siteUrl: `https://anilist.co/anime/${100 + i}`, nextAiringEpisode: { airingAt: now + 5 * 86400, episode: (i % 4) + 1 }, mediaListEntry: null, description: 'A made-up show.', duration: 24, studios: { nodes: [{ id: 7, name: 'Studio Seven' }] }, prequels: { edges: [] }, ...extra });
async function anilist(target, counts = {}) {
  await target.route('https://graphql.anilist.co/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: cors, body: '' });
    const q = JSON.parse(r.request().postData() || '{}').query || ''; let data;
    if (q.includes('trending:')) data = { trending: { media: Array.from({ length: 12 }, (_, i) => media(i)) }, airing: { media: Array.from({ length: 10 }, (_, i) => media(i + 20)) }, season: { media: Array.from({ length: 10 }, (_, i) => media(i + 40)) }, top: { media: Array.from({ length: 10 }, (_, i) => media(i + 60)) }, movies: { media: Array.from({ length: 8 }, (_, i) => media(i + 80, { format: 'MOVIE' })) } };
    else if (/studios\(sort: \[FAVOURITES_DESC\]\) \{[^{}]*media\(/.test(q)) { counts.studios = (counts.studios ?? 0) + 1; data = { Page: { studios: [] } }; for (let i = 0; i < 12; i++) data.Page.studios[i] = { id: i + 1, name: `Made-up Studio ${i}`, isAnimationStudio: true, favourites: 100, media: { nodes: [{ bannerImage: `https://img.example/bg/${i}.png`, coverImage: { extraLarge: `https://img.example/poster/${i}.png`, color: '#335577' } }] } }; }
    else if (/: Page\(perPage: 1\)/.test(q)) { counts.art = (counts.art ?? 0) + 1; data = {}; for (const m of q.matchAll(/(a[A-Za-z0-9_]+): Page/g)) data[m[1]] = { media: [{ bannerImage: 'https://img.example/bg/3.png', coverImage: { extraLarge: 'https://img.example/bg/3.png', color: '#335577' } }] }; }
    else data = { Page: { pageInfo: { hasNextPage: false }, media: [] } };
    r.fulfill({ headers: cors, json: { data } });
  });
}
/** The app's settings and language put in place before the page starts. */
const boot = (lang, extra = {}) => ({ lang, extra });
async function prime(target, lang, extra = {}) {
  await target.addInitScript(({ l, x }) => {
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv'], lang: l, ...x })); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.tv.tab', 'discover'); localStorage.setItem('kt.anime.tab', 'discover');
    localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  }, { l: lang, x: extra });
}
async function open(br, o) {
  const ctx = await br.newContext(o.pc ? { viewport: { width: o.w, height: o.h }, deviceScaleFactor: o.dpr ?? 1, reducedMotion: 'no-preference' } : { viewport: { width: o.w, height: o.h }, hasTouch: true, isMobile: true, deviceScaleFactor: o.dpr ?? 1 });
  await routes(ctx, o); await prime(ctx, o.lang, o.settings ?? {});
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  return { ctx, p };
}
module.exports = { anilist, serve, cors, png, backdrop, solid, logo, TV, NAMES, routes, prime, open, boot, HUES };
