// node tests/motion.cjs [--shots DIR]: the phone's small movements in the built app (English and Arabic, 412×915), with
// made-up shows, titles and downloads — no site is asked. A card tapped grows into its title's page: its picture flies
// from the card to the page's cover, the page showing the card's picture and name from its first frame, and Back flies it
// home with the list where it was; a wide card and a card out of sight too. The page's name is in the bar only once the
// one on the page has scrolled under it. The first cards of a row come in one after another, once. A sheet pushed up
// gives a little and resists, a flick closes it at the finger's speed, a pull let go returns it without passing its place.
// A list being put in order makes room under the finger. Downloads close up when one leaves; the speed's digits roll and
// the text stays the text. With reduced motion, and in a WebView without element.animate, all of it is there and nothing
// moves. A list of a hundred episodes read half-way stays where it is when a late answer draws the page anew. Everything is over in 300 ms and touches only transform and opacity.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esbuild = require('esbuild');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const at = process.argv.indexOf('--shots'); const SHOTS = at > 0 ? process.argv[at + 1] : ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const web = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }; const pic = (s) => `https://img.example/${s}.svg`; const now = Math.floor(Date.now() / 1000);
const NAMES = ['The Lighthouse at the End of the Quiet Northern Sea', 'Paper Moons', 'Clockwork Garden', 'Seven Winters', 'A Town Without Shadows', 'Glass Rivers', 'Night Ferry', 'The Cartographer’s Apprentice'];
const media = (i, x = {}) => ({ id: 100 + i, idMal: null, title: { romaji: NAMES[i % 8], english: NAMES[i % 8], native: '静かな北の海', userPreferred: NAMES[i % 8] }, synonyms: [], coverImage: { large: pic(`c${i}`), extraLarge: pic(`c${i}`), color: '#446688' }, bannerImage: i % 7 === 3 ? null : pic(`b${i}`), format: 'TV', status: 'FINISHED', episodes: 24, season: 'FALL', seasonYear: 2024, startDate: { year: 2024 }, genres: ['Action', 'Drama', 'Adventure', 'Mystery', 'Slice of Life'], averageScore: 82, popularity: 1000, isAdult: false, siteUrl: `https://anilist.co/anime/${100 + i}`, nextAiringEpisode: null, mediaListEntry: null, description: 'A keeper, a storm and a letter that comes forty years late.\n\nWhat the sea took, it gives back slowly.', duration: 24, studios: { nodes: [{ id: 7, name: 'Studio Seven' }] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, trailer: null, prequels: { edges: [] }, ...x });
const M = (n, o = 0) => Array.from({ length: n }, (_, i) => media(i + o));
const answer = (q, v) => {
  if (/Viewer/.test(q)) return { Viewer: { id: 9001, name: 'Test Viewer', mediaListOptions: { scoreFormat: 'POINT_10' } } };
  if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [] } };
  if (/trending:/.test(q)) return { trending: { media: M(20) }, airing: { media: M(20, 20) }, season: { media: M(20, 40) }, top: { media: M(20, 60) }, movies: { media: M(20, 80) } };
  if (/Media\(id/.test(q)) return { Media: media((v.id || 100) - 100, v.id === 160 ? { episodes: 1100 } : {}) };
  if (/GenreCollection/.test(q)) return { GenreCollection: ['Action', 'Drama'], MediaTagCollection: [] };
  return { Page: { pageInfo: { hasNextPage: false }, media: M(20), studios: [], airingSchedules: [] } };
};
const TV = (i, type) => ({ id: `tt10000${i}`, imdb_id: `tt10000${i}`, type, name: NAMES[i % 8], poster: pic(`p${type}${i}`), background: pic(`bg${type}${i}`), releaseInfo: '2024', imdbRating: '8.1', genres: ['Drama', 'Mystery'], description: 'A made-up series about a town by the sea, told slowly.', runtime: '45 min', cast: ['A One', 'B Two'], videos: Array.from({ length: 24 }, (_, k) => ({ id: `tt10000${i}:1:${k + 1}`, season: 1, episode: k + 1, name: `Episode name ${k + 1}`, released: '2024-01-01T00:00:00.000Z', thumbnail: pic(`t${i}_${k}`), overview: 'x' })) });
const FAKE = ({ lang, none, phone }) => {
  // (A machine without a network is «offline» to the page, and the app then opens on the downloads that can be played.)
  Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => true });
  const S = (k, v) => localStorage.setItem(k, v); S('kr.lang', lang); S('kt.update.lastCheck', String(Date.now())); S('kt.onboard', 'done');
  S('kt.settings', JSON.stringify({ addons: ['files', 'player', 'anime', 'tv', 'subtitles', 'video'], autoUpdateCheck: false, sort: 'added' }));
  const names = ['northern-sea-s01e01.mkv', 'paper-moons-ost.flac', 'field-notes.pdf', 'clockwork-garden-1080p.mkv', 'seven-winters-e07.mkv', 'glass-rivers.zip'];
  const task = (i, x) => ({ id: 't' + i, kind: 'http', name: names[i], source: { url: `https://example.test/${i}` }, dir: '/d', state: 'done', done: 5e7, total: 5e7, downSpeed: 0, upSpeed: 0, files: [], addedAt: 1760000000000 - i * 1000, engine: 'native', ...x });
  window.__tasks = [task(0, { state: 'downloading', done: 21e6, downSpeed: 1.21e6 }), task(1, { state: 'paused', done: 9e6 }), task(2), task(3), task(4), task(5)];
  const cbs = new Set(); window.__push = (x) => { window.__tasks = x; cbs.forEach((f) => f(x)); };
  const api = { addListener: async (ev, fn) => { if (ev === 'tasksChanged') cbs.add((x) => fn({ tasks: x })); return { remove() {} }; }, list: async () => ({ tasks: window.__tasks }), httpRequest: async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); return { status: r.status, headers: {}, body: await r.text(), url: o.url }; } };
  const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  if (phone) window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  // (Every movement asked of the browser, written down: what moves, which properties, how long.)
  window.__anim = []; if (none) { delete Element.prototype.animate; return; } const real = Element.prototype.animate;
  Element.prototype.animate = function (kf, o) { const t = typeof o === 'number' ? { duration: o } : o || {}; window.__anim.push({ cls: String(this.className?.baseVal ?? this.className), props: [...new Set([kf].flat().flatMap((f) => Object.keys(f)))].filter((k) => k !== 'offset' && k !== 'easing'), ms: (t.duration || 0) + (t.delay || 0), delay: t.delay || 0, at: performance.now(), key: this.dataset?.key ?? this.dataset?.id ?? this.dataset?.k }); return real.call(this, kf, o); };
};
const rect = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, o: getComputedStyle(e).opacity }; }, sel);
const close = (a, b, d = 2) => a && b && Math.abs(a.x - b.x) <= d && Math.abs(a.y - b.y) <= d && Math.abs(a.w - b.w) <= d && Math.abs(a.h - b.h) <= d;
/** Taps `sel` (or calls Back) and stops the flight at `share` of its way: where it started, where it stands, where it lands. */
const flight = (p, what, share) => p.evaluate(async ({ what, share }) => {
  const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const el = document.querySelector(what); const pic = el.closest('.kc')?.querySelector('.kc-pic') ?? null; const from = pic ? box(pic) : box(document.querySelector('.anime-cover.big')); const t0 = performance.now(); el.click();
  let f = null; for (let i = 0; i < 240 && !(f = document.querySelector('.card-fly')); i++) await new Promise((r) => requestAnimationFrame(r)); if (!f) return { from, none: true };
  const seen = Math.round(performance.now() - t0); const run = f.getAnimations()[0]; const T = run.effect.getComputedTiming().endTime; const all = document.getAnimations().filter((a) => !(a.timeline && 'axis' in a.timeline) && Number.isFinite(a.effect?.getComputedTiming().endTime)); all.forEach((a) => a.pause());
  run.currentTime = 0; const start = box(f); run.currentTime = T - 0.01; const end = box(f); all.forEach((a) => { a.currentTime = Math.min(a.effect.getComputedTiming().endTime, T) * share; }); const mid = box(f);
  window.__held = all; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { from, start, mid, end, ms: T, seen, stub: !!document.querySelector('.head-stub'), name: document.querySelector('.anime-head h2')?.textContent ?? '', pe: getComputedStyle(f).pointerEvents, one: getComputedStyle(document.querySelector('.anime-cover.big, .grown-away') ?? f).opacity };
}, { what, share });
const letGo = (p) => p.evaluate(() => { for (const a of window.__held ?? []) try { a.play(); } catch { /* gone */ } window.__held = []; });
// (The events carry the time they would have come at, so that a busy machine does not turn a flick into a slow pull.)
const finger = async (cdp, pts, ms, hold = 0) => { let at = Date.now() / 1000; const T = (type, x, y, gap = ms) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }], timestamp: (at += gap / 1000) }); await T('touchStart', ...pts[0]); for (const q of pts.slice(1)) { await sleep(ms); await T('touchMove', ...q); } const up = (gap = 8) => T('touchEnd', 0, 0, gap); if (hold) return up; await up(); return null; };
const line = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); const br = await chromium.launch(); const base = `http://127.0.0.1:${web.address().port}/`; const errs = [];
  const open = async (hash, { lang = 'en', reduced = false, none = false, w = 412, h: hh = 915, hold = false } = {}) => {
    const ctx = await br.newContext({ viewport: { width: w, height: hh }, hasTouch: w < 800, isMobile: w < 800, deviceScaleFactor: w < 800 ? 2 : 1, serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => { const u = r.request().url(); if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: cors, body: '' });
      if (/graphql\.anilist/.test(u)) { const b = JSON.parse(r.request().postData() || '{}'); if (/Media\(id/.test(b.query || '')) await ctx.held; else if (/trending:/.test(b.query || '')) await sleep(250); /* (as from a network: the placeholders seen first — an answer there at once comes in without moving) */ return r.fulfill({ headers: cors, json: { data: answer(b.query || '', b.variables || {}) } }); }
      if (/img\.example/.test(u)) { const s = u.split('/').pop(); const g = [...s].reduce((a, x) => a + x.charCodeAt(0) * 37, 0) % 360; const wide = /^(b|bg|t)[a-z]*\d/.test(s); return r.fulfill({ headers: cors, contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${wide ? 640 : 400}" height="${wide ? 360 : 600}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${g} 45% 55%)"/><stop offset="1" stop-color="hsl(${(g + 60) % 360} 50% 22%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="50%" cy="38%" r="70" fill="hsl(${g} 60% 75%)" opacity=".7"/></svg>` }); }
      if (/catalog/.test(u)) { const type = u.includes('/movie/') ? 'movie' : 'series'; return r.fulfill({ headers: cors, json: { metas: Array.from({ length: 24 }, (_, i) => ({ ...TV(i, type), videos: undefined })) } }); }
      if (/cinemeta/.test(u)) { await ctx.held; return r.fulfill({ headers: cors, json: { meta: TV(Number(/tt10000(\d+)/.exec(u)?.[1] ?? 1), u.includes('/movie/') ? 'movie' : 'series') } }); }
      return r.fulfill({ status: 404, headers: cors, body: '' }); });
    ctx.held = hold ? new Promise((r) => { ctx.release = r; }) : null; const p = (last = await ctx.newPage()); p.on('pageerror', (e) => errs.push(`${hash} ${e.message} ${String(e.stack ?? '').split('\n').slice(1, 5).map((x) => x.trim()).join(' < ')}`)); await p.addInitScript(FAKE, { lang, none, phone: w < 800 }); await p.goto(base + hash); await p.waitForSelector('#app .view', { timeout: 30000 }); return { ctx, p, cdp: await ctx.newCDPSession(p) };
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
  // (A part that breaks is a failure of its own; the parts after it still run.)
  let last = null; const part = async (name, fn) => { try { await fn(); } catch (e) { ok(`${name}: ran to its end`, false, String(e.message ?? e).slice(0, 300)); if (last && SHOTS) await last.screenshot({ path: path.join(SHOTS, `broken-${name.replace(/\W+/g, '-')}.png`) }).catch(() => undefined); await last?.context().close().catch(() => undefined); } };
  const POSTER = '.dc-rail[data-state="ready"] .dc-poster:nth-child(2)';

  /* ---------- a card into its page and back ---------- */
  for (const [lang, hash, name] of [['en', '#/anime?tab=discover', 'anime'], ['ar', '#/anime?tab=discover', 'anime'], ['en', '#/tv?tab=discover', 'tv'], ['ar', '#/tv?tab=discover', 'tv']]) { await part(`${name} ${lang}`, async () => {
    const { ctx, p } = await open(hash, { lang, hold: true }); const T = `${name} ${lang}`;
    await p.waitForFunction((s) => { const i = document.querySelector(s)?.querySelector('img'); return i?.complete && i.naturalWidth > 0; }, POSTER, { timeout: 30000 }); await sleep(1600);
    if (name === 'anime' && lang === 'en') {
      const st = await p.evaluate(() => window.__anim.filter((a) => /kc/.test(a.cls) && a.props.includes('transform'))); const keys = st.map((a) => a.key);
      ok(`${T}: a row's first cards come in one after another (${st.length} cards), each once`, st.length >= 3 && new Set(keys).size === keys.length && st.some((a) => a.delay > 0), { n: st.length, keys: keys.slice(0, 12) });
      ok(`${T}: the last is there within 300 ms`, st.every((a) => a.ms < 300), Math.max(0, ...st.map((a) => a.ms)));
    }
    const body = await p.evaluate(() => { const b = [...document.querySelectorAll('#app .view *')].find((e) => e.scrollHeight > e.clientHeight + 200 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)); if (b) b.scrollTop = 0; return !!b; });
    await p.evaluate((q) => { window.__anim.length = 0; window.__card = document.querySelector(q); }, POSTER);
    const f = await flight(p, `${POSTER}`, 0.45); await shot(p, `${name}-grow-${lang}`);
    ok(`${T}: the picture leaves from the card`, close(f.start, f.from), f); ok(`${T}: it lands on the page's cover, within 300 ms`, f.ms <= 300 && f.end && f.end.w > 100, f);
    ok(`${T}: the page shows the card's name and picture before its facts come`, f.stub === true && f.name.length > 3, f); ok(`${T}: taps go through it, and the cover is not seen twice`, f.pe === 'none' && f.one === '0', f);
    await letGo(p); await sleep(420); const cover = await rect(p, '.anime-cover.big'); ok(`${T}: landed: the copy is gone, the cover shown in its place`, !(await rect(p, '.card-fly')) && cover?.o === '1' && close(cover, f.end, 3), { cover, end: f.end });
    await shot(p, `${name}-waiting-${lang}`); ctx.release();
    await p.waitForSelector('.ep-row', { timeout: 30000 }); await sleep(700);
    ok(`${T}: the facts took the place of the card's`, !(await rect(p, '.head-stub')) && (await p.evaluate(() => document.querySelectorAll('.anime-head').length)) === 1);
    const bar = () => p.evaluate(() => { const s = document.querySelector('.anime-entry-view .topbar .title > *'); return { o: Number(getComputedStyle(s).opacity), t: s.textContent }; });
    const b0 = await bar(); await shot(p, `${name}-title-${lang}`);
    const scrollTo = (y) => p.evaluate((v) => { const b = document.querySelector('.anime-entry-view > .body'); b.scrollTop = v; }, y); const h2 = await p.evaluate(() => { const b = document.querySelector('.anime-entry-view > .topbar').getBoundingClientRect(); const r = document.querySelector('.anime-head h2').getBoundingClientRect(); return { top: r.top - b.bottom, h: r.height }; });   // (The page runs under its bar: the name is gone at the bar's own edge.)
    await scrollTo(h2.top + h2.h / 2); await sleep(120); const b1 = await bar(); await shot(p, `${name}-title-half-${lang}`); await scrollTo(h2.top + h2.h + 30); await sleep(120); const b2 = await bar(); await shot(p, `${name}-title-down-${lang}`);
    ok(`${T}: the name is in the bar only once the page's own has gone under it, following the finger`, b0.o === 0 && b1.o > 0.2 && b1.o < 0.9 && b2.o === 1 && b2.t.length > 3, [b0, b1, b2, h2]);
    await scrollTo(0); await sleep(150); await p.evaluate(() => { window.__anim.length = 0; });
    const g = await flight(p, '.anime-entry-view .topbar button', 0.5); await shot(p, `${name}-back-${lang}`);
    // (A list kept under the page is there at once; one built anew has no card yet for the cover to go to: nothing flies then.)
    const same = await p.evaluate(() => !!window.__card?.isConnected);
    if (same) ok(`${T}: Back: the cover flies home to its card`, !g.none && close(g.start, g.from, 3) && g.ms <= 300 && Math.abs(g.end.w - f.from.w) < 3 && Math.abs(g.end.y - f.from.y) < 3 && Math.abs(g.end.x - f.from.x) < 3, { g, card: f.from, body }); else ok(`${T}: Back to a list built anew: nothing flies`, g.none === true, g);
    await letGo(p); await sleep(400); ok(`${T}: and nothing is left behind`, await p.evaluate(() => !document.querySelector('.card-fly, .grown-away, .growing') && !!document.querySelector('.dc-poster')));
    const bad = await p.evaluate(() => window.__anim.filter((a) => a.ms > 300 || a.props.some((x) => x !== 'transform' && x !== 'opacity'))); ok(`${T}: only transform and opacity, all within 300 ms`, bad.length === 0, bad);
    await ctx.close(); });
  }
  /* ---------- the same with nothing moving ---------- */
  for (const [how, o] of [['reduced motion', { reduced: true }], ['a WebView without element.animate', { none: true }]]) { await part(how, async () => {
    const { ctx, p } = await open('#/tv?tab=discover', o); await p.waitForFunction((s) => document.querySelector(s)?.querySelector('img')?.naturalWidth > 0, POSTER, { timeout: 30000 }); await sleep(1200);
    await p.click(POSTER); await p.waitForSelector('.ep-row', { timeout: 30000 }); await sleep(300); const c = await rect(p, '.anime-cover.big');
    ok(`${how}: the page opens, nothing flies, the cover is shown`, c?.o === '1' && !(await rect(p, '.card-fly')) && (await p.evaluate(() => window.__anim.length)) === 0, { c, n: await p.evaluate(() => window.__anim) });
    await p.click('.anime-entry-view .topbar button'); await p.waitForSelector('.dc-poster'); await sleep(200); ok(`${how}: and Back`, await p.evaluate(() => !document.querySelector('.card-fly, .grown-away, .growing, .anime-entry-view')));
    await ctx.close(); });
  }
  /* ---------- downloads: rows close up, digits roll ---------- */
  for (const lang of ['en', 'ar']) { await part(`downloads ${lang}`, async () => {
    const { ctx, p } = await open('#/', { lang }); await p.waitForSelector('.task-card[data-id="t5"]', { timeout: 30000 }); await sleep(900);
    const roll = await p.evaluate(async () => { const read = () => document.querySelector('.task-card[data-id="t0"] .task-line').textContent; const a = window.__tasks; const step = async (v) => { window.__push(window.__tasks.map((x) => (x.id === 't0' ? { ...x, downSpeed: v, done: x.done + 1e6 } : x))); await new Promise((r) => setTimeout(r, 320)); }; await step(1.35e6); await step(1.48e6);
      const line = document.querySelector('.task-card[data-id="t0"] .task-line'); const sp = line.querySelector('[data-k="sp"]'); return { text: read(), was: a[0].downSpeed, sp: sp?.textContent, n: sp?.querySelectorAll('.roll > span').length ?? 0, total: document.querySelector('.dl-status .down b')?.textContent, totalN: document.querySelectorAll('.dl-status .roll > span').length }; });
    ok(`downloads ${lang}: only the digits of the speed that changed roll, in the row and in the total`, roll.n >= 1 && roll.n <= 3 && roll.totalN >= 1, roll); ok(`downloads ${lang}: the text stays the text`, /[0-9٠-٩][.,٫][0-9٠-٩]/.test(roll.sp ?? '') && roll.text.includes(roll.sp), roll);
    const s = await p.evaluate(async () => { const top = (id) => document.querySelector(`.task-card[data-id="${id}"]`).getBoundingClientRect().top; const was = ['t2', 't3', 't4', 't5'].map(top); window.__anim.length = 0; window.__push(window.__tasks.filter((x) => x.id !== 't1')); const ani = await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(document.getAnimations().filter((a) => a.effect?.target?.matches?.('.task-card')))))); ani.forEach((a) => { a.pause(); a.currentTime = 0; }); const first = ['t2', 't3', 't4', 't5'].map(top); ani.forEach((a) => { a.currentTime = 90; }); await new Promise((r) => requestAnimationFrame(r)); return { was, first, n: ani.length, log: window.__anim }; });
    await shot(p, `downloads-closing-${lang}`);
    ok(`downloads ${lang}: one leaves, the rows under it slide up from where they were`, s.n === 4 && s.first.every((v, i) => Math.abs(v - s.was[i]) < 1.5) && s.log.every((a) => a.ms <= 300), s); await ctx.close(); });
  }
  /* ---------- a sheet under the finger ---------- */
  { await part('sheet', async () => { const { ctx, p, cdp } = await open('#/'); await p.waitForSelector('.task-card'); await sleep(700);
    const add = async () => { await p.click('.fab'); await p.click('.fab-item >> nth=0'); await p.waitForSelector('.add-sheet'); await sleep(550); }; const m = () => p.evaluate(() => { const e = document.querySelector('.add-sheet'); if (!e) return null; const cs = getComputedStyle(e); const t = new DOMMatrix(cs.transform); const r = e.getBoundingClientRect(); return { y: t.m42, s: t.m22, top: r.top, bottom: r.bottom, ease: cs.transitionTimingFunction, dur: cs.transitionDuration, inline: e.style.transform + e.style.transformOrigin }; });
    await add(); const h0 = await rect(p, '.add-sheet .sheet-head'); const rest = await m(); const x = h0.x + 60, y = h0.y + h0.h / 2;
    let up = await finger(cdp, line([x, y], [x, y - 60], 10), 12, 1); const a = await m(); await up(); await sleep(400); up = await finger(cdp, line([x, y], [x, y - 260], 14), 12, 1); const b = await m(); await shot(p, 'sheet-pushed-up-en'); await up(); await sleep(450); const c = await m();
    ok('a sheet pushed up gives a little and resists: 260 px of finger, under 20 px of sheet', rest.top - a.top > 5 && rest.top - b.top > rest.top - a.top && rest.top - b.top < 20, [rest.top, a.top, b.top]); ok('its foot stays on the edge of the screen', Math.abs(b.bottom - rest.bottom) < 0.6, [b.bottom, rest.bottom]); ok('let go, it is as it was, nothing left on it', Math.abs(c.top - rest.top) < 0.6 && c.inline === '', c);
    up = await finger(cdp, line([x, y], [x, y + 60], 12), 16, 1); await sleep(160); await up(160); const lo = await p.evaluate(async () => { const e = document.querySelector('.add-sheet'); let min = 99; for (let i = 0; i < 24; i++) { await new Promise((r) => requestAnimationFrame(r)); min = Math.min(min, new DOMMatrix(getComputedStyle(e).transform).m42); } return min; }); ok('a short pull let go returns it, never past its place', lo > -0.5 && lo < 1, lo);
    up = await finger(cdp, line([x, y], [x, y + 130], 6), 8, 1); await up(); const f = await m(); const curve = /cubic-bezier\(([^)]+)\)/.exec(f?.ease ?? '')?.[1].split(',').map(Number); ok('a flick closes it at the finger\'s own speed (the curve starts steep), in 110–230 ms', !!curve && curve[1] / curve[0] > 0.8 && parseFloat(f.dur) >= 0.11 && parseFloat(f.dur) <= 0.23, f); await sleep(420); ok('and it is gone', (await m()) === null);
    await ctx.close(); }); }
  /* ---------- a list being put in order ---------- */
  { await part('reorder', async () => { const { ctx, p, cdp } = await open('#/settings'); await sleep(900);
    const js = esbuild.buildSync({ stdin: { contents: `import { reorderList } from ${JSON.stringify(path.join(SRC, 'ui/reorder'))}; window.__ro = reorderList;`, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'iife', logLevel: 'silent', loader: { '.css': 'empty', '.ttf': 'empty', '.woff2': 'empty' } }).outputFiles[0].text; /* (Its own copy of the strings' loader must not take the place of the app's.) */ await p.addScriptTag({ content: `{ const own = globalThis.__ktLazy; ${js}\n globalThis.__ktLazy = own; }` });
    await p.evaluate(() => { let xs = ['Paper Moons', 'Clockwork Garden', 'Seven Winters', 'Glass Rivers', 'Night Ferry']; const ro = window.__ro({ listClass: 'q-list', rowClass: 'q-row', moveLabel: (n) => `Move ${n}`, move: (k, to) => { xs = xs.filter((x) => x !== k); xs.splice(to, 0, k); draw(); } }); const draw = () => ro.set(xs.map((k) => ({ key: k, label: k, body: [Object.assign(document.createElement('span'), { className: 'grow', textContent: k })] }))); draw(); const d = Object.assign(document.createElement('div'), { id: 'ro-try' }); d.style.cssText = 'position:fixed;inset:80px 0 0;z-index:99;background:var(--md-surface);padding:16px'; d.append(ro.el); document.body.append(d); });
    const tops = () => p.evaluate(() => [...document.querySelectorAll('#ro-try .ro-row')].map((r) => [r.dataset.k, Math.round(r.getBoundingClientRect().top)])); const t0 = await tops(); const step = t0[1][1] - t0[0][1]; const hd = await rect(p, '#ro-try .ro-row .ro-handle'); const hx = hd.x + hd.w / 2, hy = hd.y + hd.h / 2;
    const up = await finger(cdp, line([hx, hy], [hx, hy + step * 2.1], 14), 14, 1); await sleep(260); const t1 = await tops(); await shot(p, 'reorder-making-room-en');
    ok('a row dragged two places down: the two it passed have moved up to make room', Math.abs(t1[1][1] - t0[0][1]) <= 1 && Math.abs(t1[2][1] - t0[1][1]) <= 1 && t1[3][1] === t0[3][1], [t0, t1]); await up(); await sleep(420); const t2 = await tops();
    ok('let go, the list is in the new order, every row in its place and nothing left on them', t2.map((x) => x[0]).join() === 'Clockwork Garden,Seven Winters,Paper Moons,Glass Rivers,Night Ferry' && t2.every((x, i) => Math.abs(x[1] - t0[i][1]) <= 1) && (await p.evaluate(() => ![...document.querySelectorAll('#ro-try .ro-row')].some((r) => r.style.transform) && !document.querySelector('.sorting'))), t2);
    await ctx.close(); }); }
  /* ---------- a late answer never moves the list under the reader ---------- */
  for (const lang of ['en', 'ar']) { await part(`a long list ${lang}`, async () => { const { ctx, p } = await open('#/anime/160', { lang }); await p.waitForSelector('.ep-row', { timeout: 30000 }); await sleep(1500);
    for (let k = 0; k < 30; k++) { await p.evaluate(() => document.querySelector('.anime-entry-view > .body').scrollBy(0, 110)); await sleep(30); } await sleep(300);
    const at = () => p.evaluate(() => { const r = [...document.querySelectorAll('.ep-row')].find((x) => x.getBoundingClientRect().bottom > 300); return { ep: r?.dataset.ep, y: Math.round(r?.getBoundingClientRect().top ?? 0) }; }); const a = await at();
    await p.evaluate(() => { window.__row = document.querySelector('.ep-row'); window.dispatchEvent(new CustomEvent('kt-anime-watched', { detail: { id: 160, ep: 1 } })); }); await p.waitForFunction(() => !window.__row.isConnected, null, { timeout: 10000 }); await sleep(500); const b = await at();
    ok(`a list of a hundred read half-way (${lang}): drawn anew, the same episode stands where it stood`, Number(a.ep) > 10 && a.ep === b.ep && Math.abs(a.y - b.y) <= 2, [a, b]); await shot(p, `long-list-${lang}`); await ctx.close(); }); }

  /* ---------- a computer: the name never away, never twice ---------- */
  { await part('computer', async () => { const { ctx, p } = await open('#/anime/100', { w: 1440, h: 900 }); await p.waitForSelector('.ep-row', { timeout: 30000 }); await sleep(700);
    const at = () => p.evaluate(() => { const h2 = document.querySelector('.anime-head h2').getBoundingClientRect(); const s = document.querySelector('.anime-entry-view .topbar .title > *'); return { pc: document.documentElement.classList.contains('pc'), bar: Number(getComputedStyle(s).opacity), t: s.textContent, own: h2.bottom - document.querySelector('.anime-entry-view > .topbar').getBoundingClientRect().bottom }; });
    const a = await at(); await shot(p, 'title-1440-en'); await p.evaluate((y) => { document.querySelector('.anime-entry-view > .body').scrollTop = y; }, a.own + 20); await sleep(150); const b = await at(); await shot(p, 'title-down-1440-en');
    ok('a wide window: the name is on the page, and in the bar once the page\'s own has gone', a.pc && a.own > 0 && a.bar === 0 && b.own <= 0 && b.bar === 1 && b.t.length > 3, [a, b]); await ctx.close(); }); }
  ok('no error in the page', errs.length === 0, errs);
  await br.close(); web.close(); console.log(`\nmotion: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
