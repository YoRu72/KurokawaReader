// The manga reader in the built app's shell, for tests/mangareader.cjs: the shell and styles from dist/, the reader's code
// bundled from src/ over a made-up engine (workFake.cjs) whose pages are small pictures drawn here, one number each. The
// server can keep a page back, refuse it, or be a file on the device (a CBZ). Nothing leaves the machine; whatever goes to
// AniList is caught and counted. MANGA_PAGES=<folder> has real pages shown instead (never in the repository).
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib'); const esbuild = require('esbuild');
const { inject } = require('./workFake.cjs'); const { injectJobs } = require('./mangaJobsFake.cjs');
const ROOT = path.join(__dirname, '..', '..'), DIST = process.env.KT_DIST || path.join(ROOT, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

/* ---- a page: white, a dark frame, and its number as bars (n % 8 across, n / 8 down) ---- */
const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(data.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
const drawn = new Map();
function png(w, h, n) {
  const id = `${w}x${h}#${n}`; if (drawn.has(id)) return drawn.get(id); const raw = Buffer.alloc((w + 1) * h, 255); const mx = Math.round(w * 0.08), my = Math.round(Math.min(w, h) * 0.08), cell = Math.max(4, Math.floor((w - 2 * mx) / 10));
  for (let y = 0; y < h; y++) {
    const r = y * (w + 1); raw[r] = 0; if (y < my || y >= h - my) continue; const edge = y < my + 4 || y >= h - my - 4; if (edge) { raw.fill(20, r + 1 + mx, r + 1 + w - mx); continue; } raw.fill(20, r + 1 + mx, r + 5 + mx); raw.fill(20, r + w - mx - 3, r + 1 + w - mx);
    const row = Math.floor((y - my - cell / 2) / cell), full = Math.floor(n / 8), rest = n % 8; if (row >= 0 && (y - my - cell / 2) % cell < cell * 0.7) { const k = row < full ? 8 : row === full ? rest : 0; for (let i = 0; i < k; i++) raw.fill(90, r + 1 + mx + Math.round((i + 1) * cell), r + 1 + mx + Math.round((i + 1.7) * cell)); }
    if (h > 3000 && y % 500 < 6) raw.fill(0, r + 1 + mx, r + 1 + w - mx);
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; const out = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]); drawn.set(id, out); return out;
}
function cbz(files) {
  const parts = [], dir = []; let at = 0; for (const [name, data] of files) { const n = Buffer.from(name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc(data), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26); const d = Buffer.alloc(46); d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); d.writeUInt32LE(crc(data), 16); d.writeUInt32LE(data.length, 20); d.writeUInt32LE(data.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(at, 42); parts.push(h, n, data); dir.push(d, n); at += 30 + n.length + data.length; }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16); return Buffer.concat([...parts, cd, e]);
}

/** The server: `size(id, url, i)` a page's size, `hang` / `fail` (`id|url|i` → bool or a status), `slow` ms, `asked` what was fetched. */
function serve() {
  const S = { size: () => [340, 500], hang: () => false, fail: () => 0, slow: 0, asked: [], real: {}, files: {}, held: 0 };
  const server = http.createServer(async (q, r) => {
    const [p0, qs] = q.url.split('?'); let p = decodeURIComponent(p0); if (p === '/') p = '/index.html';
    if (p.startsWith('/pg/')) {
      const x = new URLSearchParams(qs), id = x.get('s'), url = x.get('c'), i = Number(x.get('i')), key = `${id}|${url}|${i}`; S.asked.push(key); if (S.hang(id, url, i)) { S.held++; r.on('close', () => { S.held--; }); return; } if (S.slow) await new Promise((k) => setTimeout(k, S.slow)); const bad = S.fail(id, url, i); if (bad) { r.writeHead(bad); r.end(); return; }
      const dir = S.real[`${id}|${url}`]; if (dir) { const l = fs.readdirSync(dir).filter((n) => /\.(?:jpe?g|png|webp)$/i.test(n)).sort(); const f = path.join(dir, l[i]); r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'image/jpeg', 'content-length': fs.statSync(f).size }); fs.createReadStream(f).pipe(r); return; }
      const [w, h] = S.size(id, url, i), b = png(w, h, i + 1); r.writeHead(200, { 'content-type': 'image/png', 'content-length': b.length, 'cache-control': 'no-store' }); r.end(b); return;
    }
    if (S.files[p]) { r.writeHead(200, { 'content-type': 'application/zip' }); r.end(S.files[p]); return; }
    const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  return new Promise((ok) => { server.listen(0, '127.0.0.1', () => { S.base = `http://127.0.0.1:${server.address().port}/`; S.close = () => { server.closeAllConnections?.(); server.close(); }; ok(S); }); });
}

let bundle = null;
const code = async () => (bundle ??= (await esbuild.build({ stdin: { contents: `
  export { openReader, render } from './src/views/manga/reader'; export { give } from './src/manga/readTable'; export { addToLibrary, setRead, placeOf, marksOf, libraryEntry, removeFromLibrary, choicesFor } from './src/manga/library';
  export { readerPrefs, setReaderPrefs, ownOf, setOwn } from './src/manga/readerPrefs'; export { startJobs, jobFor } from './src/manga/jobs'; export { setPrivateWork, setPrivateSource, isPrivate } from './src/manga/private'; export { setMangaPrefs } from './src/manga/prefs'; export { track } from './src/manga/sync'; export { watched } from './src/manga/updates'; export { infoOf, recount } from './src/manga/known'; export { openSite } from './src/views/manga/sitePage';
  import { loadLang, loadRest, getLang, t } from './src/i18n'; export { t }; export const ready = () => loadLang(getLang()).then(loadRest);
  import { goBack } from './src/ui/backnav'; /* (this bundle has layers of its own: Esc goes to them before the page's) */ document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && goBack('esc')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);`, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: '__mr', platform: 'browser', target: 'es2022', define: { 'import.meta.url': '"/"' }, loader: { '.css': 'text', '.woff2': 'empty', '.ttf': 'empty', '.otf': 'empty', '.wasm': 'empty', '.png': 'empty', '.glsl': 'empty' }, logLevel: 'error' })).outputFiles[0].text);

/** The engine's pages: addresses on the server above; a site's check and a refusal as set with `f.set`. */
const pagesOf = (base) => `(() => { const e = window.__ktMangaEngine, how = {}, set = e.set, err = (k, d) => Object.assign(new Error(k), { name: 'EngineError', kind: k, detail: d || {} }); e.set = (id, x) => { set(id, x); how[id] = Object.assign({}, how[id], x); };
  e.how = how; e.openPage = async (id) => { e.calls.push({ what: 'openPage', sourceId: id }); how[id] = Object.assign({}, how[id], { check: null }); return { passed: true }; };
  e.pages = async (id, url, signal) => { e.calls.push({ what: 'pages', sourceId: id, arg: url }); const s = e.all.find((x) => x.id === id), x = how[id] || {}; if (x.delay) await new Promise((ok) => setTimeout(ok, x.delay)); if (signal && signal.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError' }); if (x.check) throw err('needs-page', { url: s.home + '/' }); if (x.fail || (x.bad || []).includes(url)) throw err(x.fail || 'source-error');
    for (const w of s.works) for (const [lang, runs] of Object.entries(w.lists || {})) for (const [a, b] of runs) for (let n = a; n <= b + 1e-9; n = Math.round((n + 1) * 100) / 100) if (w.url + '/' + lang + '/' + n === url) { const k = (w.pages && w.pages[lang] && w.pages[lang][n]) || w.each || 4; return Array.from({ length: k }, (_, i) => ({ src: ${JSON.stringify(base)} + 'pg/?s=' + encodeURIComponent(id) + '&c=' + encodeURIComponent(url) + '&i=' + i })); } throw err('gone'); }; })();`;

async function open(br, S, { lang = 'en', pc = false, scale = 1, sources, prefs, storage = {}, jobs, size, /** What AniList answers, instead of nothing: (query, variables) => data; pictures by address. */ al, pic, /** An Android phone around it (phoneBars.cjs). */ bars } = {}) {
  const ctx = await br.newContext({ viewport: size ?? (pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }), deviceScaleFactor: scale, locale: lang === 'en' ? 'en-US' : lang, ...(pc ? {} : { hasTouch: true, isMobile: true }) });
  const told = []; await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { const u = r.request().url(); if (/graphql\.anilist\.co/.test(u)) told.push(r.request().postData() ?? ''); const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, b = pic?.(u); if (b) return r.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: b });
    if (al && /graphql\.anilist\.co/.test(u)) { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); const q = JSON.parse(r.request().postData() || '{}'); if (/^\s*mutation/.test(q.query)) throw new Error('a change of the list was sent'); return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ data: al(q.query, q.variables ?? {}) }) }); }
    return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }); });
  const p = await ctx.newPage(); p.ctx = ctx; p.told = told; p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.addInitScript(([l, st]) => { if (!/^http/.test(location.protocol) || localStorage.getItem('test.on')) return; localStorage.setItem('test.on', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); for (const [k, v] of Object.entries(st)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, [lang, { ...(prefs ? { 'kt.manga.reader': { hinted: true, ...prefs } } : { 'kt.manga.reader': { hinted: true } }), ...storage }]);
  await p.addInitScript(`${inject({ sources })}${pagesOf(S.base)}`); if (bars) await bars(p, 'KurokawaTools'); if (jobs) await p.addInitScript(injectJobs(jobs));
  p.load = async () => { if (p.url().startsWith(S.base)) await p.reload(); else await p.goto(`${S.base}#/`); /* (the same address once more would load nothing) */ await p.waitForSelector('.downloads-view'); /* (the app's own pages go on loading from where the app is, at every moment) */ await p.addScriptTag({ content: `window.__appLazy = window.__ktLazy;\n${await code()}\nif (window.__appLazy) window.__ktLazy = window.__appLazy;` }); await p.evaluate(() => window.__mr.ready()); }; await p.load();
  p.t = (k, v) => p.evaluate(([a, b]) => window.__mr.t(a, b), [k, v]); p.engine = (f, a) => p.evaluate(`(${f})(window.__ktMangaEngine, ${JSON.stringify(a ?? null)})`);
  p.read = async (work, chapter, x = {}) => { await p.evaluate(([w, c, o]) => { window.__mr.give({ work: w }); window.__mr.openReader({ work: w.key, chapter: c, ...o }); }, [work, chapter, x]); };
  p.shown = () => p.waitForFunction(() => window.__ktReader && document.querySelector('.mr-lay')?.hidden && window.__ktReader.viewer.itemKind === 'page', null, { timeout: 20000 });
  /** Where the reader is. */
  p.at = () => p.evaluate(() => { const r = window.__ktReader; if (!r) return null; const c = r.run.cur; return { ch: c.row.number, page: r.run.page, of: c.pages?.pages.length ?? 0, kind: r.viewer.itemKind, from: r.run.sourceOf(c), lang: c.way.lang, held: r.run.chapters.map((x) => x.row.number), mode: r.mode() }; });
  p.until = (f, a, ms = 15000) => p.waitForFunction(f, a, { timeout: ms }); p.say = (s) => p.locator(s).first().innerText();
  /** Until the pages stand and the reader has been told of the turn (its place, what was read: only then). */
  p.still = () => p.waitForFunction(() => window.__ktReader?.viewer?.idle !== false, null, { timeout: 8000 }).catch(() => undefined);
  p.go = async (n, by = 'ArrowDown') => { for (let i = 0; i < n; i++) { const was = await p.evaluate(() => window.__ktReader.viewer.itemKind + window.__ktReader.viewer.pagesShown); await p.keyboard.press(by); await p.waitForFunction((w) => window.__ktReader.viewer.itemKind + window.__ktReader.viewer.pagesShown !== w, was, { timeout: 8000 }).catch(() => undefined); await p.still(); } };
  return p;
}
const WORK = (x = {}) => ({ key: 'al:900', ids: { al: 900 }, titles: [{ text: 'Lantern Street', lang: 'en', kind: 'main' }], authors: ['Mira Halden'], format: 'manga', origin: 'ja', status: 'ongoing', synopses: [], adult: false, editions: [], sourceRefs: [], ...x });
/** Whatever of the reader is cut, off the screen, or too small for a finger. */
const fits = (p, sel = '.mr-root', phone = true) => p.evaluate(([s, ph]) => {
  const bad = [], w = innerWidth, h = innerHeight; const seen = (el) => { const r = el.getBoundingClientRect(), c = getComputedStyle(el); return r.width && r.height && c.visibility !== 'hidden' && !el.closest('[hidden], [inert]') ? r : null; };
  for (const el of document.querySelectorAll(`${s} :is(button, input, b, small, h3, p, span)`)) { if (el.closest('.comic-stage') && !el.closest('.cm-card, .mr-card, .mr-between')) continue; const r = seen(el); if (!r) continue; if (el.closest('.comic-stage') && (r.left >= w - 1 || r.right <= 1)) continue; /* the next page's, off the screen until it is turned to */ if (r.left < -1 || r.right > w + 1) bad.push(`off ${el.className || el.tagName} ${r.left | 0}…${r.right | 0}`); if (ph && el.matches('button') && Math.min(r.width, r.height) < 47.5 && !(r.height > 39 && el.closest('.mr-tabs, .chips'))) bad.push(`small ${el.className} ${r.width | 0}x${r.height | 0}`); if (el.matches('button > span, button') && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis' && getComputedStyle(el).overflow === 'hidden') bad.push(`cut ${el.textContent.slice(0, 20)}`); } void h; return bad;
}, [sel, phone]);
module.exports = { serve, open, png, cbz, WORK, fits, pagesOf };
