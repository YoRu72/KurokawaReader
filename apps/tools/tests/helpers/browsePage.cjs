// The Manga section in the built app (dist/), for tests/mangabrowse.cjs: a made-up AniList of invented works, the made-up
// engine (mangaFake.cjs), the two other catalogues empty, covers drawn here. Nothing leaves the machine. `answer`, `cover`:
// other answers and pictures (screenshots of a picture run use them). `away`: the catalogues do not answer (p.away.off).
// `online`: what the page is told of the network. Left out, it is what the machine has: a container with nothing but its own
// address says «not connected», and then the app's own upkeep (ratings, gaps in the library) asks nobody; GitHub's machine
// says «connected», and it does. A test that counts questions or redrawings says which it means.
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib'); const { mangaFake } = require('./mangaFake.cjs');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }); s.listen(0, '127.0.0.1', () => res(s)); });

/* ---------- a picture ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const part = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
function png(w, h, n) {
  const raw = Buffer.alloc((w * 3 + 1) * h), a = [(n * 53) % 160 + 40, (n * 97) % 130 + 40, (n * 31) % 170 + 50]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, k = 1 - 0.6 * y / h, d = ((x / 12 | 0) + (y / 12 | 0)) % 2 ? 1 : 0.88; raw[o] = a[0] * k * d; raw[o + 1] = a[1] * k * d; raw[o + 2] = a[2] * k * d; }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', ih), part('IDAT', zlib.deflateSync(raw, { level: 6 })), part('IEND', Buffer.alloc(0))]);
}

/* ---------- a made-up AniList ---------- */
const NAMES = ['Lantern Street', 'Salt Meridian', 'The Clockmaker of Ninth Hill', 'Paper Foxes', 'Winter Orchard', 'Iron Ferry', 'Moss and Thunder', 'Quiet Cartographer', 'The Last Tea House on the Mountain Road Before the Long Bridge', 'Glass Harvest', 'Copper Moon', 'Driftwood Kings', 'Seventh Bell', 'Night Market Atlas', 'Hollow Reed', 'Ember Parade', 'Blue Lathe', 'Tidewater Letters', 'Snowblind Choir', 'Marrow Garden'];
const CC = ['JP', 'KR', 'JP', 'JP', 'CN'], GENRES = [['Drama', 'Mystery'], ['Action', 'Fantasy'], ['Comedy', 'Slice of Life'], ['Horror', 'Psychological'], ['Romance', 'Drama']];
const mk = (i, x = {}) => ({ id: 100 + i, idMal: 7000 + i, title: { romaji: NAMES[i % 20], english: NAMES[i % 20], native: `作品${i}`, userPreferred: NAMES[i % 20] }, synonyms: [], coverImage: { large: `https://s4.anilist.co/made/${i}.png`, extraLarge: `https://s4.anilist.co/made/${i}.png` }, bannerImage: i % 4 ? `https://s4.anilist.co/banner/${i}.png` : null, format: 'MANGA', status: i % 3 ? 'RELEASING' : 'FINISHED', chapters: i % 3 ? null : 24, volumes: null, countryOfOrigin: CC[i % 5], startDate: { year: 2004 + i }, genres: GENRES[i % 5], averageScore: 60 + (i * 7) % 35, popularity: 90000 - i * 1000, isAdult: false, siteUrl: `https://anilist.co/manga/${100 + i}`, tags: [], staff: { edges: [{ role: 'Story & Art', node: { name: { full: i ? `Author ${i}` : 'Lena Moss', native: null, alternative: [] } } }] },
  description: `The synopsis of the work: a street, a key, and somebody who comes back after a long time away. ${'It goes on for a while, so that it has to be cut somewhere. '.repeat(3)}`, ...x });
const WORKS = NAMES.map((_, i) => mk(i));
const named = (romaji) => ({ romaji, english: romaji, native: null, userPreferred: romaji });
WORKS.push(mk(40, { title: named('After Closing Time'), isAdult: true, genres: ['Hentai'], popularity: 95000, averageScore: 88 }), mk(41, { title: named('Lantern Street: After School'), popularity: 94000, tags: [{ name: 'Doujinshi', rank: 90 }] }),
  // (Two works of one name, one kind and one year, by two people.)
  ...[42, 43].map((i) => mk(i, { title: named('Twin Harbors'), countryOfOrigin: 'JP', startDate: { year: 2019 }, popularity: 40 - i / 2, tags: [] })));
/** What AniList would answer: the rows of Discover, a search (its words, country, genres, format), one work. */
function answer(query, v) {
  const by = (list, x) => list.filter(x); const plain = by(WORKS, (w) => !w.isAdult);
  if (/trending: Page/.test(query)) { const l = /isAdult: false/.test(query) ? plain : WORKS; const top = [...l].sort((a, b) => b.popularity - a.popularity); return { trending: { media: top.slice(0, 20) }, popular: { media: top.filter((w) => w.status === 'RELEASING') }, top: { media: [...l].sort((a, b) => b.averageScore - a.averageScore) }, fresh: { media: [...top].reverse() } }; }
  if (/MediaListCollection/.test(query)) return { MediaListCollection: { lists: [] } };
  const vals = (re) => Object.entries(v).filter(([k]) => re.test(k)).flatMap(([, x]) => x);
  const find = (q) => { const id = v.id, ids = v.ids, s = String(q ?? '').toLowerCase(), c = vals(/^(countryOfOrigin_in|origin)/), not = vals(/^countryOfOrigin_not_in/), g = vals(/^(genre_in|genres)/), adult = vals(/^(isAdult|adult)/)[0]; const l = by(WORKS, (w) => (id ? w.id === id : true) && (ids ? ids.includes(w.id) || ids.includes(w.idMal) : true) && (!s || w.title.romaji.toLowerCase().includes(s)) && (!c.length || c.includes(w.countryOfOrigin)) && !not.includes(w.countryOfOrigin) && (!g.length || g.some((x) => w.genres.includes(x))) && (adult === undefined ? true : w.isAdult === adult)); return { pageInfo: { hasNextPage: false, total: l.length }, media: l }; };
  const out = {}; for (const m of query.matchAll(/\b(p\d+|Page)(?::\s*Page)?\(/g)) out[m[1]] = find(m[1] === 'Page' ? v.q : v[`search${m[1].slice(1)}`] ?? v[`s${m[1].slice(1)}`]); return out;
}

async function open(br, base, o = {}) {
  const { lang = 'en', pc = false, scale = 1, engine = {}, seed = {}, records = [], init = '', at = '/manga', reduce = true } = o;
  const ctx = await br.newContext({ viewport: pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }, deviceScaleFactor: scale, locale: lang === 'en' ? 'en-US' : lang, reducedMotion: reduce ? 'reduce' : 'no-preference', ...(pc ? {} : { hasTouch: true, isMobile: true }) });
  const asked = [], net = { off: false }, away = { off: !!o.away }; const say = o.answer ?? answer;
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const q = r.request(), u = new URL(q.url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }; if (net.off) return r.abort('internetdisconnected').catch(() => undefined); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (away.off && /anilist|mangadex|mangabaka/.test(u.host)) return r.fulfill({ status: 500, headers: cors, body: '' }).catch(() => undefined); const json = (x) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(x) }).catch(() => undefined);
    if (u.host === 'graphql.anilist.co') { const b = JSON.parse(q.postData() || '{}'); asked.push({ query: b.query, v: b.variables ?? {} }); if (/^\s*mutation/.test(b.query)) throw new Error('a change of the list was sent'); return json({ data: await say(b.query, b.variables ?? {}) }); }
    if (u.host === 'api.mangadex.org') { asked.push({ md: u.pathname + u.search }); return json({ result: 'ok', response: 'collection', data: [], limit: 1, offset: 0, total: 0 }); } if (u.host === 'api.mangabaka.org') { asked.push({ mb: u.pathname + u.search }); return json({ status: 200, data: [], pagination: { count: 0, next: null } }); }
    const pic = o.cover?.(u.href); if (pic) return r.fulfill({ status: 200, contentType: 'image/jpeg', headers: cors, body: pic }).catch(() => undefined); const m = /^\/(made|banner)\/(\d+)\.png$/.exec(u.pathname); if (m) return r.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: m[1] === 'made' ? png(120, 180, +m[2]) : png(480, 101, +m[2]) }).catch(() => undefined);
    return r.fulfill({ status: 404, body: '' }).catch(() => undefined);
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.errs = []; p.asked = asked; p.net = net; p.away = away; p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
  await p.addInitScript(([l, s]) => { if (localStorage.getItem('made')) return; localStorage.setItem('made', '1'); window.__ktAlScale = 0.05; for (const [k, v] of Object.entries({ 'kr.lang': l, 'kt.settings': JSON.stringify({ addons: ['manga'] }), 'kt.update.lastCheck': String(Date.now()), 'kt.pc.starter': '1', 'kt.onboarded': '1', ...s })) localStorage.setItem(k, v); }, [lang, seed]);
  if (o.online !== undefined) await p.addInitScript((on) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => on }), o.online);
  await p.addInitScript(`window.__ktAlScale = 0.05; window.__ktMangaEngine = (${mangaFake.toString()})(${JSON.stringify(engine)});${init}`);
  // (`records`: what the app's own store holds before it starts; put there from a page of the same address that is not the app.)
  if (records.length) { await ctx.route(`${base}made.html`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })); await p.goto(`${base}made.html`); await p.evaluate((l) => new Promise((res, rej) => { const q = indexedDB.open('kurokawa-tools', 1); q.onupgradeneeded = () => { q.result.createObjectStore('meta'); q.result.createObjectStore('files'); q.result.createObjectStore('history', { keyPath: 'id' }); }; q.onerror = () => rej(q.error); q.onsuccess = () => { const t = q.result.transaction('meta', 'readwrite'); for (const [k, v] of l) t.objectStore('meta').put(v, k); t.oncomplete = () => { q.result.close(); res(); }; t.onerror = () => rej(t.error); }; }), records); }
  await p.goto(`${base}#${at}`);
  p.engine = (f, a) => p.evaluate(`(${f})(window.__ktMangaEngine, ${JSON.stringify(a ?? null)})`); p.go = async (to) => { await p.evaluate((x) => { location.hash = `#${x}`; }, to); }; p.shut = () => ctx.close(); return p;
}
/** What does not fit the page's width, and on a phone what is too small for a finger. */
const fits = (p, root = '.manga-view') => p.evaluate((sel) => {
  const bad = [], w = document.documentElement.clientWidth, pc = document.documentElement.classList.contains('pc'); if (document.documentElement.scrollWidth > w + 1) bad.push(`page ${document.documentElement.scrollWidth}`);
  for (const el of document.querySelectorAll(`${sel} *`)) {
    if (el.closest('.kc-row, .mgs-tabs, .mnm-letters, .mnm-o, .mpr-chips, .mpr-more, .mf-chosen, svg, .mgs-art, .mgs-hero-back, .ml-tabs, .mgd-flags, .mgd-sr')) continue; const r = el.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue; if (r.left < -1 || r.right > w + 1) bad.push(`${el.className || el.tagName} ${r.left | 0}…${r.right | 0}`);
    const tall = Math.max(r.height, ...['::before', '::after'].map((x) => { const c = getComputedStyle(el, x); return c.position === 'absolute' && c.content !== 'none' && c.pointerEvents !== 'none' ? parseFloat(c.height) || 0 : 0; })); /* (an unseen edge laid round a control is hit by a finger too) */ if (!pc && el.matches('button, input, a[href], summary') && !el.closest('.mgs-card, .mgs-hero-text, .mf-chip, .mnm-row a') && Math.round(tall) < 48) { const l = el.closest('label')?.getBoundingClientRect(); if (!l || l.height < 48) bad.push(`${(el.className || el.tagName)} ${Math.round(tall)} high`); }
  } return [...new Set(bad)].slice(0, 8);
}, root);
module.exports = { serve, open, fits, answer, mk, WORKS, png };
