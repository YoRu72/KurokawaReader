// The pretend device and web for the Fonts page's test (tests/fontspage.cjs): a page with the phone's plugin or the
// Windows shell stubbed, files by path, a web of fonts every request is answered from here (nothing leaves the test),
// the engine's own store. `web`: family → bytes; `files`: path → {bytes, families}; `asked`: the names subtitles did not get.
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const slug = (f) => f.toLowerCase().replace(/\s+/g, '-');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

/** The web: one place answers a search with every font that has the words, its pages and its files; one shows a check. */
function answer(web, u, st) {
  const x = new URL(u); const p = decodeURIComponent(x.pathname); st.asked.push(x.host + p + decodeURIComponent(x.search));
  if (st.check && x.host.includes(st.check)) return { status: 403, headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' }, body: '<title>Just a moment...</title>' };
  if (p.startsWith('/search/')) { const w = p.slice(8).toLowerCase().split(/[\s+]+/); const l = Object.keys(web).filter((f) => w.every((y) => f.toLowerCase().includes(y))); return { status: 200, headers: {}, body: `<html><body>${l.map((f) => `<a href="/${slug(f)}-font-download.html">${f}</a>`).join('') || '<p>Nothing</p>'}</body></html>` }; }
  const by = Object.fromEntries(Object.keys(web).map((f) => [slug(f), f])); let m = /^\/(.+)-font-download\.html$/.exec(p);
  if (m && by[m[1]]) return { status: 200, headers: {}, body: `<html><body><p>Free for personal use</p><a href="/wp-content/fonts/x/${m[1]}.ttf">Download</a></body></html>` };
  m = /^\/wp-content\/fonts\/x\/(.+)\.ttf$/.exec(p); if (m && by[m[1]]) return { status: 200, headers: {}, body: web[by[m[1]]].toString('base64') };
  return { status: 404, headers: {}, body: '' };
}
async function serve({ web = {}, files = {}, check, wait = 0 } = {}) {
  const st = { asked: [], check, wait };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const p = decodeURIComponent(u.pathname); const send = (code, type, b) => { res.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*' }); res.end(b); };
    if (p === '/net') { const a = answer(web, u.searchParams.get('u'), st); setTimeout(() => send(200, 'application/json', JSON.stringify({ ...a, url: u.searchParams.get('u') })), st.wait ? st.wait * (0.3 + ((st.asked.length * 7) % 10) / 10) : 0); return; }
    if (p.startsWith('/at/')) { const f = files[p.slice(4)]; send(f ? 200 : 404, 'application/octet-stream', f ? f.bytes : ''); return; }
    const f = path.join(DIST, p === '/' ? 'index.html' : p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { send(404, 'text/plain', ''); return; } send(200, MIME[path.extname(f)] ?? 'application/octet-stream', fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); return { server, port: server.address().port, st, web, files };
}

/** The page's side. */
function init([port, lang, kind, index, o]) {
  Object.defineProperty(navigator, 'onLine', { get: () => !window.__offline }); // (a machine without a network runs this too)
  window.__ktFontNetTest = true; window.__calls = []; const call = (...a) => { window.__calls.push(a); }; const at = (p) => `http://127.0.0.1:${port}/at/${encodeURIComponent(p)}`;
  const net = async (x) => { if (window.__offline) throw new Error('Failed to fetch'); return (await fetch(`/net?u=${encodeURIComponent(x.url)}`)).json(); };
  const any = (x) => new Proxy(x, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  const dirOf = (p) => p.replace(/[\\/][^\\/]*$/, ''); const listed = (d) => index.filter((f) => dirOf(f.path) === d).map((f) => ({ name: f.path.split(/[\\/]/).pop(), path: f.path, dir: false, size: f.size, mtime: 1 }));
  const read = async (p) => { const r = await fetch(at(p)); if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }; let installed = [];
  if (kind === 'pc') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'win32', titleBar: async () => ({ platform: 'win32', height: 38, fullscreen: false }), list: async () => [], onTasks: () => () => {}, http: net, readFile: read, listDir: async (d) => ({ entries: listed(d) }), pickDir: async () => 'D:\\Shows\\Made Up Show',
    fontDirs: async () => ['C:\\Windows\\Fonts'], fontIndex: async () => index.filter((f) => f.families && /Windows/.test(f.path)).map((f) => ({ path: f.path, size: f.size, mtime: 1, families: f.families })), revealPath: async (p) => call('reveal', p),
    fontInstall: async (x) => { call('install', x.files.map((f) => f.name)); const r = x.files.map((f) => ({ name: f.name, result: 'done', path: `C:\\F\\${f.name}` })); installed.push(...r); return { state: 'ok', files: r }; }, fontInstalled: async () => ({ fonts: installed.map((f) => ({ path: f.path })) }) });
  else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({
    addListener: async () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }), httpRequest: net, localUrl: async (x) => ({ url: at(x.path) }), listDir: async (x) => ({ entries: listed(x.path) }), pickDir: async () => ({ dir: '/sdcard/Shows/Made Up Show' }),
    writeTempBytes: async (x) => { call('temp', x.name); return { path: `/cache/${x.sub}/${x.name}` }; }, shareFiles: async (x) => { call('share', x.paths); }, systemFonts: async () => ({ fonts: [] }) }) } };
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  const S = { 'kt.settings': JSON.stringify({ addons: ['fonts', 'player'], lang, uiMode: 'dark', playerFontsAsk: false, ...o.settings }), 'kr.lang': lang, 'kt.firstrun': '1', 'kt.update.lastCheck': String(Date.now()), 'kt.pc.starter': '1', ...(o.asked ? { 'kt.cache.fontAsked': JSON.stringify(o.asked) } : {}), ...o.storage };
  for (const [k, v] of Object.entries(S)) localStorage.setItem(k, v);
}
/** A page of the app. `kind`: phone | pc. */
async function open(browser, F, { lang, kind, scale = 1, errors = [], ...o }) {
  const ctx = await browser.newContext({ ...(kind === 'phone' ? { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } }), deviceScaleFactor: scale, colorScheme: 'dark', serviceWorkers: 'block', locale: lang === 'ar' ? 'ar' : 'en' });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); const index = Object.entries(F.files).map(([k, f]) => ({ path: k, size: f.bytes.length, families: f.families }));
  await p.addInitScript(init, [F.port, lang, kind, index, o]); await p.goto(`http://127.0.0.1:${F.port}/#${o.at ?? '/fonts'}`); return { ctx, p };
}
/** Files put in through the page's own chooser. */
const add = (p, list) => p.setInputFiles('.fonts-page input[type="file"]:not([webkitdirectory])', list.map(([name, buffer]) => ({ name, mimeType: 'application/octet-stream', buffer })));
/** Something of the app's own database read, or changed. */
const meta = (p, key, change) => p.evaluate(([key, fn]) => new Promise((res, rej) => { const r = indexedDB.open('kurokawa-tools'); r.onerror = () => rej(r.error); r.onsuccess = () => { const s = r.result.transaction('meta', 'readwrite').objectStore('meta'); const g = s.get(key); g.onsuccess = () => { if (!fn) { r.result.close(); res(g.result); return; } const v = new Function('v', fn)(g.result); s.put(v, key).onsuccess = () => { r.result.close(); res(v); }; }; }; }), [key, change]);
module.exports = { serve, open, add, meta, slug, DIST };
