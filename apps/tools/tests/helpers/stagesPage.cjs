// The app's built page with a stand-in computer shell (its downloads, the free space) and the made-up downloader of
// chapters, for the downloads menu of Manga, Anime and TV & Movies (tests/stages.cjs). No address outside is reached:
// `serve` answers what a test wants shown (a cover), all else is refused.
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const { injectJobs } = require('./mangaJobsFake.cjs');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const chunk = (name) => { const f = fs.readdirSync(path.join(DIST, 'assets')).find((x) => new RegExp(`^chunk-${name}-[A-Z0-9]+\\.js$`).test(x)); if (!f) throw new Error(`no chunk ${name}: build first`); return `/assets/${f}`; };
const web = () => new Promise((res) => { const s = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0, '127.0.0.1', () => res(s)); });

/** The shell: `window.__shell` holds the tasks and what was asked of them. */
const shell = (o) => {
  // (A machine cut off from the net is «offline» to the browser, and the app then opens its Downloads page instead.)
  Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => true });
  for (const [k, v] of Object.entries(o.store ?? {})) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  const cbs = new Set(); const S = window.__shell = { tasks: o.tasks ?? [], calls: [], free: o.free ?? 4e11, push() { S.tasks = S.tasks.slice(); for (const cb of cbs) cb(S.tasks); } }; const find = (id) => S.tasks.find((x) => x.id === id); const say = (what, ...a) => { S.calls.push([what, ...a]); };
  const api = { platform: 'desktop', available: true, os: 'linux', list: async () => S.tasks, onTasks: (cb) => { cbs.add(cb); cb(S.tasks); return () => cbs.delete(cb); }, defaultDir: async () => '/d', archiveFree: async () => ({ free: S.free }),
    pause: async (id) => { say('pause', id); const x = find(id); if (x) S.tasks = S.tasks.map((y) => (y === x ? { ...x, state: 'paused', downSpeed: 0 } : y)); S.push(); }, resume: async (id, force) => { say('resume', id, force); const x = find(id); if (x) S.tasks = S.tasks.map((y) => { if (y !== x) return y; const { heldBy: _h, error: _e, ...z } = x; return { ...z, state: 'downloading' }; }); S.push(); },
    remove: async (id, files) => { say('remove', id, files); S.tasks = S.tasks.filter((x) => x.id !== id); S.push(); }, add: async (x) => { say('add', x); return null; }, move: async (id, by) => { say('move', id, by); } };
  window.kurokawaTools = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : typeof k === 'string' && /^on[A-Z]/.test(k) ? () => () => {} : async () => null) });
};
async function openPage(br, o) {
  const s = o.web ?? await web(); const base = `http://127.0.0.1:${s.address().port}`; const c = await br.newContext({ viewport: o.view ?? { width: 412, height: 915 }, deviceScaleFactor: o.scale ?? 1, ...(o.phone === false ? {} : { hasTouch: true, isMobile: true }) });
  await c.route((u) => u.origin !== base, (r) => { const got = o.serve?.(r.request().url(), r.request()); if (got) return r.fulfill(got); return r.abort(); });
  await c.addInitScript(shell, { tasks: o.tasks, free: o.free, store: { 'kr.lang': o.lang ?? 'en', 'kt.pc.starter': '1', 'kt.update.lastCheck': String(Date.now()), 'kr.tools.settings': JSON.stringify({ addons: ['anime', 'tv'], ...o.settings }), ...o.store } }); if (o.jobs) await c.addInitScript(injectJobs(o.jobs));
  const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.goto(`${base}/#${o.at ?? '/anime?tab=downloads'}`);
  return { p, c, errs, base, web: s, async close() { await c.close(); if (!o.web) s.close(); } };
}
/** Manga's menu in the page's body (its section is another lane's): the same module the app loads. */
const mountManga = (p, at) => p.evaluate(async ([url, at]) => { const m = await import(url); const b = document.querySelector('.anime-body') ?? document.querySelector('.view > :last-child'); window.__off?.(); b.replaceChildren(); window.__off = m.renderStages(b, 'manga', at); window.__stages = m; }, [chunk('stages'), at]);
module.exports = { openPage, mountManga, chunk, web };
