// node tests/fontnetcheck.cjs — online fonts, a source's check page shown to the user (fontNet/index.ts openCheck,
// fontNet/appNet.ts appPageView). A local stub server stands in for a made-up source with a made-up check page; the
// page view is a stub that records everything asked of it. Never a real site. Cases: open → the user passes and says
// «yes» → one new walk of the source → saved; the check shown again → «needs you», never opened again by itself;
// «no» → no request; the page view asked only to open (and closed by the user) — nothing evaluated in it; a check met
// at the file → the font page shown, never the file; one page per host at a time; the app's own adapter (computer
// bridge, phone plugin, web) calls only captureUrl with a marker no address carries; 10 open/close rounds leave no
// listener, holder or open page behind.
const http = require('node:http'); const path = require('node:path'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 120000).unref();

/** A made-up tiny font: an sfnt with only a name table. */
function makeFont(family) {
  const names = [[1, family], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const nameLen = 6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0); const buf = Buffer.alloc(12 + 16 + nameLen + 64);
  buf.writeUInt32BE(0x00010000, 0); buf.writeUInt16BE(1, 4); buf.write('name', 12, 'latin1'); buf.writeUInt32BE(28, 20); buf.writeUInt32BE(nameLen, 24);
  const t = 28; buf.writeUInt16BE(0, t); buf.writeUInt16BE(names.length, t + 2); buf.writeUInt16BE(6 + names.length * 12, t + 4); let off = 0;
  names.forEach(([id], i) => { const r = t + 6 + i * 12; buf.writeUInt16BE(3, r); buf.writeUInt16BE(1, r + 2); buf.writeUInt16BE(0x409, r + 4); buf.writeUInt16BE(id, r + 6); buf.writeUInt16BE(strs[i].length, r + 8); buf.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = t + 6 + names.length * 12; for (const s of strs) { s.copy(buf, p); p += s.length; } return buf;
}
const CHECK = '<html><head><title>Just a moment...</title></head><body><div id="challenge-platform">Made-up check</div></body></html>';
const slug = (s) => s.toLowerCase().replace(/\s+/g, '-');

/** A made-up source. `check`: 'none' | 'all' (every page) | 'file' (only the file's address). */
function site(fonts) {
  const s = { hits: [], fonts, check: 'none' };
  s.srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url); s.hits.push(u);
    if (s.check === 'all' || (s.check === 'file' && u.startsWith('/get/'))) { res.writeHead(503, { 'content-type': 'text/html' }); res.end(CHECK); return; }
    let m;
    if ((m = /^\/find\?q=(.+)$/.exec(u))) { const list = Object.keys(s.fonts).filter((k) => k.toLowerCase() === m[1].toLowerCase()); res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html><body>${list.map((k) => `<a href="/face/${slug(k)}.htm">${k}</a>`).join('')}</body></html>`); return; }
    if ((m = /^\/face\/(.+)\.htm$/.exec(u))) { const k = Object.keys(s.fonts).find((x) => slug(x) === m[1]); if (!k) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html><body><h1>${k}</h1><p>100% Free</p><a href="/get/${slug(k)}.ttf">Download</a></body></html>`); return; }
    if ((m = /^\/get\/(.+)\.ttf$/.exec(u))) { const k = Object.keys(s.fonts).find((x) => slug(x) === m[1]); if (!k) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(s.fonts[k]); return; }
    res.writeHead(404); res.end();
  }).listen(0);
  s.origin = () => `http://127.0.0.1:${s.srv.address().port}`; s.host = () => `127.0.0.1:${s.srv.address().port}`;
  return s;
}

const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * from './index'; export * as Src from '../../../../../shared/font-ts/source'; export * as St from './store'; export * as AN from './appNet'; export { familyNames } from '../fonts';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};

(async () => {
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const M = await load();
  const A = site({ 'Kestrel Made Up': makeFont('Kestrel Made Up') }); await new Promise((r) => setTimeout(r, 50));
  const def = { id: 'a', label: 'a', origin: A.origin(), hosts: [A.host()], search: (n) => `/find?q=${encodeURIComponent(n)}`, pickResult: (h, f, b) => M.Src.resultByName(h, f, b, /^\/face\/.+\.htm$/), pickFile: (h, b) => M.Src.fileByPath(h, b, /^\/get\/.+\.ttf$/), licence: M.Src.licenceFromText };
  const net = { text: async (u) => { const r = await fetch(u, { redirect: 'manual' }); return { status: r.status, body: await r.text(), url: u }; }, bytes: async (u) => { const r = await fetch(u, { redirect: 'manual' }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()), url: u }; } };
  let T = 1_000_000; const clock = { now: () => T, sleep: async (ms) => { T += ms; } };
  const mem = { files: new Map(), meta: [] }; let nid = 0;
  const backend = { add: async (f) => { const id = `f${++nid}`; mem.files.set(id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => [...mem.files.values()].flatMap((x) => M.familyNames(x.bytes)), read: async () => JSON.parse(JSON.stringify(mem.meta)), write: async (v) => { mem.meta = JSON.parse(JSON.stringify(v)); } };
  // (The page view: every property asked of it recorded; «the user» acts while it is open, then closes it.)
  const view = { calls: [], keys: new Set(), user: async () => undefined };
  const pv = new Proxy({ open: async (url, title) => { view.calls.push(['open', url, title]); await view.user(url); view.calls.push(['close']); return true; } }, { get: (t, k) => { view.keys.add(String(k)); return t[k]; } });
  const prefs = { enabled: true, sources: [], wifiOnly: false };
  const setup = () => { ls.clear(); mem.files.clear(); mem.meta = []; A.hits.length = 0; view.calls.length = 0; view.keys.clear(); view.user = async () => undefined; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: [def], prefs: () => prefs, onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, pageView: async () => pv }); };
  const FAM = 'Kestrel Made Up'; const searchUrl = `${A.origin()}/find?q=${encodeURIComponent(FAM)}`;
  const searches = () => A.hits.filter((h) => h.startsWith('/find')).length;

  // 1. a check, then the user passes it and says «yes»
  setup(); A.check = 'all';
  let r = await M.ensureFonts([FAM]); let st = M.stateOf(FAM);
  ok('a check page: «needs you», its host kept, nothing opened by itself', r[FAM] === 'needsUser' && st.host === A.host() && view.calls.length === 0, [r, st, view.calls]);
  A.hits.length = 0; view.user = async () => { A.check = 'none'; };
  let yes = await M.openCheck({ host: st.host, family: FAM, title: 'Made-up title', finished: async () => true }); st = M.stateOf(FAM);
  ok(`open → the user passes it → «yes»: one new walk (${A.hits.join(' ')}), saved`, yes === true && r && st.state === 'saved' && searches() === 1 && A.hits.length === 3 && mem.files.size === 1, [yes, st, A.hits]);
  ok('the page shown: the source\'s page that showed the check, with the title given', view.calls.length === 2 && view.calls[0][1] === searchUrl && view.calls[0][2] === 'Made-up title' && view.calls[1][0] === 'close', view.calls);

  // 2. the check shown again
  setup(); A.check = 'all'; await M.ensureFonts([FAM]); A.hits.length = 0;
  yes = await M.openCheck({ host: A.host(), family: FAM, title: 't', finished: async () => true }); st = M.stateOf(FAM);
  await clock.sleep(5000); await new Promise((r2) => setTimeout(r2, 300));
  ok(`the check shown again: «needs you», asked once (${A.hits.join(' ')}), the page opened once — not again by itself`, yes === true && st.state === 'needsUser' && A.hits.length === 1 && view.calls.filter((c) => c[0] === 'open').length === 1, [st, A.hits, view.calls]);

  // 3. «no» (or closed without passing)
  setup(); A.check = 'all'; await M.ensureFonts([FAM]); A.hits.length = 0;
  yes = await M.openCheck({ host: A.host(), family: FAM, title: 't', finished: async () => false }); st = M.stateOf(FAM);
  ok('«no»: no request, still «needs you», the host still left alone', yes === false && A.hits.length === 0 && st.state === 'needsUser' && M._queue().paused(A.host()), [st, A.hits]);
  yes = await M.openCheck({ host: A.host(), family: FAM, title: 't', finished: async () => { throw new Error('sheet gone'); } });
  ok('the question gone (back): no request', yes === false && A.hits.length === 0);

  // 4. nothing but open asked of the page view (`then`: the promise that hands it over looking at it, not a call)
  ok(`the page view asked only to open (${[...view.keys].join(',')}); only open/close happened`, [...view.keys].every((k) => k === 'open' || k === 'then') && view.keys.has('open') && view.calls.every((c) => c[0] === 'open' || c[0] === 'close'), [...view.keys]);

  // 5. a check met at the file: the font page shown, never the file's address
  setup(); A.check = 'file'; await M.ensureFonts([FAM]); A.hits.length = 0;
  await M.openCheck({ host: A.host(), family: FAM, title: 't', finished: async () => false });
  ok('a check at the file: the font page shown', view.calls[0] && view.calls[0][1] === `${A.origin()}/face/${slug(FAM)}.htm`, view.calls);
  setup(); A.check = 'file'; await M.ensureFonts([FAM]);
  ok('a check at the file: the file\'s address kept with the pause (the computer\'s window may be sent there), gone once resumed', M._queue().checkFile(A.host()) === `${A.origin()}/get/${slug(FAM)}.ttf` && (M.resumeHost(A.host()), M._queue().checkFile(A.host()) === null), A.hits);
  setup(); A.check = 'all'; await M.ensureFonts([FAM]);
  ok('a check at the search: no file address', M._queue().checkFile(A.host()) === null);

  // 6. one page per host at a time
  setup(); A.check = 'all'; await M.ensureFonts([FAM]); A.hits.length = 0;
  let release; view.user = () => new Promise((r2) => { release = r2; });
  const first = M.openCheck({ host: A.host(), family: FAM, title: 't', finished: async () => false });
  await new Promise((r2) => setTimeout(r2, 50));
  const second = await M.openCheck({ host: A.host(), family: FAM, title: 't', finished: async () => true });
  release(); await first;
  ok('a second tap while the page is open: not opened twice, nothing sent', second === false && view.calls.filter((c) => c[0] === 'open').length === 1 && A.hits.length === 0 && M._opening() === 0, view.calls);

  // 7. the app's own adapter: only captureUrl, its marker never an address
  const rec = (impl) => { const keys = []; const o = new Proxy(impl, { get: (t, k) => { keys.push(String(k)); return t[k]; } }); return { o, keys }; };
  let got = null; const pc = rec({ captureUrl: async (x) => { got = x; return null; } });
  global.kurokawaTools = pc.o; delete global.Capacitor;
  let shown = await (await M.AN.appPageView()).open('https://made-up.invalid/find?q=x', 'T');
  ok(`computer: only captureUrl asked (${pc.keys.join(',')}), a marker no address carries`, shown === true && pc.keys.every((k) => k === 'captureUrl') && got && got.marker === M.AN.NEVER && !got.url.includes(got.marker) && got.title === 'T', [pc.keys, got]);
  delete global.kurokawaTools; got = null; const ph = rec({ captureUrl: async (x) => { got = x; return { url: null }; } });
  global.Capacitor = { Plugins: { KurokawaTools: ph.o } };
  shown = await (await M.AN.appPageView()).open('https://made-up.invalid/p', 'T');
  ok(`phone: only captureUrl asked (${ph.keys.join(',')})`, shown === true && ph.keys.every((k) => k === 'captureUrl') && got && got.marker === M.AN.NEVER, [ph.keys, got]);
  delete global.Capacitor;
  ok('the web (no page view): false, nothing opened', (await (await M.AN.appPageView()).open('https://made-up.invalid/p', 'T')) === false);

  // 8. 10 open/close rounds: nothing left behind
  setup(); A.check = 'all'; await M.ensureFonts([FAM]);
  const c0 = { subs: M._subCount(), open: M._opening(), hold: M._retryHolders() };
  for (let i = 0; i < 10; i++) await M.openCheck({ host: A.host(), family: FAM, title: 't', finished: async () => i % 2 === 0 });
  const c1 = { subs: M._subCount(), open: M._opening(), hold: M._retryHolders() };
  ok(`10 open/close rounds: listeners, holders and open pages unchanged (${JSON.stringify(c0)} → ${JSON.stringify(c1)}), 10 pages`, JSON.stringify(c0) === JSON.stringify(c1) && c1.open === 0 && view.calls.filter((c) => c[0] === 'open').length === 10, [c0, c1]);

  A.srv.close();
  console.log(`\nfontnetcheck: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack || e); process.exit(1); });
