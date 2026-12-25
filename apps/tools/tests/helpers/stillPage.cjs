// The Manga section in the built app over a stand-in for the engine whose picture addresses are like the real one's
// (core/kt-manga run/Pictures.kt): signed by a secret that is new at each start, good for half an hour to an hour, another
// address each half hour. For tests/mangacoverstill.cjs. What is counted in the page: pictures asked for, image elements put
// in anew, pictures that fade in, boxes in sight without their picture, decodes, the longest piece on the main thread.
// Every work is made up and every cover is drawn here; nothing leaves the machine.
const http = require('node:http'), P = require('./browsePage.cjs'), { HERE } = require('./coverPng.cjs');
const WINDOW = 30 * 60_000;

/** The pictures' half of the engine: `eng.log` is what was asked, `restart()` a new secret, `skew` time that has passed. */
async function pictures(draw, o = {}) {
  const eng = { secret: 's0', skew: 0, n: 0, log: [], refused: 0, on: 0, most: 0, cut: 0, ms: o.ms ?? 60, restart() { eng.secret = `s${++eng.n}`; } };
  const server = http.createServer((q, a) => {
    a.setHeader('Access-Control-Allow-Origin', '*'); if (q.url === '/who') { a.setHeader('Cache-Control', 'no-store'); a.end(JSON.stringify({ secret: eng.secret, skew: eng.skew })); return; }
    const m = /^\/i\/c\/(-?\d+)\/(\d+)\/([\w-]+)\/([\w-]+)$/.exec(q.url); if (!m || m[4] !== eng.secret || Number(m[2]) * 1000 < Date.now() + eng.skew) { eng.refused++; a.statusCode = 400; a.end(JSON.stringify({ error: { kind: 'no-engine', message: 'that address is not good any more' } })); return; }
    const url = JSON.parse(Buffer.from(m[3], 'base64url').toString()).url; eng.log.push(url); eng.most = Math.max(eng.most, ++eng.on); let ended = false; a.on('close', () => { eng.on--; if (!ended) eng.cut++; });
    setTimeout(() => { if (a.destroyed) return; const b = draw(url); if (!b) { ended = true; a.statusCode = 502; a.end(JSON.stringify({ error: { kind: 'gone', message: 'no' } })); return; } a.setHeader('Content-Type', 'image/jpeg'); a.setHeader('Cache-Control', 'private, max-age=1800, immutable'); ended = true; a.end(b); }, eng.ms);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); }); eng.port = server.address().port; eng.close = () => { server.closeAllConnections?.(); server.close(); }; return eng;
}
/** (Runs in the page, before the app: the half that answers lists.) `sources`: { id, name, warning, delay, works(n) → n made-up
 *  works, from }. Work `i` has the same title at every source that has it. */
function engine(O) {
  const me = () => { const x = new XMLHttpRequest(); x.open('GET', `http://127.0.0.1:${O.port}/who`, false); x.send(); return JSON.parse(x.responseText); }; let who = me(); window.__again = () => { who = me(); };
  const W = 30 * 60_000, b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const sign = (id, url) => `http://127.0.0.1:${O.port}/i/c/${id}/${((Math.floor((Date.now() + who.skew) / W) + 2) * W) / 1000}/${b64(JSON.stringify({ url }))}/${who.secret}`;
  const A = ['Amber', 'Birch', 'Cinder', 'Delta', 'Ember', 'Fern', 'Glade', 'Hollow', 'Iris', 'Juniper', 'Kelp', 'Linden', 'Marrow', 'Nettle', 'Ochre', 'Pewter', 'Quill', 'Russet', 'Sable', 'Thistle'], B = ['Lantern', 'Harbor', 'Orchard', 'Ferry', 'Atlas', 'Choir', 'Meridian', 'Foxes', 'Garden', 'Bell', 'Lathe', 'Market', 'Parade', 'Reed', 'Tide'], C = ['Street', 'Hill', 'Road', 'Bridge', 'House', 'Letters', 'Kings', 'Moon', 'Harvest', 'Winter'];
  const title = (i) => `${A[i % 20]} ${B[((i / 20) | 0) % 15]} ${C[((i / 300) | 0) % 10]}`; window.__title = title;
  const E = window.__ktMangaEngine, calls = (window.__calls = []); const src = (s) => ({ id: s.id, name: s.name, lang: 'en', home: `https://site${s.id}.example`, repo: 'https://repo.example/index.min.json', pkg: `made.up.s${s.id}`, version: 1, warning: s.warning ?? 'safe', ownServer: false, supported: true, filters: false, prefs: false, latest: true });
  const of = (id) => O.sources.find((x) => x.id === id), item = (s, i) => ({ sourceId: s.id, url: `/m/${i}`, title: title(i), cover: sign(s.id, `https://cdn${s.id}.example/${i}.jpg`) }), wait = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('stopped', 'AbortError')); }, { once: true }); });
  const list = async (what, id, page, signal, may = () => true) => { const s = of(id); calls.push(`${what} ${id} ${page}`); await wait(s.delay ?? 30, signal); const all = []; for (let i = s.from ?? 0; i < (s.from ?? 0) + s.n; i++) if (may(title(i))) all.push(i); return { items: all.slice((page - 1) * 24, page * 24).map((i) => item(s, i)), more: all.length > page * 24 }; };
  Object.assign(E, { sources: async () => { calls.push('sources'); return O.sources.map(src); }, filters: async () => [], popular: (id, n, g) => list('popular', id, n, g), latest: (id, n, g) => list('latest', id, n, g), search: (id, q, n, f, g) => list('search', id, n, g, (t) => t.toLowerCase().includes(q.trim().toLowerCase())),
    cover: async (id, url) => { calls.push(`cover ${id}`); await wait(2); return sign(id, url); },
    details: async (id, url, g) => { const s = of(id), i = Number(url.split('/').pop()); calls.push(`details ${id} ${i}`); await wait(s.delay ?? 30, g); return { ...item(s, i), author: `Author ${i % 90}`, genres: ['Drama'], status: 'Ongoing', description: 'A made-up work.' }; },
    chapters: async (id, url, g) => { await wait(of(id).delay ?? 30, g); return Array.from({ length: 12 }, (_, i) => ({ url: `${url}/c/${12 - i}`, name: `Chapter ${12 - i}`, number: 12 - i, at: 1700000000000 - i * 864e5 })); } });
}
/** (In the page:) what is counted. */
function counting() {
  const N = (window.__n = { imgs: 0, fades: 0, blank: 0, looks: 0, bitmaps: 0, long: 0, busy: 0, urls: 0, freed: 0 }), zero = { ...N }; window.__zero = () => { const was = { ...N }; Object.assign(N, zero); return was; };
  const c = window.createImageBitmap; window.createImageBitmap = (...a) => { N.bitmaps++; return c.apply(window, a); }; const u = URL.createObjectURL, r = URL.revokeObjectURL; const live = (window.__urls = new Set()); URL.createObjectURL = (x) => { const s = u.call(URL, x); if (x instanceof Blob && !/javascript/.test(x.type)) { N.urls++; live.add(s); } return s; }; URL.revokeObjectURL = (s) => { N.freed++; live.delete(s); r.call(URL, s); };
  // (An element that was in the page before — a list given back whole — is not a new one.)
  const met = new WeakSet(); const pic = (x) => { if (x.tagName === 'IMG' && x.closest('[data-cov]') && !met.has(x)) { met.add(x); N.imgs++; } }; new MutationObserver((l) => { for (const m of l) for (const x of m.addedNodes) if (x.nodeType === 1) { pic(x); for (const i of x.querySelectorAll('img')) pic(i); } }).observe(document, { childList: true, subtree: true });
  document.addEventListener('transitionrun', (e) => { if (e.propertyName === 'opacity' && e.target.tagName === 'IMG' && e.target.closest('[data-cov]')) N.fades++; }, true);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { N.long = Math.max(N.long, Math.round(e.duration)); N.busy += Math.round(e.duration); } }).observe({ entryTypes: ['longtask'] }); } catch { /* not told */ }
  /** The boxes in sight that show no picture now. */
  window.__bare = () => { const out = []; for (const el of document.querySelectorAll('[data-cov]')) { const b = el.getBoundingClientRect(); if (b.bottom < 60 || b.top > innerHeight - 60 || !b.width || b.right < 0 || b.left > innerWidth) continue; const i = el.querySelector(':scope > img'); if (!i || !i.complete || !i.naturalWidth || Number(getComputedStyle(i).opacity) < 0.95) out.push(el.dataset.cov); } return out; };
  window.__watch = (on) => { clearInterval(window.__w); if (on) window.__w = setInterval(() => { N.looks++; N.blank += window.__bare().length; }, 60); };
}
/** A made-up library of `n` works, as a backup brings them; `at`: whose they are. */
function library(n, sourceId, title, day = 1700000000000) {
  const e = {}; for (let i = 0; i < n; i++) e[`src:${sourceId}|/m/${i}`] = { w: { key: `src:${sourceId}|/m/${i}`, ids: {}, titles: [{ text: title(i), kind: 'main', from: sourceId }], authors: [`Author ${i % 90}`], format: 'manga', synopses: [], editions: [{ id: 'main' }], cover: `https://cdn${sourceId}.example/${i}.jpg`, sourceRefs: [{ sourceId, url: `/m/${i}`, title: title(i), edition: 'main', linkedBy: 'title' }] }, at: day - i * 60000 }; return JSON.stringify({ cats: [], e });
}
async function open(br, base, eng, o = {}) {
  const p = await P.open(br, base, { reduce: false, scale: o.scale ?? 2, away: true, ...o, engine: {}, init: `(${HERE.toString()})();(${engine.toString()})(${JSON.stringify({ port: eng.port, sources: o.sources })});(${counting.toString()})();` });
  p.setDefaultTimeout(60000); const cdp = await p.context().newCDPSession(p); if (o.slow) await cdp.send('Emulation.setCPUThrottlingRate', { rate: o.slow }); p.cdp = cdp;
  // (The page's own processor time, whatever else the machine does: ms of its main thread.)
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' }); const cpu = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.filter((x) => /^(Task|Script|Layout|RecalcStyle)Duration$/.test(x.name)).map((x) => [x.name, x.value * 1000]));
  /** One action, counted: what it asked of the engine, and what the page did. */
  p.count = async (f, rest = 900) => { await p.evaluate(() => { window.__zero(); window.__watch(true); }); eng.log.length = 0; const r0 = eng.refused, c0 = eng.cut, t0 = await cpu(); await f(); await p.waitForTimeout(rest); const t1 = await cpu(); const n = await p.evaluate(() => { window.__watch(false); return { ...window.__zero(), left: window.__bare().length, live: window.__urls.size }; }); return { asked: eng.log.length, twice: eng.log.length - new Set(eng.log).size, refused: eng.refused - r0, cut: eng.cut - c0, cpu: Math.round(t1.TaskDuration - t0.TaskDuration), script: Math.round(t1.ScriptDuration - t0.ScriptDuration), ...n }; };
  /** The list moved by `by` pixels in steps, as a finger throws it. */
  p.slide = (sel, by, steps = 40, ms = 24) => p.evaluate(async ([s, d, k, t]) => { const b = document.querySelector(s); for (let i = 0; i < k; i++) { b.scrollTop += d / k; await new Promise((r) => { setTimeout(r, t); }); } }, [sel, by, steps, ms]);
  p.whole = (ms = 20000) => p.waitForFunction(() => document.querySelectorAll('[data-cov]').length > 2 && !window.__bare().length, null, { timeout: ms }).then(() => true, () => false);
  return p;
}
module.exports = { serve: P.serve, pictures, open, library, WINDOW };
