// node tests/fontnetcat.cjs — online fonts: the open catalogue source (fontNet/sources.ts CATALOGUE_1, fetcher.ts), the
// prefetch when a download finishes (fontNet/prefetch.ts) and the open stand-ins (fontNet/twins.ts). Alone (node).
// Never a real site: the network handed to the engine answers every address from a local stub server with made-up
// families (the catalogue's two hosts are mapped onto it; every address asked is recorded, so a refused host is shown
// never to have been asked). Cases: an exact family taken (a similar one not), the right files (400/700, normal/italic,
// TrueType only), both hosts allowed, a file on another host refused, missing or odd fields → «not found» (never a
// throw), the 12-file and 40 MB caps, Arabic text → the arabic subset; the page sources asked before the catalogue (also
// when the user moved it first: its files are split per script);
// a made-up finished download → its missing fonts asked once, at low priority, not at all with the switch off; a
// stand-in only after «not found» everywhere, with its note, not with the switch off, not where the player cannot take
// it for one family.
const http = require('node:http'); const path = require('node:path'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();

/** A made-up tiny font: an sfnt with only a name table. */
function makeFont(family, pad = 64) {
  const names = [[1, family], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const nameLen = 6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0); const buf = Buffer.alloc(12 + 16 + nameLen + pad);
  buf.writeUInt32BE(0x00010000, 0); buf.writeUInt16BE(1, 4); buf.write('name', 12, 'latin1'); buf.writeUInt32BE(28, 20); buf.writeUInt32BE(nameLen, 24);
  const t = 28; buf.writeUInt16BE(0, t); buf.writeUInt16BE(names.length, t + 2); buf.writeUInt16BE(6 + names.length * 12, t + 4); let off = 0;
  names.forEach(([id], i) => { const r = t + 6 + i * 12; buf.writeUInt16BE(3, r); buf.writeUInt16BE(1, r + 2); buf.writeUInt16BE(0x409, r + 4); buf.writeUInt16BE(id, r + 6); buf.writeUInt16BE(strs[i].length, r + 8); buf.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = t + 6 + names.length * 12; for (const s of strs) { s.copy(buf, p); p += s.length; } return buf;
}

// (The catalogue's two hosts are read from its definition once it is loaded: they are written there only.)
let API = '', CDN = ''; const OTHER = 'files.other.invalid';
/** A made-up catalogue entry: files for each weight × style × subset, on the file host (or `host`), in three formats. */
function entry(id, family, o = {}) {
  const weights = o.weights || [400, 700], styles = o.styles || ['normal', 'italic'], subsets = o.subsets || ['latin'];
  const variants = {};
  for (const w of weights) { variants[w] = {}; for (const st of styles) { variants[w][st] = {}; for (const sub of subsets) { const f = `${id}-${sub}-${w}-${st}`; const host = (o.hostOf && o.hostOf(w, st, sub)) || CDN; variants[w][st][sub] = { url: { woff2: `https://${host}/files/${id}@latest/${f}.woff2`, woff: `https://${host}/files/${id}@latest/${f}.woff`, ttf: `https://${host}/files/${id}@latest/${f}.ttf` } }; } } }
  return { id, family, subsets, weights, styles, defSubset: o.defSubset || subsets[0], variable: false, lastModified: '2020-01-01', category: 'sans-serif', version: 'v1', type: o.type || 'google', unicodeRange: {}, variants };
}

(async () => {
  // ---- the stub: the catalogue's list, its entries and its files; any other address 404
  const cat = { list: {}, one: {}, files: {}, raw: {} }; const asked = [];
  const srv = http.createServer((req, res) => {
    const host = req.headers['x-host'] || ''; const u = decodeURIComponent(req.url); asked.push(`${host}${u}`);
    let m;
    if (host === API && (m = /^\/v1\/fonts\?family=(.+)$/.exec(u))) { const q = m[1]; if (cat.raw[q] !== undefined) { res.writeHead(cat.raw[q].status || 200); res.end(cat.raw[q].body); return; } const list = cat.list[q] || []; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(list.map((e) => { const { variants, unicodeRange, ...rest } = e; return rest; }))); return; }
    if (host === API && (m = /^\/v1\/fonts\/([^/?]+)$/.exec(u))) { const e = cat.one[m[1]]; if (!e) { res.writeHead(404); res.end('{}'); return; } res.writeHead(200, { 'content-type': 'application/json' }); res.end(typeof e === 'string' ? e : JSON.stringify(e)); return; }
    if ((host === CDN || host === OTHER) && (m = /^\/files\/[^/]+@latest\/(.+)$/.exec(u))) { const b = cat.files[m[1]]; if (!b) { res.writeHead(404); res.end(); return; } res.writeHead(200); res.end(b); return; }
    res.writeHead(404); res.end();
  }).listen(0);
  await new Promise((r) => setTimeout(r, 50)); const port = srv.address().port;
  // (The engine's network: every address answered by the stub, its host passed along; nothing leaves this machine.)
  const toStub = (u) => { const x = new URL(u); return { url: `http://127.0.0.1:${port}${x.pathname}${x.search}`, host: x.host }; };
  const net = {
    text: async (u) => { const s = toStub(u); const r = await fetch(s.url, { headers: { 'x-host': s.host }, redirect: 'manual' }); return { status: r.status, body: await r.text(), url: u }; },
    bytes: async (u, max) => { const s = toStub(u); const r = await fetch(s.url, { headers: { 'x-host': s.host }, redirect: 'manual' }); let b = new Uint8Array(await r.arrayBuffer()); if (max && b.length > max) b = b.subarray(0, max); return { status: r.status, bytes: b, url: u }; },
  };
  // (A made-up page source that has nothing, on its own stub.)
  const pageHits = []; const psrv = http.createServer((req, res) => { pageHits.push(decodeURIComponent(req.url)); res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><body><a href="/about.htm">About</a></body></html>'); }).listen(0);
  await new Promise((r) => setTimeout(r, 50)); const porig = `http://127.0.0.1:${psrv.address().port}`;
  const pnet = { text: async (u) => (new URL(u).host.startsWith('127.0.0.1') ? (async () => { const r = await fetch(u); return { status: r.status, body: await r.text(), url: u }; })() : net.text(u)), bytes: async (u, m) => (new URL(u).host.startsWith('127.0.0.1') ? (async () => { const r = await fetch(u); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()), url: u }; })() : net.bytes(u, m)) };

  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const out = await esb.build({ stdin: { contents: "export * from './index'; export * as Fx from '../../../../../shared/font-ts/fetcher'; export * as Src from '../../../../../shared/font-ts/source'; export * as Nm from '../../../../../shared/font-ts/normalise'; export * as St from './store'; export * as Tw from '../../../../../shared/font-ts/twins'; export * as Like from './like'; export * as Pf from './prefetch'; export { SOURCES, CATALOGUE_1 } from '../../../../../shared/font-ts/sources'; export { familyNames } from '../fonts';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); const M = mod.exports;
  const C = M.CATALOGUE_1; [API, CDN] = C.hosts; const fx = (fam, o = {}) => M.Fx.fetchFrom(C, fam, net, { familyNames: M.familyNames, maxBytes: 40 << 20, ...o });
  const fileHosts = () => asked.filter((a) => /\/files\//.test(a)).map((a) => a.split('/')[0]);
  const put = (e, pad) => { cat.one[e.id] = e; for (const w of Object.keys(e.variants)) for (const st of Object.keys(e.variants[w])) for (const sub of Object.keys(e.variants[w][st])) { const f = `${e.id}-${sub}-${w}-${st}`; cat.files[`${f}.ttf`] = Buffer.concat([makeFont(e.family, pad), Buffer.from(f)]); cat.files[`${f}.woff2`] = Buffer.from('wOF2' + 'x'.repeat(40)); cat.files[`${f}.woff`] = Buffer.from('wOFF' + 'x'.repeat(40)); } };

  // ---- the definition
  ok('the catalogue: last by default (its files split per script), after the page sources; its hosts are its own two', M.SOURCES.at(-1) === C && C.split === true && M.SOURCES.findIndex((s) => !s.kind) < M.SOURCES.indexOf(C) && C.hosts.length === 2 && C.hosts.every((h) => /^[a-z0-9.-]+$/.test(h)) && !('licenceOf' in C));

  // ---- an exact family, the right files
  const zeta = entry('zeta-sans', 'Zeta Sans', { weights: [300, 400, 700], subsets: ['latin', 'latin-ext', 'cyrillic'] }); put(zeta);
  cat.list['Zeta Sans'] = [entry('zeta-sans-pro', 'Zeta Sans Pro'), zeta];
  asked.length = 0; let r = await fx('Zeta Sans');
  const names = (r.files || []).map((f) => f.name).sort();
  ok(`exact family: saved, 4 files (400/700 × normal/italic, latin) — ${names.join(' ')}`, r.result === 'saved' && names.join() === ['zeta-sans-latin-400-italic.ttf', 'zeta-sans-latin-400-normal.ttf', 'zeta-sans-latin-700-italic.ttf', 'zeta-sans-latin-700-normal.ttf'].join() && r.files.every((f) => M.familyNames(f.bytes).includes('Zeta Sans')), r.result);
  ok('…the similar name (… Pro) never asked; only TrueType files asked, on the file host; the list and the entry on the index host', !asked.some((a) => a.includes('zeta-sans-pro')) && !asked.some((a) => /\.woff2?$/.test(a)) && fileHosts().every((h) => h === CDN) && asked.filter((a) => a.startsWith(API)).length === 2, asked);
  cat.list['Zeta Sans Narrow'] = [entry('zeta-sans', 'Zeta Sans')];
  r = await fx('Zeta Sans Narrow'); ok('…a list whose entries are another family: «notFound»', r.result === 'notFound', r);

  // ---- weights: none of 400/700 → the nearest one; styles: normal only
  const eta = entry('eta-serif', 'Eta Serif', { weights: [100, 300, 900], styles: ['normal'] }); put(eta); cat.list['Eta Serif'] = [eta];
  r = await fx('Eta Serif'); ok(`no 400 or 700: the weight nearest 400 alone (${(r.files || []).map((f) => f.name)})`, r.result === 'saved' && r.files.length === 1 && r.files[0].name === 'eta-serif-latin-300-normal.ttf', r.files && r.files.map((f) => f.name));

  // ---- Arabic text → the arabic subset (and latin); unknown text → the default subset and latin
  const theta = entry('theta-naskh', 'Theta Naskh', { weights: [400], styles: ['normal'], subsets: ['latin', 'arabic', 'cyrillic'], defSubset: 'cyrillic' }); put(theta); cat.list['Theta Naskh'] = [theta];
  const ass = '[Script Info]\nTitle: x\n\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,{\\fnTheta Naskh}مرحبًا بكم\n';
  r = await fx('Theta Naskh', { subsets: M.Nm.subsetsFor(ass) });
  ok(`Arabic text: the arabic and latin subsets (${(r.files || []).map((f) => f.name)})`, r.result === 'saved' && (r.files || []).map((f) => f.name).sort().join() === 'theta-naskh-arabic-400-normal.ttf,theta-naskh-latin-400-normal.ttf', r.files && r.files.map((f) => f.name));
  r = await fx('Theta Naskh');
  ok(`text not known: the default subset and latin (${(r.files || []).map((f) => f.name)})`, r.result === 'saved' && r.files.map((f) => f.name).sort().join() === 'theta-naskh-cyrillic-400-normal.ttf,theta-naskh-latin-400-normal.ttf');
  ok('subsets from text: Arabic, kana, Hangul, Han, tags ignored', M.Nm.subsetsFor(ass).join() === 'latin,arabic' && M.Nm.subsetsFor('[Events]\nDialogue: x,こんにちは').includes('japanese') && M.Nm.subsetsFor('[Events]\nDialogue: x,안녕').includes('korean') && M.Nm.subsetsFor('[Events]\nDialogue: x,你好').includes('chinese-simplified') && M.Nm.subsetsFor('[Events]\nDialogue: x,{\\fnعربي}hello').join() === 'latin');

  // ---- a file on another host: refused, never asked; the rest kept
  const iota = entry('iota-mono', 'Iota Mono', { hostOf: (w, st) => (w === 700 && st === 'italic' ? OTHER : '') }); put(iota); cat.list['Iota Mono'] = [iota];
  asked.length = 0; r = await fx('Iota Mono');
  ok(`a file on another host: refused and never asked, the other three kept (${(r.files || []).length})`, r.result === 'saved' && r.files.length === 3 && !asked.some((a) => a.startsWith(OTHER)), asked);
  const kappa = entry('kappa-sans', 'Kappa Sans', { hostOf: () => OTHER }); put(kappa); cat.list['Kappa Sans'] = [kappa];
  asked.length = 0; r = await fx('Kappa Sans');
  ok('…every file on another host: nothing kept («refused»), that host never asked', r.result === 'refused' && !asked.some((a) => a.startsWith(OTHER)), [r.result, asked]);

  // ---- tolerant: odd answers → «notFound», never a throw
  const odd = [['not json', { body: 'hello' }], ['an object', { body: '{"family":"Lambda Odd"}' }], ['entries without family', { body: '[{"id":"x"},{"family":3,"id":"y"},null,7]' }], ['an entry without id', { body: '[{"family":"Lambda Odd"}]' }]];
  for (const [what, raw] of odd) { cat.raw['Lambda Odd'] = raw; let threw = null; try { r = await fx('Lambda Odd'); } catch (e) { threw = String(e); } ok(`tolerant, the list ${what}: «notFound», no throw`, !threw && r.result === 'notFound', threw || r); }
  delete cat.raw['Lambda Odd'];
  cat.list['Mu Odd'] = [{ id: 'mu-odd', family: 'Mu Odd' }];
  for (const [what, e] of [['not json', 'oops'], ['without variants', { id: 'mu-odd', family: 'Mu Odd' }], ['variants of another shape', { id: 'mu-odd', family: 'Mu Odd', variants: { 400: { normal: { latin: { url: 'x' } } }, abc: 5 } }], ['without a font address', { id: 'mu-odd', family: 'Mu Odd', variants: { 400: { normal: { latin: { url: { svg: `https://${CDN}/a.svg` } } } } } }]]) {
    cat.one['mu-odd'] = e; let threw = null; try { r = await fx('Mu Odd'); } catch (x) { threw = String(x); } ok(`tolerant, the entry ${what}: «notFound», no throw`, !threw && r.result === 'notFound', threw || r);
  }
  cat.raw['Nu Busy'] = { status: 429, body: '{}' }; r = await fx('Nu Busy'); ok('a busy answer (429): «failed», nothing more asked', r.result === 'failed', r);

  // ---- the caps: 12 files; 40 MB
  const xi = entry('xi-sans', 'Xi Sans', { subsets: ['latin', 'arabic', 'cyrillic', 'greek', 'hebrew', 'thai', 'japanese'] }); put(xi); cat.list['Xi Sans'] = [xi];
  r = await fx('Xi Sans', { subsets: M.Nm.subsetsFor('[Events]\nDialogue: مرحبا Привет Γεια שלום สวัสดี こんにちは') });
  ok(`the file cap: 28 files offered, 12 taken (${(r.files || []).length})`, r.result === 'saved' && r.files.length === 12, r.files && r.files.length);
  const omi = entry('omicron-sans', 'Omicron Sans'); put(omi, 15 << 20); cat.list['Omicron Sans'] = [omi];
  r = await fx('Omicron Sans'); const tot = (r.files || []).reduce((a, f) => a + f.bytes.length, 0);
  ok(`the 40 MB cap: four 15 MB files offered, ${(r.files || []).length} kept (${(tot / 1048576).toFixed(1)} MB), stopped there`, r.result === 'saved' && r.files.length === 2 && tot <= 40 << 20, r.files && r.files.length);

  // ---- through the engine: the page sources first, then the catalogue
  let T = 1_000_000; const clock = { now: () => T, sleep: async (ms) => { T += ms; } };
  const mem = { files: new Map(), meta: [] }; let nid = 0;
  const backend = { add: async (f) => { const id = `f${++nid}`; mem.files.set(id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => [...mem.files.values()].flatMap((x) => M.familyNames(x.bytes)), read: async () => JSON.parse(JSON.stringify(mem.meta)), write: async (v) => { mem.meta = JSON.parse(JSON.stringify(v)); } };
  const page = { id: 'a', label: 'a', origin: porig, hosts: [new URL(porig).host], search: (n) => `/find?q=${encodeURIComponent(n)}`, pickResult: (h, f, b) => M.Src.resultByName(h, f, b, /^\/face\/.+\.htm$/), pickFile: (h, b) => M.Src.fileByPath(h, b, /^\/get\/.+\.ttf$/) };
  let prefs = { enabled: true, sources: [], wifiOnly: false, twins: true }; const handed = [];
  const likeNow = async (f, c, d) => M.Like.takeLike(f, c, d);
  const setup = (o = {}) => { ls.clear(); mem.files.clear(); mem.meta = []; asked.length = 0; pageHits.length = 0; handed.length = 0; M._configure({ net: async () => pnet, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: [page, C], prefs: () => prefs, onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, standIn: 'standIn' in o ? o.standIn : (f, t) => { handed.push([f, t]); } }); };
  setup(); r = await M.ensureFonts(['Zeta Sans']); let st = M.stateOf('Zeta Sans');
  ok(`order: the page source asked first, then the catalogue — saved from it (${st.tried.map((x) => `${x.source}:${x.result}`).join(' ')})`, r['Zeta Sans'] === 'saved' && st.tried.map((x) => x.source).join() === 'a,c1' && st.tried[0].result === 'notFound' && st.source === 'c1' && mem.files.size === 4 && pageHits.length >= 1, [st, mem.files.size, pageHits]);
  prefs = { ...prefs, sources: [{ id: 'c1', on: true }, { id: 'a', on: true }] }; setup(); r = await M.ensureFonts(['Zeta Sans']); st = M.stateOf('Zeta Sans');
  ok('…the user\'s order with the catalogue first: still asked last (its files are split per script), the page source first', st.tried.map((x) => x.source).join() === 'a,c1' && st.source === 'c1' && pageHits.length >= 1, st);
  prefs = { ...prefs, sources: [] };

  // ---- the prefetch: a made-up finished download
  const pi = entry('pi-made-up', 'Pi Made Up', { weights: [400], styles: ['normal'] }); put(pi); cat.list['Pi Made Up'] = [pi];
  const rho = entry('rho-made-up', 'Rho Made Up', { weights: [400], styles: ['normal'] }); put(rho); cat.list['Rho Made Up'] = [rho];
  const subText = '[Script Info]\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Default,Pi Made Up,40\nStyle: Sign,Sigma Comes With,40\n\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,hello\n';
  const disk = { '/dl/Show/Show - 01.mkv': Buffer.alloc(10), '/dl/Show/Show - 01.ass': Buffer.from(subText), '/dl/Show/Fonts/sigma.ttf': makeFont('Sigma Comes With') };
  const task = (id) => ({ id, kind: 'torrent', name: 'Show', dir: '/dl', state: 'done', files: [{ index: 0, path: 'Show - 01.mkv', size: 10, done: 10, priority: 1 }, { index: 1, path: 'Show - 01.ass', size: subText.length, done: subText.length, priority: 1 }, { index: 2, path: 'Fonts/sigma.ttf', size: 200, done: 200, priority: 1 }] });
  let mainCalls = 0; const pdeps = (o = {}) => ({ mainFont: async () => { mainCalls++; }, read: async (p) => (disk[p] ? new Uint8Array(disk[p]) : null), missing: async () => ['Pi Made Up', 'Sigma Comes With'], fontsUsed: () => ['Pi Made Up', 'Sigma Comes With'], familyNames: M.familyNames, attached: async () => [], enabled: async () => prefs.enabled, metered: () => false, ...o });
  setup(); M.Pf._forget();
  // (A playing video's family asked at the same moment: it goes first.)
  const [pr, now] = await Promise.all([M.Pf.prefetchFor(task('t1'), pdeps()), M.ensureFonts(['Rho Made Up'])]);
  const log = M._queue().log.map((x) => x.url); const firstPi = log.findIndex((u) => /pi-made-up|Pi%20Made%20Up|Pi\+Made/i.test(u)); const lastRho = log.map((u) => /rho-made-up|Rho%20Made%20Up/i.test(u)).lastIndexOf(true);
  ok(`prefetch: the missing font asked (not the one that came with it), at low priority — after the playing video's (Rho's last request #${lastRho}, Pi's first #${firstPi})`, pr && pr['Pi Made Up'] === 'saved' && !('Sigma Comes With' in pr) && now['Rho Made Up'] === 'saved' && firstPi > lastRho && lastRho >= 0 && !log.some((u) => /Sigma/i.test(u)), [pr, now, log]);
  const n1 = M._queue().log.length; const again = await M.Pf.prefetchFor(task('t1'), pdeps());
  ok('prefetch: the same download finishing again — not asked again', again === null && M._queue().log.length === n1);
  setup(); M.Pf._forget(); prefs = { ...prefs, enabled: false };
  const off = await M.Pf.prefetchFor(task('t2'), pdeps());
  ok('prefetch: the switch off — nothing asked, no request', off === null && M._queue().log.length === 0 && asked.length === 0 && pageHits.length === 0);
  prefs = { ...prefs, enabled: true }; setup(); M.Pf._forget();
  const mob = await M.Pf.prefetchFor(task('t3'), pdeps({ metered: () => true }));
  ok('prefetch: a phone on mobile data — nothing asked', mob === null && M._queue().log.length === 0);
  const plain = await M.Pf.prefetchFor({ ...task('t4'), files: [task('t4').files[0]] }, pdeps());
  ok('prefetch: a download with no subtitle file — nothing asked', plain === null && M._queue().log.length === 0);
  ok(`prefetch: the main Arabic subtitle font (Bahij Nassim) asked ahead once per finished download — not over mobile data (${mainCalls} for t1, t1 again, t2, t3 metered, t4)`, mainCalls === 3);
  ok('prefetch: a download\'s files at their paths (a torrent of several under its own folder)', M.Pf.wholeFiles(task('t5')).map((f) => f.path).join() === '/dl/Show/Show - 01.mkv,/dl/Show/Show - 01.ass,/dl/Show/Fonts/sigma.ttf' && M.Pf.wholeFiles({ ...task('t6'), dir: 'content://x' }).length === 0);

  // ---- stand-ins
  ok('the stand-in table', M.Tw.twinOf('Arial') === 'Arimo' && M.Tw.twinOf('arial bold') === 'Arimo' && M.Tw.twinOf('Helvetica') === 'Arimo' && M.Tw.twinOf('Times New Roman') === 'Tinos' && M.Tw.twinOf('Courier New') === 'Cousine' && M.Tw.twinOf('Calibri') === 'Carlito' && M.Tw.twinOf('Cambria') === 'Caladea' && M.Tw.twinOf('Georgia') === 'Gelasio' && M.Tw.twinOf('Verdana') === null && M.Tw.twinOf('Tahoma') === null && M.Tw.twinOf('Trebuchet MS') === null && M.Tw.twinOf('Zeta Sans') === null);
  for (const [fam, twin] of [['Arimo', 'arimo'], ['Tinos', 'tinos'], ['Carlito', 'carlito'], ['Gelasio', 'gelasio']]) { const e = entry(twin, fam, { weights: [400], styles: ['normal'] }); put(e); cat.list[fam] = [e]; }
  setup(); r = await M.ensureFonts(['Arial']); st = M.stateOf('Arial');
  ok(`a stand-in after «not found» everywhere: «replaced» by Arimo, handed for that family alone (${JSON.stringify(handed)})`, r.Arial === 'replaced' && st.twin === 'Arimo' && !('note' in st) && st.tried.map((x) => `${x.source}:${x.result}`).join() === 'a:notFound,c1:notFound' && handed.length === 1 && handed[0].join() === 'Arial,Arimo' && [...mem.files.values()].every((x) => M.familyNames(x.bytes).includes('Arimo')), [r, st, handed]);
  r = await M.ensureFonts(['Arial']); ok('…asked again the same day: «replaced» again, no new request for Arial', r.Arial === 'replaced' && !M._queue().log.slice(-3).some((x) => /Arial/.test(x.url)), r);
  cat.raw['Times New Roman'] = { status: 500, body: 'x' }; setup(); r = await M.ensureFonts(['Times New Roman']); st = M.stateOf('Times New Roman');
  ok('…not when a source answered otherwise («failed»): no stand-in, Tinos never asked', r['Times New Roman'] === 'failed' && !st.twin && !asked.some((a) => /tinos|Tinos/.test(a)) && handed.length === 0, [r, st]);
  delete cat.raw['Times New Roman'];
  prefs = { ...prefs, twins: false }; setup(); r = await M.ensureFonts(['Calibri']); st = M.stateOf('Calibri');
  ok('…the switch off: «not found», Carlito never asked', r.Calibri === 'notFound' && !st.twin && !st.note && !asked.some((a) => /carlito|Carlito/.test(a)) && handed.length === 0, st);
  prefs = { ...prefs, twins: true };
  setup({ standIn: null }); M._configure({ like: null }); r = await M.ensureFonts(['Georgia']); st = M.stateOf('Georgia');
  ok('…nothing that could draw it for this family alone: not substituted, «not found» (no licence note), Gelasio never asked', r.Georgia === 'notFound' && !('note' in st) && !st.twin && !asked.some((a) => /gelasio|Gelasio/.test(a)), st);
  setup({ standIn: null }); M._configure({ like: likeNow }); r = await M.ensureFonts(['Georgia']); st = M.stateOf('Georgia');
  ok('…as the app is today (like.ts): the face of the same widths fetched and drawn for that family, said', r.Georgia === 'replaced' && st.twin === 'Gelasio' && st.by === 'like', st);
  setup(); r = await M.ensureFonts(['Verdana']); st = M.stateOf('Verdana');
  ok('…a face with no stand-in (Verdana): «not found», no note', r.Verdana === 'notFound' && !st.note && !st.twin, st);

  srv.close(); psrv.close();
  console.log(`\nfontnetcat: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
