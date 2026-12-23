// node tests/fontnet.cjs — online fonts, the engine (src/player/fontNet). Alone (node): local stub servers stand in for
// three made-up sources with made-up pages; every font is a tiny one built here with the family name wanted. Never a
// real site. Cases (kit test plan): 1 exact family on the first source; 2 only on the third — asked in order; 3 a
// similar but different name not taken; 4 a file whose name table says another family — thrown away, the next source
// tried; 5 a page with status 200 in place of a font — refused by its first bytes; 6 a zip with one font among other
// files; 7 a zip with a path that climbs out — refused, nothing kept; 8 over the size cap; 9 a check page — that host
// left alone, «needs you», nothing retried; 10 offline — no miss kept, fetched once the network is back; 11 found
// nowhere — a miss kept a day; 12 two asks for one family at once — one job, one download, one hand-over; 13 never
// more than one request a second to a host; 14 a redirect to a host off the allow-list — refused, that host never
// asked; 15 WOFF — unsupported; 16 the cache over its cap — the least recently used go, a font in use stays; 18 a
// trial label — skipped; 21 switched off — no request. The name normaliser alone. Then 17 on a stubbed phone: a
// styled track whose font is missing — the font fetched after the open, put in the player's fonts folder, the renderer
// rebuilt once, the track never touched.
const http = require('node:http'); const path = require('node:path'); const fs = require('node:fs'); const zlib = require('node:zlib'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src'); const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist');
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
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return (b) => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
/** A made-up zip: [name, bytes, deflate?] entries. */
function makeZip(entries) {
  const locals = []; const cds = []; let off = 0;
  for (const [name, data, deflate] of entries) {
    const nb = Buffer.from(name); const body = deflate ? zlib.deflateRawSync(data) : data; const crc = CRC(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(deflate ? 8 : 0, 10); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nb.length, 28); cd.writeUInt32LE(off, 42);
    locals.push(lh, nb, body); cds.push(cd, nb); off += 30 + nb.length + body.length;
  }
  const cdBuf = Buffer.concat(cds); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}
const CHALLENGE = '<html><head><title>Just a moment...</title></head><body><div id="challenge-platform"></div></body></html>';
const slug = (s) => s.toLowerCase().replace(/\s+/g, '-');

/** A made-up source site: `fonts` maps a family to what its file link serves ({ bytes, ext, label, status, page, redirect }). */
function site(fonts) {
  const s = { hits: [], times: [], fonts, mode: 'ok' };
  s.srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url); s.hits.push(u); s.times.push(Date.now());
    if (s.mode === 'challenge') { res.writeHead(503, { 'content-type': 'text/html' }); res.end(CHALLENGE); return; }
    let m;
    if ((m = /^\/find\?q=(.+)$/.exec(u))) {
      const q = m[1]; const e = s.fonts[q] || Object.entries(s.fonts).find(([k]) => k.toLowerCase() === q.toLowerCase())?.[1];
      if (e && e.redirect) { res.writeHead(302, { location: e.redirect }); res.end(); return; }
      const list = Object.keys(s.fonts).filter((k) => k.toLowerCase().includes(q.toLowerCase().split(' ')[0]));
      res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html><body>${list.map((k) => `<a href="/face/${slug(k)}.htm">${k}</a>`).join('')}<a href="/about.htm">About</a></body></html>`); return;
    }
    if ((m = /^\/face\/(.+)\.htm$/.exec(u))) {
      const k = Object.keys(s.fonts).find((x) => slug(x) === m[1]); if (!k) { res.writeHead(404); res.end(); return; }
      const e = s.fonts[k]; res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html><body><h1>${k}</h1><p>${e.label || 'Free for personal use'}</p><a href="/get/${slug(k)}.${e.ext || 'ttf'}">Download</a></body></html>`); return;
    }
    if ((m = /^\/get\/(.+)\.(\w+)$/.exec(u))) {
      const k = Object.keys(s.fonts).find((x) => slug(x) === m[1]); const e = k && s.fonts[k]; if (!e) { res.writeHead(404); res.end(); return; }
      res.writeHead(e.status || 200, { 'content-type': 'application/octet-stream' }); res.end(e.bytes); return;
    }
    res.writeHead(404); res.end();
  }).listen(0);
  s.origin = () => `http://127.0.0.1:${s.srv.address().port}`; s.host = () => `127.0.0.1:${s.srv.address().port}`; s.reset = () => { s.hits.length = 0; s.times.length = 0; };
  return s;
}

const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * from './index'; export * as Fx from '../../../../../shared/font-ts/fetcher'; export * as Src from '../../../../../shared/font-ts/source'; export * as Nm from '../../../../../shared/font-ts/normalise'; export * as St from './store'; export * as Qu from '../../../../../shared/font-ts/queue'; export { SOURCE_1, SOURCES } from '../../../../../shared/font-ts/sources'; export { familyNames } from '../fonts';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};

(async () => {
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const M = await load();

  // ---- the name normaliser
  const N = M.Nm.normFamily;
  ok('normaliser: style words, case, dashes, underscores and camel case meet', N('Foo-Bold') === N('foo bold') && N('FooBold') === N('Foo') && N('Foo_Sans Extra Bold Italic') === N('foo sans') && N('FOO SANS 700') === N('Foo Sans') && N('@Foo') === N('foo'), [N('Foo-Bold'), N('FooBold'), N('Foo_Sans Extra Bold Italic')]);
  ok('normaliser: «MT», «Std», «Pro», a width kept (another cut)', N('Foo MT') !== N('Foo') && N('Foo Std') !== N('Foo') && N('Foo Pro') !== N('Foo') && N('Foo Condensed') !== N('Foo'), [N('Foo MT'), N('Foo Std')]);
  ok('normaliser: a style word alone stays a name; Arabic letters kept; empty never matches', N('Bold') === 'bold' && N('خط تجريبي') === N('خط  تجريبي') && N('خط تجريبي') !== '' && N('---') === '' && !M.Nm.sameFamily('---', '___'), [N('Bold'), N('خط تجريبي')]);

  // ---- three made-up sources
  const A = site({}), B = site({}), C = site({}), OFF = site({});
  await new Promise((r) => setTimeout(r, 50));
  const def = (id, s) => ({ id, label: id, origin: s.origin(), hosts: [s.host()], search: (n) => `/find?q=${encodeURIComponent(n)}`, pickResult: (h, f, b) => M.Src.resultByName(h, f, b, /^\/face\/.+\.htm$/), pickFile: (h, b) => M.Src.fileByPath(h, b, /^\/get\/.+\.(ttf|otf|ttc|zip|woff2?)$/), licence: M.Src.licenceFromText });
  const net = { text: async (u) => { const r = await fetch(u, { redirect: 'manual' }); return { status: r.status, body: await r.text(), url: u, location: r.headers.get('location') || undefined }; }, bytes: async (u) => { const r = await fetch(u, { redirect: 'manual' }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()), url: u, location: r.headers.get('location') || undefined }; } };
  // (A clock that only moves when asked to wait: the pace is checked without waiting.)
  let T = 1_000_000; const clock = { now: () => T, sleep: async (ms) => { T += ms; } };
  // (The store in memory.)
  const mem = { files: new Map(), meta: [] }; let nid = 0;
  const backend = { add: async (f) => { const id = `f${++nid}`; mem.files.set(id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => [...mem.files.values()].flatMap((x) => M.familyNames(x.bytes)), read: async () => JSON.parse(JSON.stringify(mem.meta)), write: async (v) => { mem.meta = JSON.parse(JSON.stringify(v)); }, fonts: async () => [...mem.files.values()].map((x) => ({ names: M.familyNames(x.bytes), read: async () => x.bytes })) };
  let readies = 0; let prefs = { enabled: true, sources: [], wifiOnly: false }; let online = true;
  const setup = (o = {}) => { ls.clear(); mem.files.clear(); mem.meta = []; readies = 0; for (const s of [A, B, C, OFF]) s.reset(); M._configure({ net: async () => net, clock: o.clock || clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: [def('a', A), def('b', B), def('c', C)], prefs: () => prefs, onReady: () => { readies++; }, online: () => online, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => o.cap ?? 500 << 20, origins: {} }); };
  const only = (fam) => mem.files.size > 0 && [...mem.files.values()].every((x) => M.familyNames(x.bytes).includes(fam));

  // 1. exact family on the first source — and 13 with the real clock: the stub site's own times
  A.fonts = { 'Alpha Test Sans': { bytes: makeFont('Alpha Test Sans') } };
  setup({ clock: M.Qu.realClock });
  let r = await M.ensureFonts(['Alpha Test Sans']); let st = M.stateOf('Alpha Test Sans');
  ok(`1. exact family on the first source: saved, verified, handed over once (${A.hits.join(' ')})`, r['Alpha Test Sans'] === 'saved' && only('Alpha Test Sans') && readies === 1 && st.source === 'a' && !('licence' in st) && A.hits.length === 3, [r, readies, st, A.hits]);
  const gaps = A.times.slice(1).map((t, i) => t - A.times[i]);
  ok(`13. one request a second to a host, real clock (gaps ${gaps.join(', ')} ms)`, gaps.length === 2 && gaps.every((g) => g >= 990), gaps);
r = await M.ensureFonts(['alpha-test-sans']); ok('…asked again (another spelling): the same font under that name, no request, the player told', r['alpha-test-sans'] === 'present' && A.hits.length === 3 && readies === 2 && [...mem.files.values()].some((x) => M.familyNames(x.bytes).includes('alpha-test-sans')), [r, A.hits.length, readies]);

  // 2. only on the third source
  A.fonts = {}; B.fonts = {}; C.fonts = { 'Gamma Made Up': { bytes: makeFont('Gamma Made Up'), label: '100% Free' } }; setup();
  r = await M.ensureFonts(['Gamma Made Up']); st = M.stateOf('Gamma Made Up');
  ok('2. only on the third source: the sources asked in order, saved from the third', r['Gamma Made Up'] === 'saved' && st.source === 'c' && JSON.stringify(st.tried) === JSON.stringify([{ source: 'a', result: 'notFound' }, { source: 'b', result: 'notFound' }, { source: 'c', result: 'saved' }]), st);
  // (the user's order: c turned off, b first)
  prefs = { ...prefs, sources: [{ id: 'b', on: true }, { id: 'c', on: false }, { id: 'a', on: true }] }; setup();
  r = await M.ensureFonts(['Gamma Made Up']); st = M.stateOf('Gamma Made Up');
  ok('…the user\'s order and switches: b, then a; c (off) never asked', r['Gamma Made Up'] === 'notFound' && st.tried.map((x) => x.source).join() === 'b,a' && C.hits.length === 0, [st, C.hits]);
  prefs = { ...prefs, sources: [] };

  // 3. a similar but different name
  A.fonts = { 'Delta Face Pro': { bytes: makeFont('Delta Face Pro') }, 'Delta Faces': { bytes: makeFont('Delta Faces') } }; setup();
  r = await M.ensureFonts(['Delta Face']);
  ok('3. similar names on the result page (… Pro, …s): not taken, nothing downloaded', r['Delta Face'] === 'notFound' && !A.hits.some((h) => h.startsWith('/face/') || h.startsWith('/get/')) && mem.files.size === 0, [r, A.hits]);

  // 4. a wrong name table on the first source, the right one on the second
  // (The sources are asked side by side, so `tried` stands in the order they answered.)
  const said = (x, id) => (x.tried.find((y) => y.source === id) || {}).result;
  A.fonts = { 'Echo Made Up': { bytes: makeFont('Some Other Face') } }; B.fonts = { 'Echo Made Up': { bytes: makeFont('Echo Made Up') } }; setup();
  r = await M.ensureFonts(['Echo Made Up']); st = M.stateOf('Echo Made Up');
  ok('4. another family in the name table: thrown away («wrongFont»), the next source tried and saved', r['Echo Made Up'] === 'saved' && said(st, 'a') === 'wrongFont' && st.source === 'b' && only('Echo Made Up'), st);

  // 5. a page with status 200 in place of a font
  A.fonts = { 'Fox Made Up': { bytes: Buffer.from('<html><body>Download will start soon</body></html>') } }; B.fonts = {}; setup();
  r = await M.ensureFonts(['Fox Made Up']); st = M.stateOf('Fox Made Up');
  ok('5. a page (200) in place of a font: refused by its first bytes, nothing kept', r['Fox Made Up'] === 'wrongFont' && said(st, 'a') === 'wrongFont' && mem.files.size === 0, st);

  // 6. a zip with one font and other files (a nested archive never opened)
  A.fonts = { 'Golf Made Up': { ext: 'zip', bytes: makeZip([['readme.txt', Buffer.from('hello')], ['inner.zip', makeZip([['x/Golf Made Up.ttf', makeFont('Golf Made Up')]])], ['fonts/GolfMadeUp-Regular.ttf', makeFont('Golf Made Up'), true], ['preview.png', Buffer.alloc(40)]]) } }; setup();
  r = await M.ensureFonts(['Golf Made Up']);
  ok('6. a zip (deflated font, a text, a picture, a nested zip): the one font taken, the rest ignored', r['Golf Made Up'] === 'saved' && mem.files.size === 1 && [...mem.files.values()][0].name === 'GolfMadeUp-Regular.ttf' && only('Golf Made Up'), [r, [...mem.files.values()].map((x) => x.name)]);

  // 7. a zip with a path that climbs out
  for (const bad of ['../evil.ttf', 'fonts/../../evil.ttf', '/abs/evil.ttf', 'C:/evil.ttf']) {
    A.fonts = { 'Hotel Made Up': { ext: 'zip', bytes: makeZip([['ok/HotelMadeUp.ttf', makeFont('Hotel Made Up')], [bad, makeFont('Hotel Made Up')]]) } }; setup();
    r = await M.ensureFonts(['Hotel Made Up']);
    ok(`7. a zip with «${bad}»: the archive refused, nothing kept`, r['Hotel Made Up'] !== 'saved' && mem.files.size === 0 && mem.meta.length === 0, [r, mem.files.size]);
  }

  // 8. over the size cap (a 41 MB file through the engine; and the fetch's own cap alone)
  A.fonts = { 'India Made Up': { bytes: Buffer.concat([makeFont('India Made Up'), Buffer.alloc(41 << 20)]) } }; setup();
  r = await M.ensureFonts(['India Made Up']);
  ok('8. a file over 40 MB: stopped, «tooBig», nothing kept', r['India Made Up'] === 'tooBig' && mem.files.size === 0, r);
  A.fonts = { 'India Made Up': { bytes: makeFont('India Made Up', 4000) } };
  const small = await M.Fx.fetchFrom(def('a', A), 'India Made Up', net, { familyNames: M.familyNames, maxBytes: 1000 });
  ok('…and a cap of 1000 bytes: «tooBig»', small.result === 'tooBig', small);
  A.fonts = { 'India Made Up': { ext: 'zip', bytes: makeZip([['IndiaMadeUp.ttf', makeFont('India Made Up', 4000), true]]) } };
  const zbig = await M.Fx.fetchFrom(def('a', A), 'India Made Up', net, { familyNames: M.familyNames, maxBytes: 2000 });
  ok('…a font inside a zip over the cap (unpacked size): «tooBig»', zbig.result === 'tooBig', zbig);

  // 9. a check page
  A.fonts = { 'Juliet Made Up': { bytes: makeFont('Juliet Made Up') } }; B.fonts = {}; C.fonts = {}; setup(); A.mode = 'challenge';
  r = await M.ensureFonts(['Juliet Made Up']); const h1 = A.hits.length; st = M.stateOf('Juliet Made Up');
  ok(`9. a check page: «needsUser», that host paused after ${h1} request`, r['Juliet Made Up'] === 'needsUser' && h1 === 1 && st.host === A.host() && M._queue().paused(A.host()), [r, h1, st]);
  r = await M.ensureFonts(['Kilo Made Up']);
  ok('…another family: that host not asked again (the others are), «needsUser»', A.hits.length === 1 && r['Kilo Made Up'] === 'needsUser' && B.hits.length >= 2, [A.hits.length, r]);
  A.mode = 'ok'; M.resumeHost(A.host()); r = await M.ensureFonts(['Juliet Made Up']);
  ok('…once the user has passed it himself: asked again, saved', r['Juliet Made Up'] === 'saved', r);

  // 10. offline
  A.fonts = { 'Lima Made Up': { bytes: makeFont('Lima Made Up') } }; setup(); online = false;
  r = await M.ensureFonts(['Lima Made Up']);
  ok('10. offline: «offline», no request, no miss kept', r['Lima Made Up'] === 'offline' && A.hits.length === 0 && !M._queue().missOf(M.Nm.normFamily('Lima Made Up')), r);
  online = true; const throwing = { text: async () => { throw new Error('network unreachable'); }, bytes: async () => { throw new Error('network unreachable'); } };
  M._configure({ net: async () => throwing }); r = await M.ensureFonts(['Lima Made Up']);
  ok('…the network failing mid-way: «offline», no miss kept', r['Lima Made Up'] === 'offline' && !M._queue().missOf(M.Nm.normFamily('Lima Made Up')), r);
  M._configure({ net: async () => net }); r = await M.ensureFonts(['Lima Made Up']);
  ok('…the network back: fetched at the next ask', r['Lima Made Up'] === 'saved', r);

  // 11. found nowhere
  A.fonts = {}; setup();
  r = await M.ensureFonts(['Mike Made Up']); const n1 = A.hits.length + B.hits.length + C.hits.length;
  ok(`11. found nowhere: «notFound», a miss kept (${n1} requests)`, r['Mike Made Up'] === 'notFound' && !!M._queue().missOf(M.Nm.normFamily('Mike Made Up')) && readies === 0, r);
  r = await M.ensureFonts(['Mike Made Up']);
  ok('…asked again the same day: no request', r['Mike Made Up'] === 'notFound' && A.hits.length + B.hits.length + C.hits.length === n1);
  T += 25 * 3600_000; r = await M.ensureFonts(['Mike Made Up']);
  ok('…a day later: asked again', A.hits.length + B.hits.length + C.hits.length > n1);
  r = await M.ensureFonts(['Mike Made Up'], { force: true }); ok('…«force» sets the day aside', A.hits.length + B.hits.length + C.hits.length > n1 + 3);

  // 12. two subtitles asking the same family at once
  A.fonts = { 'November Made Up': { bytes: makeFont('November Made Up') } }; setup();
  const [r1, r2] = await Promise.all([M.ensureFonts(['November Made Up', 'Oscar Made Up']), M.ensureFonts(['november made up'])]);
  ok(`12. two asks at once: one job, one download (${A.hits.filter((h) => h.startsWith('/get/november')).length}), one hand-over`, r1['November Made Up'] === 'saved' && r2['november made up'] === 'saved' && A.hits.filter((h) => h.startsWith('/get/november')).length === 1 && mem.files.size === 1 && readies === 1, [r1, r2, readies, A.hits]);

  // 13. the pace with the made-up clock: three families, three sources
  A.fonts = { 'Papa One': { bytes: makeFont('Papa One') } }; B.fonts = {}; C.fonts = {}; setup();
  await M.ensureFonts(['Papa One', 'Papa Two', 'Papa Three', 'Papa Four']);
  const byHost = {}; for (const x of M._queue().log) (byHost[x.host] = byHost[x.host] || []).push(x.at);
  const minGap = Math.min(...Object.values(byHost).flatMap((ts) => ts.slice(1).map((t, i) => t - ts[i]))); const total = M._queue().log.length;
  ok(`13. ${total} requests to ${Object.keys(byHost).length} hosts: never two within a second at one host (least gap ${minGap} ms)`, total >= 9 && minGap >= 1000, byHost);

  // 14. a redirect to a host off the allow-list
  A.fonts = { 'Quebec Made Up': { redirect: `${OFF.origin()}/find?q=Quebec%20Made%20Up` } }; OFF.fonts = { 'Quebec Made Up': { bytes: makeFont('Quebec Made Up') } }; setup();
  const red = await M.Fx.fetchFrom(def('a', A), 'Quebec Made Up', net, { familyNames: M.familyNames, maxBytes: 1 << 20 });
  r = await M.ensureFonts(['Quebec Made Up']);
  ok('14. a redirect to another host: refused, that host never asked', red.result === 'refused' && red.host === OFF.host() && OFF.hits.length === 0 && r['Quebec Made Up'] !== 'saved', [red, OFF.hits]);
  const followed = { text: async (u) => { const x = await net.text(u.replace(A.origin(), OFF.origin())); return { ...x, url: u.replace(A.origin(), OFF.origin()) }; }, bytes: net.bytes };
  const red2 = await M.Fx.fetchFrom(def('a', A), 'Quebec Made Up', followed, { familyNames: M.familyNames, maxBytes: 1 << 20 });
  ok('…a client that followed it already (answered from another host): refused', red2.result === 'refused', red2);

  // 15. WOFF
  const woff = Buffer.concat([Buffer.from('wOFF'), makeFont('Romeo Made Up').subarray(4)]);
  A.fonts = { 'Romeo Made Up': { ext: 'woff', bytes: woff } }; setup();
  r = await M.ensureFonts(['Romeo Made Up']);
  ok('15. a WOFF file: «unsupported» (not converted), nothing kept', r['Romeo Made Up'] === 'unsupported' && mem.files.size === 0, r);

  // 16. the cache over its cap
  setup(); const store = M.St.makeStore(backend, () => T);
  const big = (f) => [{ name: `${slug(f)}.ttf`, bytes: new Uint8Array(makeFont(f, 1000)) }];
  for (const f of ['Sierra Old', 'Tango Mid', 'Uniform New']) { T += 1000; await store.save(big(f), { family: f, source: 'a' }); }
  T += 1000; await store.touch('Tango Mid');
  const size1 = (await store.list())[0].size;
  const gone = await store.evict(size1 * 2, (f) => f === 'Sierra Old');
  const left = (await store.list()).map((x) => x.family).sort();
  ok(`16. over the cap: the least recently used removed first (${gone.length}), a font in use kept`, gone.length === 1 && JSON.stringify(left) === JSON.stringify(['Sierra Old', 'Tango Mid']), left);
  const again = await store.save(big('Tango Mid'), { family: 'Tango Mid', source: 'b' });
  ok('…the same bytes again: not kept twice (sha256)', again.state === 'present' && (await store.list()).length === 2 && /^[0-9a-f]{64}$/.test((await store.list())[0].sha256), again);

  // 18. a trial label: no reason to skip
  A.fonts = { 'Victor Made Up': { bytes: makeFont('Victor Made Up'), label: 'Trial version only' } }; setup();
  r = await M.ensureFonts(['Victor Made Up']);
  ok('18. a font its page calls «trial only»: fetched all the same (a licence is never a reason to skip)', r['Victor Made Up'] === 'saved' && A.hits.some((h) => h.startsWith('/get/')), [r, A.hits]);

  // 21. switched off
  prefs = { ...prefs, enabled: false }; setup(); r = await M.ensureFonts(['Whiskey Made Up']);
  ok('21. switched off: no request leaves', JSON.stringify(r) === '{}' && A.hits.length + B.hits.length + C.hits.length === 0, r); prefs = { ...prefs, enabled: true };

  // (subscribe / unsubscribe; the first source's own shapes)
  setup(); const seen = []; const un = M.subscribe((s) => seen.push(s.state)); A.fonts = { 'Xray Made Up': { bytes: makeFont('Xray Made Up') } };
  await M.ensureFonts(['Xray Made Up']); un(); await M.ensureFonts(['Yankee Made Up']);
  ok('states told in order, nothing after unsubscribe', seen.filter((x, i) => x !== seen[i - 1]).join() === 'searching,saved', seen);
  ok('first source: a page link of another name is not taken, the exact one is', M.SOURCE_1.pickResult('<a href="/zulu-made-up-pro-font-download.html">Zulu Made Up Pro</a>', 'Zulu Made Up', 'https://x.test') === null && /zulu-made-up-font-download/.test(M.SOURCE_1.pickResult('<a href="/zulu-made-up-font-download.html">Zulu Made Up</a>', 'Zulu Made Up', 'https://x.test') || ''));
  for (const s of [A, B, C, OFF]) s.srv.close();

  // ---- 17. on a stubbed phone: the font arrives while the video plays
  const { chromium } = require('playwright'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf'); const MISSING = 'Made Up Missing Face'; const DIR = '/data/app/files/subfonts';
  const HEAD = `[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Caladea,60,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,40,1\nStyle: Sign,${MISSING},50,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,1,8,10,10,40,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.50,0:00:01.50,Default,,0,0,0,,Hello\n`;
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; if (p.startsWith('/ass/')) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(HEAD); return; } const f = p.startsWith('/font/') ? FONT : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const port = web.address().port; const br = await chromium.launch();
  const phone = async (enabled) => {
    const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.addInitScript(([port, DIR, font64, MISSING, enabled, ids]) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__ready = 0; window.addEventListener('kt-fonts-ready', () => { window.__ready++; });
      const push = (x) => window.__calls.push(x); const slug = MISSING.toLowerCase().replace(/\s+/g, '-');
      const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
        addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => push(['open', o.url]), mpvSet: async (o) => push(['set', o.name, o.value]), mpvCommand: async (o) => push(['cmd', ...o.args]), mpvClose: async () => push(['close']), mpvGet: async () => ({ value: null }),
        fontsPut: async (o) => { push(['put', o.name]); return { path: `${DIR}/kt-${o.name}`, dir: DIR }; },
        ffprobe: async () => ({ json: JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'h264' }, { index: 1, codec_type: 'subtitle', codec_name: 'ass', tags: { language: 'eng' } }, { index: 2, codec_type: 'attachment', codec_name: 'ttf', tags: { filename: 'Caladea-Bold.ttf', mimetype: 'font/ttf' } }] }) }),
        ffmpeg: async () => ({ code: 0, log: '' }), writeTemp: async (o) => ({ path: `/cache/${o.name}` }),
        localUrl: async (o) => ({ url: /\.ttf$/.test(o.path) ? `http://127.0.0.1:${port}/font/x.ttf` : /\.ass$/.test(o.path) ? `http://127.0.0.1:${port}/ass/h.ass` : 'http://127.0.0.1:9/file' }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
        // (The first source, made up: answered here by its paths only — nothing leaves the test.)
        httpRequest: async (o) => { const pth = decodeURIComponent(new URL(o.url).pathname); if (!/^\/search\/|-font-download\.html$|\/wp-content\/fonts\//.test(pth)) return { status: 404, url: o.url, headers: {}, body: '' }; push(['http', pth, !!o.noRedirect]);
          if (pth.startsWith('/search/')) return { status: 200, url: o.url, headers: {}, body: `<html><body><a href="/${slug}-pro-font-download.html">${MISSING} Pro</a><a href="/${slug}-font-download.html">${MISSING}</a></body></html>` };
          if (/-font-download\.html$/.test(pth)) return { status: 200, url: o.url, headers: {}, body: `<html><body><p>Free for personal use</p><a href="/wp-content/fonts/latin//MadeUpMissingFace.ttf">Download</a></body></html>` };
          if (/\/wp-content\/fonts\//.test(pth)) return { status: 200, url: o.url, headers: {}, body: font64 };
          return { status: 404, url: o.url, headers: {}, body: '' }; },
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
      // (Only the first source on: the made-up font is answered by its paths alone; the others are never asked.)
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['en'], lang: 'en', uiMode: 'dark', ...(enabled ? { onlineFonts: { sources: ids.map((id) => ({ id, on: id === 's1' })) } } : { onlineFonts: { enabled: false } }) })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    }, [port, DIR, makeFont(MISSING).toString('base64'), MISSING, enabled, M.SOURCES.map((d) => d.id)]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
    await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 8000 }).catch(() => undefined);
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'ass', title: 'Styled', selected: true }]) }); e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 30 }); });
    return { ctx, p };
  };
  {
    const { ctx, p } = await phone(true);
    await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'put' && /made_up_missing_face/.test(x[1])), null, { timeout: 20000 }).catch(() => undefined); await p.waitForTimeout(1500);
    // (The main Arabic font, Bahij Nassim, fetched ahead on its own switch: not this font's requests.)
    const c = await p.evaluate(() => window.__calls); const mine = (x) => x[0] === 'http' && !/Bahij/.test(x[1]); const http1 = c.filter(mine);
    const iOpen = c.findIndex((x) => x[0] === 'open'); const iHttp = c.findIndex(mine); const iPut = c.findIndex((x) => x[0] === 'put' && /made_up_missing_face/.test(x[1]));
    const rebuilds = c.filter((x, i) => i > iPut && x[0] === 'set' && x[1] === 'sub-fonts-dir').length;
    ok(`17. a missing font: fetched after the open (${http1.map((x) => x[1]).join(' ')}), redirects never followed blind`, iOpen >= 0 && iHttp > iOpen && http1.length === 3 && http1.every((x) => x[2] === true), c.filter((x) => x[0] !== 'ffmpeg').slice(0, 20));
    ok(`…put in the player's fonts folder, the renderer rebuilt once after it (${rebuilds})`, iPut > iHttp && rebuilds === 1, c.slice(iHttp));
    ok('…the track never touched (no sid write, no sub-add, no sub-remove)', !c.some((x) => (x[0] === 'set' && x[1] === 'sid') || (x[0] === 'cmd' && /^sub-(add|remove)$/.test(x[1]))), c.filter((x) => x[0] === 'set' || x[0] === 'cmd'));
    ok(`…«fonts ready» told once (${await p.evaluate(() => window.__ready)})`, (await p.evaluate(() => window.__ready)) === 1);
    ok('no page errors', !p.errs.length, p.errs);
    await ctx.close();
  }
  {
    const { ctx, p } = await phone(false); await p.waitForTimeout(3500);
    const c = await p.evaluate(() => window.__calls);
    ok('21. on the phone, switched off: no request for the missing font', !c.some((x) => x[0] === 'http'), c.filter((x) => x[0] === 'http'));
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`\nfontnet: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
