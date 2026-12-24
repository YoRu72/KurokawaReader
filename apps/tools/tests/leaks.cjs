// node tests/leaks.cjs [names, with commas]: what a screen leaves behind once it is closed. Each main screen of the built
// app (dist/) is opened and closed twice (what is loaded once, and the one page a section keeps, stay as they should),
// then three times more, counted after a forced collection — elements, listeners, listeners on the window and the
// document, listeners of the phone's plugin, object URLs, intervals. A count that grew is counted again after three
// more: one that stops growing was something loaded late, or a timer still to end; one that goes on is a leak. (What
// usually holds a closed screen: a listener that waits for «the next event» to take itself off — ui/liveEvents.ts holds
// a part weakly instead —, a list of functions that hold what they redraw, a dispose nobody calls.) All data made up.
const { chromium } = require('playwright'); const B = require('./helpers/browsePage.cjs'); const { injectJobs } = require('./helpers/mangaJobsFake.cjs');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 900))); if (!c) fails++; };
const only = (process.argv[2] || '').split(',').filter((x) => x && x !== 'en' && x !== 'ar'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (Three rounds of the smallest leak found so far left 140 elements; a screen that is let go leaves a few at most.)
const MOST = { nodes: 60, listeners: 24, page: 2, plugin: 2, urls: 0, intervals: 0 };

/* ---------- made-up answers ---------- */
const NOW = Math.floor(Date.now() / 1000);
const show = (i) => ({ id: 1000 + i, idMal: 5000 + i, title: { romaji: `Show ${i}`, english: `Show ${i}`, native: `作品${i}`, userPreferred: `Show ${i}` }, synonyms: [], coverImage: { large: `https://s4.anilist.co/made/${i}.png`, extraLarge: `https://s4.anilist.co/made/${i}.png` }, bannerImage: `https://s4.anilist.co/banner/${i}.png`, format: 'TV', status: 'RELEASING', episodes: 12, duration: 24, season: 'WINTER', seasonYear: 2025, startDate: { year: 2025 }, genres: ['Drama'], averageScore: 70, popularity: 5000, isAdult: false, siteUrl: `https://anilist.co/anime/${1000 + i}`, description: 'A made-up show.', nextAiringEpisode: null, mediaListEntry: null, studios: { nodes: [] }, tags: [], relations: { edges: [] }, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], trailer: null, characters: { edges: [] }, staff: { edges: [] }, recommendations: { nodes: [] }, reviews: { nodes: [] } });
const shows = (n, k = 0) => Array.from({ length: n }, (_, i) => show(i + k)); const page = (media) => ({ pageInfo: { hasNextPage: false, total: media.length }, media });
function answer(q, v) {
  if (!/type: ANIME|airingSchedules|MediaListCollection|GenreCollection/.test(q) && !(/trending: Page/.test(q) && /movies|season:/.test(q))) return B.answer(q, v);
  if (/airingSchedules/.test(q)) { const l = { pageInfo: { hasNextPage: false }, airingSchedules: shows(8).map((m, k) => ({ airingAt: NOW + 600 * (k + 1), episode: 3, media: m })) }; return { Page: l, p1: l }; }
  if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [] } }; if (/GenreCollection/.test(q)) return { GenreCollection: ['Drama'], MediaTagCollection: [] };
  if (/trending: Page/.test(q)) return { trending: { media: shows(12) }, airing: { media: shows(12, 100) }, season: { media: shows(12, 200) }, top: { media: shows(12, 300) }, movies: { media: shows(12, 400) } };
  if (/media\(id_in: \$ids/.test(q)) return { Page: page((v.ids || []).map((id) => show(id - 1000))) }; if (/Media\(id: \$id/.test(q)) return { Media: show(v.id - 1000) };
  return { Page: page(shows(20, 20)) };
}
/* ---------- in the page, before the app ---------- */
function probe() {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
  const L = (window.__left = { urls: new Set(), page: new Map(), plugin: 0, intervals: new Set() }), ids = new WeakMap(); let n = 0; const idOf = (f) => ids.get(f) ?? (ids.set(f, ++n), n);
  const cu = URL.createObjectURL, ru = URL.revokeObjectURL; URL.createObjectURL = (o) => { const u = cu.call(URL, o); L.urls.add(u); return u; }; URL.revokeObjectURL = (u) => { L.urls.delete(u); ru.call(URL, u); };
  const si = window.setInterval, ci = window.clearInterval; window.setInterval = (...a) => { const id = si.apply(window, a); L.intervals.add(id); return id; }; window.clearInterval = (id) => { L.intervals.delete(id); ci.call(window, id); };
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener; const key = (el, t, f, o) => ((el === window || el === document) && f ? `${el === window ? 'window' : 'document'} ${t} ${idOf(f)} ${!!(typeof o === 'object' ? o?.capture : o)}` : '');
  EventTarget.prototype.addEventListener = function (t, f, o) { const k = key(this ?? window, t, f, o); if (k && !o?.once) { L.page.set(k, `${k.split(' ').slice(0, 2).join(' ')} ${String(new Error().stack).split('\n').slice(2, 5).map((s) => s.trim().replace(/http:\/\/[^/]+\//, '')).join(' < ')}`); o?.signal?.addEventListener('abort', () => L.page.delete(k)); } return add.call(this, t, f, o); };
  EventTarget.prototype.removeEventListener = function (t, f, o) { L.page.delete(key(this ?? window, t, f, o)); return rem.call(this, t, f, o); };
}
function phone() {
  const now = 1760000000000, L = window.__left; const tasks = Array.from({ length: 24 }, (_, i) => ({ id: `t${i}`, kind: 'http', name: `made-up-${i}.mkv`, source: { url: `https://example.test/${i}` }, dir: '/d', state: i < 2 ? 'downloading' : 'done', done: 5e6, total: 5e6, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: `made-up-${i}.mkv`, size: 5e6, done: 5e6, priority: 1 }], addedAt: now - i * 1000, doneAt: now }));
  const entries = (dir) => Array.from({ length: 40 }, (_, i) => { const d = i < 6, name = d ? `folder-${i}` : `file-${i}.txt`; return { name, dir: d, size: 1000 + i, mtime: now - i * 60000, path: `${dir}/${name}`, ext: d ? undefined : 'txt' }; });
  const api = { addListener: async () => { L.plugin++; let on = true; return { remove: async () => { if (on) { on = false; L.plugin--; } } }; }, list: async () => ({ tasks }), filesRoots: async () => ({ allFiles: true, roots: [{ kind: 'phone', path: '/storage/emulated/0', name: 'Phone', readable: true, free: 12e9, total: 64e9 }] }), filesList: async ({ path }) => ({ exists: true, entries: entries(path) }), filesThumb: async () => ({ url: null }), filesAccess: async () => ({ all: true }), mediaAccess: async () => ({ granted: true }), mediaVideos: async () => ({ videos: Array.from({ length: 24 }, (_, i) => ({ id: i + 1, path: `/sdcard/DCIM/Camera/clip-${i}.mp4`, name: `clip-${i}.mp4`, folder: 'Camera', duration: 60000, size: 1e7, width: 1920, height: 1080, mtime: now / 1000 - i })) }), videoThumb: async () => ({ url: null }), httpRequest: async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); return { status: r.status, body: await r.text(), headers: {} }; } };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
}

/* ---------- the screens: [name, the place beside it, its place, what shows it is there, more to do there] ---------- */
const there = (sel) => `#app > .view:not([data-old]) ${sel}`; const tap = (p, sel) => p.evaluate((s) => document.querySelector(s)?.click(), sel);
const until = async (p, sel, yes = true, again) => { for (const end = Date.now() + 20000; ;) { if (await p.evaluate((s) => !!document.querySelector(s), sel) === yes) return; if (Date.now() > end) throw new Error(`${yes ? 'never' : 'still'}: ${sel} at ${await p.evaluate(() => location.hash)}`); await again?.(); await sleep(50); } };
const back = (p) => p.evaluate(() => window.__ktBack.goBack('ui'));
const over = (sel, what) => async (p) => { await until(p, what, true, () => tap(p, there(sel))); await sleep(150); await back(p); await until(p, what, false); };
const M = '/manga/extensions', A = '/anime?tab=list';
const PHONE = [
  ['manga discover', M, '/manga/discover', '.mgs-card'], ['manga library', M, '/manga/library', '.body > *'], ['manga updates', M, '/manga/updates', '.body > *'], ['manga names', M, '/manga/names', '.mgs-names > *'],
  ['a work', M, '/manga/work/al:100', '.mw-head'], ['covers of a work', M, '/manga/work/al:100', '.mw-cover', over('.mw-cover', '.view.mc')], ['manga search and its filter', M, '/manga/search?q=lantern', '.mgs-card', async (p) => { await tap(p, there('.mgs-filter')); await sleep(350); await back(p); }],
  ['anime discover', A, '/anime?tab=discover', '.anime-card, .kc-row'], ['anime search', A, '/anime?tab=search&q=show', '.body > *'], ['episodes', A, '/anime/1003', '.body > *'], ['TV discover', '/tv?tab=library', '/tv?tab=discover', '.body > *'],
  ['downloads and a menu', '/task/t9', '/', '.task-card', over('.task-card .icon-btn[aria-label="More"]', '.sheet')], ['files', '/files?p=/storage/emulated/0', '/files?p=/storage/emulated/0/folder-1', '.files-row'], ['videos', '/videos?tab=phone', '/videos?tab=phone&folder=Camera', '.video-row'], ['GIF', '/', '/gif', '.gif-section'],
  ['settings', '/addons', '/settings', '.settings-search'],
];
const PC = [['settings (computer)', '/addons', '/settings', '.settings-view .card'], ['downloads (computer)', '/addons', '/', '.body > *'], ['anime discover (computer)', A, '/anime?tab=discover', '.anime-card, .kc-row']];

(async () => {
  const web = await B.serve(), base = `http://127.0.0.1:${web.address().port}/`, br = await chromium.launch(); setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
  // (Side by side, each page with its own counts: half the waiting.)
  await Promise.all([[false, PHONE.slice(0, 9)], [false, PHONE.slice(9)], [true, PC]].map(async ([pc, list]) => {
    const mine = list.filter(([n]) => !only.length || only.some((o) => n.startsWith(o))); if (!mine.length) return;
    const p = await B.open(br, base, { pc, answer, init: `(${probe})();${pc ? '' : `(${phone})();`}${injectJobs({})}`, at: '/addons', seed: { 'kt.settings': JSON.stringify({ addons: ['files', 'player', 'anime', 'tv', 'subtitles', 'manga', 'gif', 'videos'], autoUpdateCheck: false }) } });
    const cdp = await p.context().newCDPSession(p); await cdp.send('Performance.enable'); await until(p, '#app > .view .body');
    // (Settled: two counts alike, a collection before each. Idle work of a page — pictures, the next row — ends in between.)
    const once = async () => { for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage'); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); return { nodes: m.Nodes, listeners: m.JSEventListeners, ...(await p.evaluate(() => { const L = window.__left; return { page: L.page.size, plugin: L.plugin, urls: L.urls.size, intervals: L.intervals.size }; })) }; };
    const count = async () => { await sleep(200); let a = await once(); for (let i = 0; i < 16; i++) { await sleep(130); const b = await once(); if (b.nodes === a.nodes && b.listeners === a.listeners) return b; a = b; } return a; };
    // (All of them opened once before anything is counted: what a screen loads for the whole app is there by then.)
    for (const warm of [false, true]) for (const [name, at, to, sel, more] of mine) {
      try {
        const round = async () => { await p.evaluate(() => { for (const v of document.querySelectorAll('#app > .view')) v.setAttribute('data-old', ''); }); await p.go(to); await until(p, sel.split(', ').map(there).join(', ')); await sleep(60); await more?.(p); await p.go(at); await sleep(60); await p.evaluate(() => { for (const v of document.querySelectorAll('[data-old]')) v.removeAttribute('data-old'); }); };
        const rounds = async (n) => { for (let i = 0; i < n; i++) await round(); return count(); }; const grew = (a, b) => Object.keys(MOST).filter((k) => b[k] - a[k] > MOST[k]);
        await p.go(at); await sleep(100); if (!warm) { await round(); continue; } let was = await rounds(1), now = await rounds(3), g = grew(was, now); const seen = [was, now]; const held = await p.evaluate(() => [...window.__left.page.keys()]);
        if (g.length) { was = now; now = await rounds(3); if (grew(was, now).length) { await sleep(5000); now = await count(); } seen.push(now); const g2 = grew(was, now); g = g.filter((k) => g2.includes(k)); }
        const fresh = g.includes('page') ? await p.evaluate((k) => [...window.__left.page].filter(([x]) => !k.includes(x)).map(([, w]) => w).slice(0, 3), held) : undefined;
        ok(`${name}: opened and closed, nothing left behind (${seen.map((x) => `${x.nodes}/${x.listeners}`).join(' → ')})`, !g.length, { grew: g, seen, fresh });
      } catch (e) { ok(`${name}: opens and closes`, false, e.message); }
    }
    ok(`${mine[0][0]} and after it: no page errors`, !p.errs.length, p.errs.slice(0, 3)); await p.shut();
  }));
  await br.close(); web.close(); console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
