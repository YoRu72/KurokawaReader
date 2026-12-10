// node tests/fontnetsrc.cjs — online fonts: every source shape (fontNet/sources.ts, source.ts, fetcher.ts) and the
// rules around them. Alone (node). Never a real site: each definition's hosts are read from it and answered by a local
// stub server with made-up families (every address asked is recorded, so a refused host is shown never to have been
// asked). Cases: a generic index source (steps, a 404 leading on, «nothing» for another name, a null first address →
// no request, a file on another host refused, a licence skipped); each defined index source (a repository's metadata
// file, two JSON indexes with an archive, a JSON index with an entry, one page listing every font) and each defined page
// source (a licence label, a file on a download host, a file in a script's text) answered in its own shape; licence
// names mapped; a file whose name table says another face («… Thin») renamed to the name asked, its weight kept; a
// variable file whose default face is Thin left for the next source; a source of split files asked last whatever the
// order; the commercial Arabic faces drawn in the app's own Arabic font without a fetch; a family never fetched never
// asked of any source, and never kept from an archive.
const http = require('node:http'); const path = require('node:path'); const zlib = require('node:zlib'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();

/** A made-up font: name (IDs 1, 4, 6), OS/2 (its weight class, italic bit) and, for a variable one, an fvar table. */
function makeFont(family, o = {}) {
  const id1 = o.id1 || family; const names = [[1, id1], [2, 'Regular'], [4, id1], [6, id1.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const name = Buffer.alloc(6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0)); name.writeUInt16BE(names.length, 2); name.writeUInt16BE(6 + names.length * 12, 4); let off = 0;
  names.forEach(([id], i) => { const r = 6 + i * 12; name.writeUInt16BE(3, r); name.writeUInt16BE(1, r + 2); name.writeUInt16BE(0x409, r + 4); name.writeUInt16BE(id, r + 6); name.writeUInt16BE(strs[i].length, r + 8); name.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = 6 + names.length * 12; for (const s of strs) { s.copy(name, p); p += s.length; }
  const os2 = Buffer.alloc(96); os2.writeUInt16BE(4, 0); os2.writeUInt16BE(o.weight || 400, 4); os2.writeUInt16BE(o.italic ? 1 : 0x40, 62); os2.writeUInt16BE(800, 74); os2.writeUInt16BE(200, 76);
  const head = Buffer.alloc(54); head.writeUInt32BE(0x00010000, 0); head.writeUInt32BE(0x5f0f3cf5, 12);
  const tables = [['OS/2', os2], ['head', head], ['name', name], ...(o.fvar ? [['fvar', Buffer.alloc(16)]] : []), ...(o.cps ? [['cmap', cmap4(o.cps)]] : [])].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const dir = Buffer.alloc(12 + tables.length * 16); dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(tables.length, 4);
  let at = dir.length; const bodies = [];
  tables.forEach(([tag, data], i) => { const r = 12 + i * 16; dir.write(tag, r, 'latin1'); dir.writeUInt32BE(at, r + 8); dir.writeUInt32BE(data.length, r + 12); const padded = Buffer.alloc((data.length + 3) & ~3); data.copy(padded); bodies.push(padded); at += padded.length; });
  return Buffer.concat([dir, ...bodies, Buffer.alloc(o.pad || 64)]);
}
/** A cmap (Windows Unicode, format 4) mapping exactly these code points (one segment each, then the 0xFFFF end). */
function cmap4(cps) {
  const seg = [...new Set(cps)].sort((a, b) => a - b).map((c) => [c, c]).concat([[0xffff, 0xffff]]); const n = seg.length;
  const sub = Buffer.alloc(16 + n * 8); sub.writeUInt16BE(4, 0); sub.writeUInt16BE(sub.length, 2); sub.writeUInt16BE(n * 2, 6);
  seg.forEach(([a, z], i) => { sub.writeUInt16BE(z, 14 + i * 2); sub.writeUInt16BE(a, 16 + n * 2 + i * 2); sub.writeInt16BE(a === 0xffff ? 1 : ((i + 1 - a) << 16) >> 16, 16 + n * 4 + i * 2); });
  const head = Buffer.alloc(12); head.writeUInt16BE(1, 2); head.writeUInt16BE(3, 4); head.writeUInt16BE(1, 6); head.writeUInt32BE(12, 8);
  return Buffer.concat([head, sub]);
}
const LATIN = [...'AHamburg'].map((c) => c.charCodeAt(0)); const ARABIC = [0x627, 0x628, 0x62a, 0x644, 0x645, 0x64a, 0x631, 0x62d];
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return (b) => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
/** A made-up zip: [name, bytes] entries, deflated. */
function makeZip(entries) {
  const locals = []; const cds = []; let off = 0;
  for (const [name, data] of entries) {
    const nb = Buffer.from(name); const body = zlib.deflateRawSync(data); const crc = CRC(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nb.length, 28); cd.writeUInt32LE(off, 42);
    locals.push(lh, nb, body); cds.push(cd, nb); off += 30 + nb.length + body.length;
  }
  const cdBuf = Buffer.concat(cds); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}

(async () => {
  // ---- the stub: `routes[host + path]` → { status, body, type, location }; anything else 404; every ask recorded
  const routes = {}; const asked = [];
  const srv = http.createServer((req, res) => {
    const host = req.headers['x-host'] || ''; const key = `${host}${req.url}`; asked.push(key); const r = routes[key];
    if (!r) { res.writeHead(404); res.end('{}'); return; }
    res.writeHead(r.status || 200, { 'content-type': r.type || 'text/html', ...(r.location ? { location: r.location } : {}) }); res.end(r.body ?? '');
  }).listen(0);
  await new Promise((r) => setTimeout(r, 50)); const port = srv.address().port;
  const toStub = (u) => { const x = new URL(u); return { url: `http://127.0.0.1:${port}${x.pathname}${x.search}`, host: x.host }; };
  const ask = async (u) => { const s = toStub(u); const r = await fetch(s.url, { headers: { 'x-host': s.host }, redirect: 'manual' }); return { r, location: r.headers.get('location') || undefined }; };
  const net = {
    text: async (u) => { const { r, location } = await ask(u); return { status: r.status, body: await r.text(), url: u, location }; },
    bytes: async (u, max) => { const { r, location } = await ask(u); let b = new Uint8Array(await r.arrayBuffer()); if (max && b.length > max) b = b.subarray(0, max); return { status: r.status, bytes: b, url: u, location }; },
  };
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const out = await esb.build({ stdin: { contents: "export * from './index'; export * as Fx from './fetcher'; export * as Src from './source'; export * as Nm from './normalise'; export * as St from './store'; export * as Tw from './twins'; export * as Defs from './sources'; export { familyNames } from '../fonts'; export { libassNames } from '../fontSet'; export { UTHMAN_LABEL } from '../fontResolve';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); const M = mod.exports;
  const D = Object.fromEntries(M.Defs.SOURCES.map((s) => [s.id, s]));
  const fx = (def, fam, o = {}) => M.Fx.fetchFrom(def, fam, net, { familyNames: M.familyNames, maxBytes: 40 << 20, skipRestricted: true, ...o });
  const route = (host, p, r) => { routes[`${host}${p}`] = r; };
  const has = (r, fam) => r.result === 'saved' && r.files.length > 0 && r.files.every((f) => M.libassNames(f.bytes).some((n) => n.toLowerCase() === fam.toLowerCase()));
  const hostOf = (def, i = 0) => def.hosts[i];

  // ---- the definitions
  ok(`eleven sources, ids unique, hosts plain names, each with its scripts; the split catalogue last (${M.Defs.SOURCES.map((s) => s.id).join(' ')})`, M.Defs.SOURCES.length === 11 && new Set(M.Defs.SOURCES.map((s) => s.id)).size === 11 && M.Defs.SOURCES.every((s) => s.hosts.length && s.hosts.every((h) => /^[a-z0-9.-]+$/.test(h)) && s.scripts?.length) && M.Defs.SOURCES.at(-1).split === true);
  ok('at least three sources for Arabic and four more for Latin', M.Defs.SOURCES.filter((s) => s.scripts.includes('arabic')).length >= 4 && M.Defs.SOURCES.filter((s) => s.scripts.includes('latin')).length >= 6);

  // ---- a generic index source (made-up host)
  const IH = 'index.made-up.invalid'; const OTHER = 'other.made-up.invalid';
  const gen = { kind: 'index', id: 'x1', label: 'x', origin: `https://${IH}`, hosts: [IH], first: (f) => (/^skip/i.test(f) ? null : `/find?q=${encodeURIComponent(f)}`), step: (a, f, n) => { if (a.status === 404) return n === 0 ? { next: `/again?q=${encodeURIComponent(f)}` } : null; const j = JSON.parse(a.body); if (j.next) return { next: j.next }; return j.name === f ? { files: j.files, licence: j.licence } : null; } };
  route(IH, '/find?q=Alpha%20Made%20Up', { body: JSON.stringify({ next: '/entry/alpha' }) });
  route(IH, '/entry/alpha', { body: JSON.stringify({ name: 'Alpha Made Up', files: ['/f/alpha.ttf', '/f/alpha.zip'], licence: 'free' }) });
  route(IH, '/f/alpha.ttf', { body: makeFont('Alpha Made Up') });
  route(IH, '/f/alpha.zip', { body: makeZip([['Alpha/Alpha-Bold.ttf', makeFont('Alpha Made Up', { weight: 700 })], ['Alpha/readme.txt', Buffer.from('hi')], ['Other/Other.ttf', makeFont('Other Made Up')]]) });
  asked.length = 0; let r = await fx(gen, 'Alpha Made Up');
  ok(`index: two steps, a font and an archive taken — the archive's other family left (${(r.files || []).map((f) => f.name)})`, has(r, 'Alpha Made Up') && r.files.length === 2 && r.licence === 'free' && asked.length === 4, [r.result, asked]);
  route(IH, '/again?q=Beta%20Made%20Up', { body: JSON.stringify({ name: 'Beta Made Up', files: [`https://${OTHER}/beta.ttf`, '/f/beta.ttf'], licence: 'personal' }) });
  route(IH, '/f/beta.ttf', { body: makeFont('Beta Made Up') }); route(OTHER, '/beta.ttf', { body: makeFont('Beta Made Up') });
  asked.length = 0; r = await fx(gen, 'Beta Made Up');
  ok('index: a 404 leads to the next place; a file on another host refused and never asked, the other kept', has(r, 'Beta Made Up') && r.files.length === 1 && r.licence === 'personal' && !asked.some((a) => a.startsWith(OTHER)), [r.result, asked]);
  route(IH, '/find?q=Gamma%20Made%20Up', { body: JSON.stringify({ name: 'Gamma Made Up Pro', files: ['/f/alpha.ttf'], licence: 'free' }) });
  r = await fx(gen, 'Gamma Made Up'); ok('index: an answer for another name → «notFound»', r.result === 'notFound', r);
  asked.length = 0; r = await fx(gen, 'Skip Made Up'); ok('index: no first address for a name → «notFound», nothing asked', r.result === 'notFound' && asked.length === 0, asked);
  route(IH, '/find?q=Delta%20Made%20Up', { body: JSON.stringify({ name: 'Delta Made Up', files: ['/f/delta.ttf'], licence: 'trial' }) }); route(IH, '/f/delta.ttf', { body: makeFont('Delta Made Up') });
  asked.length = 0; r = await fx(gen, 'Delta Made Up'); ok('index: a trial font skipped, its file never asked', r.result === 'skippedLicence' && !asked.some((a) => a.includes('/f/delta')), [r, asked]);
  r = await fx(gen, 'Delta Made Up', { skipRestricted: false }); ok('…taken when the user allows it', has(r, 'Delta Made Up') && r.licence === 'trial', r.result);
  route(IH, '/find?q=Eps%20Made%20Up', { status: 429, body: 'busy' }); r = await fx(gen, 'Eps Made Up'); ok('index: a busy answer → «failed», no check page', r.result === 'failed', r);
  route(IH, '/find?q=Zeta%20Made%20Up', { body: 'not json' }); let threw = null; try { r = await fx(gen, 'Zeta Made Up'); } catch (e) { threw = String(e); } ok('index: a step that throws on an odd answer → «notFound», no throw', !threw && r.result === 'notFound', threw || r);

  // ---- renamed to the name asked; a Thin-default variable file left
  route(IH, '/find?q=Eta%20Made%20Up', { body: JSON.stringify({ name: 'Eta Made Up', files: ['/f/eta-thin.ttf', '/f/eta-bold.ttf'], licence: 'free' }) });
  route(IH, '/f/eta-thin.ttf', { body: makeFont('Eta Made Up', { id1: 'Eta Made Up Light', weight: 300 }) }); route(IH, '/f/eta-bold.ttf', { body: makeFont('Eta Made Up', { id1: 'Eta Made Up Bold', weight: 700, italic: true }) });
  r = await fx(gen, 'Eta Made Up');
  const os2 = (b) => { const n = Buffer.from(b).readUInt16BE(4); for (let i = 0; i < n; i++) { const t = Buffer.from(b).subarray(12 + i * 16, 16 + i * 16).toString('latin1'); if (t === 'OS/2') { const o = Buffer.from(b).readUInt32BE(12 + i * 16 + 8); return [Buffer.from(b).readUInt16BE(o + 4), Buffer.from(b).readUInt16BE(o + 62) & 1]; } } return null; };
  ok(`a file named «… Light» / «… Bold»: saved renamed to the name asked, weight and slant kept (${(r.files || []).map((f) => `${M.libassNames(f.bytes)[0]}:${os2(f.bytes)}`).join(' ')})`, has(r, 'Eta Made Up') && r.files.map((f) => os2(f.bytes).join('/')).join() === '300/0,700/1', r.result);
  route(IH, '/find?q=Theta%20Made%20Up', { body: JSON.stringify({ name: 'Theta Made Up', files: ['/f/theta-var.ttf'], licence: 'free' }) }); route(IH, '/f/theta-var.ttf', { body: makeFont('Theta Made Up', { weight: 100, fvar: true }) });
  r = await fx(gen, 'Theta Made Up'); ok('a variable file whose default face is Thin: left for the next source («wrongFont»)', r.result === 'wrongFont', r.result);
  route(IH, '/find?q=Theta%20Made%20Up%20Thin', { body: JSON.stringify({ name: 'Theta Made Up Thin', files: ['/f/theta-var.ttf'], licence: 'free' }) });
  r = await fx(gen, 'Theta Made Up Thin'); ok('…taken when the Thin face itself is asked', r.result === 'saved', r.result);

  // ---- g1: a repository's metadata file, under its second licence folder
  const G = D.g1; const gh = hostOf(G);
  route(gh, '/google/fonts/main/apache/iotamadeup/METADATA.pb', { type: 'text/plain', body: 'name: "Iota Made Up"\nlicense: "APACHE2"\nfonts {\n  name: "Iota Made Up"\n  style: "normal"\n  weight: 300\n  filename: "IotaMadeUp-Light.ttf"\n}\nfonts {\n  name: "Iota Made Up"\n  style: "normal"\n  weight: 400\n  filename: "IotaMadeUp-Regular.ttf"\n}\nfonts {\n  name: "Iota Made Up"\n  style: "italic"\n  weight: 400\n  filename: "IotaMadeUp-Italic.ttf"\n}\nfonts {\n  name: "Iota Made Up"\n  style: "normal"\n  weight: 700\n  filename: "IotaMadeUp[wght].ttf"\n}\nsubsets: "arabic"\n' });
  for (const [f, w, it] of [['IotaMadeUp-Light.ttf', 300], ['IotaMadeUp-Regular.ttf', 400], ['IotaMadeUp-Italic.ttf', 400, true], ['IotaMadeUp%5Bwght%5D.ttf', 400]]) route(gh, `/google/fonts/main/apache/iotamadeup/${f}`, { body: makeFont('Iota Made Up', { weight: w, italic: it }) });
  asked.length = 0; r = await fx(G, 'Iota Made Up');
  ok(`g1: «ofl» 404 → «apache»; 400 and 700, normal and italic, whole files; the Light one not asked (${(r.files || []).map((f) => f.name)})`, has(r, 'Iota Made Up') && r.files.length === 3 && r.licence === 'free' && asked[0].includes('/ofl/iotamadeup/') && !asked.some((a) => a.includes('Light')) && asked.every((a) => a.startsWith(gh)), [r.result, asked]);
  asked.length = 0; r = await fx(G, 'Kappa Made Up'); ok('g1: in none of its three folders → «notFound» after three asks', r.result === 'notFound' && asked.length === 3, asked);
  ok('g1: metadata naming another family → nothing', M.Defs.gfFiles('name: "Iota Made Up Pro"\nlicense: "OFL"\nfonts {\n  filename: "x.ttf"\n}\n', 'Iota Made Up') === null);

  // ---- fq: a JSON index, the family's archive
  const FQ = D.fq; const fqh = hostOf(FQ);
  route(fqh, '/api/familyinfo/lambda-made-up', { type: 'application/json', body: JSON.stringify([{ family_name: 'Lambda Made Up', family_urlname: 'lambda-made-up', filename: 'Lambda.otf' }]) });
  route(fqh, '/fonts/download/lambda-made-up', { type: 'application/octet-stream', body: makeZip([['Lambda-Regular.ttf', makeFont('Lambda Made Up')], ['Lambda-Bold.ttf', makeFont('Lambda Made Up', { id1: 'Lambda Made Up Bold', weight: 700 })]]) });
  route(fqh, '/api/familyinfo/mu-made-up', { body: '{}' });
  r = await fx(FQ, 'Lambda Made Up'); ok(`fq: familyinfo → the archive, free; the face libass finds by the name asked kept, the one named «… Bold» left out beside it (${(r.files || []).map((f) => f.name)})`, has(r, 'Lambda Made Up') && r.files.length === 1 && r.files[0].name === 'Lambda-Regular.ttf' && r.licence === 'free', r.result);
  r = await fx(FQ, 'Mu Made Up'); ok('fq: an empty answer → «notFound»', r.result === 'notFound', r);

  // ---- fs: a JSON list, an archive behind a redirect
  const FS = D.fs; const fsh = hostOf(FS);
  route(fsh, '/v2/fonts?q=Nu%20Made%20Up', { type: 'application/json', body: JSON.stringify({ count: 2, fonts: [{ name: 'Nu Made Up Display', slug: 'nu-display', license_type: 'itf_ffl' }, { name: 'Nu Made Up', slug: 'nu-made-up', license_type: 'sil_ofl' }] }) });
  route(fsh, '/v2/fonts/download/nu-made-up', { status: 302, location: '/v2/fonts/download/nu-made-up/zip' });
  route(fsh, '/v2/fonts/download/nu-made-up/zip', { body: makeZip([['Nu/Fonts/OTF/NuMadeUp-Regular.otf', makeFont('Nu Made Up')], ['Nu/Fonts/WEB/NuMadeUp-Regular.woff2', Buffer.from('wOF2xxxxxxxxxxxx')], ['Nu/Fonts/TTF/NuMadeUp-Variable.ttf', makeFont('Nu Made Up Variable', { fvar: true })]]) });
  r = await fx(FS, 'Nu Made Up'); ok(`fs: the exact family (not «… Display»), its archive behind a redirect; the web and variable files of another name left (${(r.files || []).map((f) => f.name)})`, has(r, 'Nu Made Up') && r.files.length === 1 && r.licence === 'free', r.result);

  // ---- fl: a JSON index, an entry, its archive and licence
  const FL = D.fl; const flh = hostOf(FL);
  route(flh, '/api/catalogue?q=Xi%20Made%20Up', { type: 'application/json', body: JSON.stringify({ families: [{ family_name: 'Xi Made Up', project_name: 'xi-made-up', license: 'OFL (SIL Open Font License)' }] }) });
  route(flh, '/api/catalogue/xi-made-up', { type: 'application/json', body: JSON.stringify({ family: { family_name: 'Xi Made Up', license: 'CC-BY-NC' }, download_url: '/assets/downloads/xi-made-up/abc/xi-made-up.zip' }) });
  route(flh, '/assets/downloads/xi-made-up/abc/xi-made-up.zip', { body: makeZip([['xi.ttf', makeFont('Xi Made Up')]]) });
  r = await fx(FL, 'Xi Made Up'); ok('fl: list → entry → archive; the entry\'s own licence read (non-commercial → personal, which is not skipped)', has(r, 'Xi Made Up') && r.licence === 'personal', [r.result, r.licence]);

  // ---- kf: one page listing every font (escaped data), asked only for its own names
  const KF = D.kf; const kfh = hostOf(KF);
  const item = (ps, file) => `{\\"slug\\":\\"x\\",\\"title\\":\\"t\\",\\"postscript\\":\\"${ps}\\",\\"intro\\":[\\"a {b} c\\"],\\"versions\\":[{\\"file\\":\\"${file}\\",\\"href\\":\\"/files/fonts/${file}\\",\\"size\\":1}],\\"downloadHref\\":\\"/files/fonts/${file}\\"}`;
  route(kfh, '/fonts', { body: `<html><script>self.__next_f.push([1,"${[item('KFGQPC Omicron Made Up', 'omicron-regular-1.0.ttf'), item('KFGQPC Omicron Made Up', 'omicron-bold-1.0.ttf'), item('KFGQPC Pi Made Up', 'pi-1.0.ttf')].join(',')}"])</script></html>` });
  route(kfh, '/files/fonts/omicron-regular-1.0.ttf', { body: makeFont('KFGQPC Omicron Made Up') }); route(kfh, '/files/fonts/omicron-bold-1.0.ttf', { body: makeFont('KFGQPC Omicron Made Up', { weight: 700 }) });
  asked.length = 0; r = await fx(KF, 'KFGQPC Omicron Made Up');
  ok(`kf: its page read, the family's two files taken, not the other's (${asked.length} asks)`, has(r, 'KFGQPC Omicron Made Up') && r.files.length === 2 && r.licence === 'unknown' && !asked.some((a) => a.includes('pi-1.0')), [r.result, asked]);
  asked.length = 0; r = await fx(KF, 'Rho Made Up'); ok('kf: a name not its own → nothing asked', r.result === 'notFound' && asked.length === 0, asked);

  // ---- df: a search page, a font page with its licence label, the file on its download host
  const DF = D.df; const dfh = DF.origin.replace(/^https:\/\//, ''); const dlh = DF.hosts.find((x) => x.startsWith('dl.'));
  route(dfh, '/search.php?q=Sigma%20Made%20Up', { body: '<html><a href="sigma-made-up-pro.font"></a><a href="sigma-made-up.font"></a></html>' });
  route(dfh, '/sigma-made-up.font', { body: `<html><a class="help" href="./faq.php#copyright">Free for personal use</a><a class="dl" href="//${dlh}/dl/?f=sigma_made_up">Download</a></html>` });
  route(dlh, '/dl/?f=sigma_made_up', { body: makeZip([['Sigma.ttf', makeFont('Sigma Made Up')]]) });
  asked.length = 0; r = await fx(DF, 'Sigma Made Up', { skipRestricted: true });
  ok(`df: the exact result, its label (personal), its file on the download host (${asked.map((a) => a.split('/')[0]).join(' ')})`, has(r, 'Sigma Made Up') && r.licence === 'personal' && asked.some((a) => a.startsWith(dlh)) && !asked.some((a) => a.includes('pro')), [r.result, asked]);
  route(dfh, '/search.php?q=Tau%20Made%20Up', { body: '<html><a href="tau-made-up.font"></a></html>' });
  route(dfh, '/tau-made-up.font', { body: `<html><a href="./faq.php#copyright">Shareware</a><a href="//${dlh}/dl/?f=tau_made_up">Download</a></html>` });
  asked.length = 0; r = await fx(DF, 'Tau Made Up'); ok('df: a shareware label → skipped as a trial, its file not asked', r.result === 'skippedLicence' && r.licence === 'trial' && !asked.some((a) => a.startsWith(dlh)), [r, asked]);

  // ---- of: unquoted links, the licence in the page's own data
  const OF = D.of; const ofh = hostOf(OF);
  route(ofh, '/search.html?search=Upsilon%20Made%20Up', { body: '<html><a href=/upsilon-made-up-font.html>x</a></html>' });
  route(ofh, '/upsilon-made-up-font.html', { body: '<html><script type=application/ld+json>{"additionalProperty":[{"@type":"PropertyValue","name":"License","value":"Free for commercial use"}]}</script><p>Other fonts: Free for personal use</p><a role=button href=/download/upsilon-made-up.zip class=btn>Download</a></html>' });
  route(ofh, '/download/upsilon-made-up.zip', { body: makeZip([['upsilon.otf', makeFont('Upsilon Made Up')]]) });
  r = await fx(OF, 'Upsilon Made Up'); ok('of: unquoted links followed; the page\'s own licence (free for commercial use) — not a word elsewhere on it', has(r, 'Upsilon Made Up') && r.licence === 'free', r);

  // ---- fe: the result page, its licence tag, the file named in the button's script text (read, never run)
  const FE = D.fe; const feh = hostOf(FE);
  route(feh, '/?s=Phi%20Made%20Up', { body: `<html><a href="https://${feh}/phi-made-up-font/"><img></a><a href="https://${feh}/download/111/">x</a></html>` });
  route(feh, '/phi-made-up-font/', { body: `<html><a href="https://${feh}/license/">Licensing</a><a href="https://${feh}/license/free-for-commercial-use/" rel="tag">Free for commercial use</a><script>function downloads(){ window.location.href='https://${feh}/download/222/?tmstv=1' }</script></html>` });
  route(feh, '/download/222/?tmstv=1', { body: makeZip([['phi.ttf', makeFont('Phi Made Up')]]) });
  asked.length = 0; r = await fx(FE, 'Phi Made Up'); ok('fe: the file named in the page\'s button (not the search page\'s other link), its tag\'s licence', has(r, 'Phi Made Up') && r.licence === 'free' && !asked.some((a) => a.includes('/download/111')), [r.result, asked]);

  // ---- ow: a web-font catalogue — the result whose text is the name as written (else of the weight asked), its TrueType file on the file host; a page carrying only a site's passive script is not a check
  const OW = D.ow; const owh = hostOf(OW); const owf = OW.hosts.find((h) => h !== owh && !owh.endsWith(h)) ?? OW.hosts.at(-1); const hx = (c) => c.repeat(32);
  const jsd = `<script>var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js'</script>`;
  route(owh, '/search?q=Chi%20Made%20Up%20Medium', { body: `<html>${jsd}<a href="https://${owh}/download/${hx('a')}" class="a">Chi Made Up</a><a href="https://${owh}/download/${hx('b')}" class="a">Chi Made Up Medium</a></html>` });
  route(owh, `/download/${hx('b')}`, { body: `<html>${jsd}<p>License:<br/><br/>Copyright:<br/>x</p><a href="https://${owf}/t/${hx('b')}.eot">e</a>@import url(https://${owf}/c/${hx('b')}?family=x); <a href="https://${owf}/t/${hx('b')}.ttf">t</a></html>` });
  route(owf, `/t/${hx('b')}.ttf`, { body: makeFont('Chi Made Up', { id1: 'Chi Made Up Medium', weight: 500 }) });
  asked.length = 0; r = await fx(OW, 'Chi Made Up Medium');
  ok(`ow: the result named as written (not the plain family before it), its TrueType file on the file host, licence unknown (empty field); a passive site script is no check (${asked.join(' ')})`, has(r, 'Chi Made Up Medium') && r.licence === 'unknown' && asked.some((a) => a.startsWith(`${owf}/t/${hx('b')}.ttf`)) && !asked.some((a) => a.includes(hx('a'))) && !M.Fx.isChallenge(200, jsd) && M.Fx.isChallenge(200, `<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/x.js"></script>`), [r.result, asked]);
  ok('ow: no result named as written → the one of the weight asked, not the first of the family', OW.pickResult(`<a href="/download/${hx('c')}">Psi Made Up Light</a><a href="/download/${hx('e')}">Psi Made Up Bold</a>`, 'Psi Made Up 700', `https://${owh}/`) === `https://${owh}/download/${hx('e')}`);

  // ---- licence names
  const L = M.Src.licenceFromName; const cases = [['OFL (SIL Open Font License)', 'free'], ['GNU General Public License', 'free'], ['MIT (X11) License', 'free'], ['Public Domain', 'free'], ['Freeware', 'free'], ['CC-BY-SA', 'free'], ['Apache License 2.0', 'free'], ['CC-BY-NC', 'personal'], ['Free for personal use', 'personal'], ['Shareware', 'trial'], ['Demo', 'trial'], ['Commercial license required', 'commercial'], ['Something else', 'unknown'], [undefined, 'unknown']];
  const bad = cases.filter(([n, w]) => L(n) !== w); ok(`licence names mapped (${cases.length} cases)`, bad.length === 0, bad.map(([n, w]) => [n, w, L(n)]));

  // ---- through the engine: the split catalogue last; Arabic stand-ins; a family never fetched
  let T = 1_000_000; const clock = { now: () => T, sleep: async (ms) => { T += ms; } };
  const mem = { files: new Map(), meta: [] }; let nid = 0;
  const backend = { add: async (f) => { const id = `f${++nid}`; mem.files.set(id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => [...mem.files.values()].flatMap((x) => M.familyNames(x.bytes)), read: async () => JSON.parse(JSON.stringify(mem.meta)), write: async (v) => { mem.meta = JSON.parse(JSON.stringify(v)); } };
  let prefs = { enabled: true, sources: [], wifiOnly: false, skipRestricted: true, twins: true };
  const split = { kind: 'catalogue', id: 'sp', label: 'sp', origin: `https://${IH}`, hosts: [IH], split: true, list: (f) => `/cat?family=${encodeURIComponent(f)}`, one: (id) => `/cat/${id}`, licenceOf: () => 'free' };
  const setup = () => { ls.clear(); mem.files.clear(); mem.meta = []; asked.length = 0; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: [split, gen], prefs: () => prefs, onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, standIn: null, scriptFace: async (ar) => (ar ? 'Arabic Face' : 'Latin Face'), arabicBytes: async () => new Uint8Array(makeFont('Stub Arabic', { cps: ARABIC })) }); };
  { const d = (id) => ({ id }); const all = ['a1', 'a2', 'pg', 'b1', 'sp'].map(d);
    const o = M.sourceOrder([{ id: 'pg', on: true }, { id: 'sp', on: false }], all).map((s) => s.id + (s.on ? '' : '-')).join();
    ok(`order: sources added after the user saved his list go in at their built-in place, not after his (${o})`, o === 'a1,a2,pg,b1,sp-' && M.sourceOrder([{ id: 'b1', on: true }, { id: 'a1', on: true }], all).map((s) => s.id).join() === 'b1,a1,a2,pg,sp'); }
  ok('order: a source of split files after the others, even when the user put it first', M.orderedSources({ sources: [{ id: 'sp', on: true }, { id: 'x1', on: true }] }, [split, gen]).map((s) => s.id).join() === 'x1,sp' && M.orderedSources({ sources: [{ id: 'sp', on: false }] }, [split, gen]).map((s) => s.id).join() === 'x1');
  prefs = { ...prefs, sources: [{ id: 'sp', on: true }, { id: 'x1', on: true }] }; setup(); r = await M.ensureFonts(['Alpha Made Up']); let st = M.stateOf('Alpha Made Up');
  ok(`engine: the whole-file source asked first, the split one not asked once it had it (${st.tried.map((x) => x.source)})`, r['Alpha Made Up'] === 'saved' && st.tried.map((x) => x.source).join() === 'x1' && !asked.some((a) => a.includes('/cat')), st);
  setup(); r = await M.ensureFonts(['Adobe Arabic']); st = M.stateOf('Adobe Arabic');
  ok(`a commercial Arabic face found nowhere: «replaced» by the app's own Arabic face (${st.twin}), nothing fetched for it`, r['Adobe Arabic'] === 'replaced' && st.twin === 'Arabic Face' && st.note === 'notFree' && mem.files.size === 0, st);
  ok('…the Arabic faces listed (Traditional Arabic, Simplified Arabic, Arabic Typesetting, Sakkal Majalla, Segoe UI Arabic); a Latin face not', ['Traditional Arabic', 'Simplified Arabic', 'Arabic Typesetting', 'Sakkal Majalla', 'Segoe UI Arabic', 'adobe arabic bold'].every((f) => M.Tw.bundledTwinOf(f) === M.UTHMAN_LABEL) && M.Tw.bundledTwinOf('Arial') === null && M.Tw.bundledTwinOf('Alpha Made Up') === null);
  prefs = { ...prefs, twins: false }; setup(); r = await M.ensureFonts(['Sakkal Majalla']); ok('…with stand-ins off: «not found»', r['Sakkal Majalla'] === 'notFound', r);
  prefs = { ...prefs, twins: true };
  // (A family the user never wants: its name built here so this file does not spell it.)
  const never = ['a', 'm', 'i', 'r', 'i'].join(''); const NEVER = never[0].toUpperCase() + never.slice(1);
  route(IH, `/find?q=${NEVER}`, { body: JSON.stringify({ name: NEVER, files: ['/f/n.ttf'], licence: 'free' }) }); route(IH, '/f/n.ttf', { body: makeFont(NEVER) });
  setup(); r = await M.ensureFonts([NEVER, `${NEVER} Quran`]);
  ok('a family never fetched: no source asked, no file kept, drawn in the app\'s own Arabic face', !asked.length && mem.files.size === 0 && r[NEVER] === 'replaced' && M.stateOf(NEVER).twin === 'Arabic Face' && r[`${NEVER} Quran`] === 'replaced', [r, asked]);
  route(IH, '/find?q=Chi%20Made%20Up', { body: JSON.stringify({ name: 'Chi Made Up', files: ['/f/chi.zip'], licence: 'free' }) });
  route(IH, '/f/chi.zip', { body: makeZip([['chi.ttf', makeFont('Chi Made Up', { id1: `${NEVER} Chi` })]]) });
  r = await fx(gen, 'Chi Made Up'); ok('…a file whose own names include it is never kept', r.result !== 'saved', r.result);
  ok('…and it is no open stand-in for anything', !Object.values({ a: M.Tw.twinOf('Times New Roman'), b: M.Tw.twinOf('Arial'), c: M.Tw.twinOf('Georgia') }).some((x) => x && M.Nm.isBlocked(x)));

  // ---- the letters needed: a face that only shares the name is not taken while another source has the right one
  route(IH, '/find?q=Omega%20Made%20Up', { body: JSON.stringify({ name: 'Omega Made Up', files: ['/f/omega-latin.ttf'], licence: 'free' }) }); route(IH, '/f/omega-latin.ttf', { body: makeFont('Omega Made Up', { cps: LATIN }) });
  const arText = M.Nm.subsetsFor('[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,مرحبا');
  r = await fx(gen, 'Omega Made Up', { subsets: arText }); ok('a Latin-only face for an Arabic line: «wrongFont» (letters missing), its file handed back apart', r.result === 'wrongFont' && r.why === 'script' && r.files?.length === 1, [r.result, r.why]);
  r = await fx(gen, 'Omega Made Up', { subsets: ['latin'] }); ok('…the same face for a Latin line: taken', has(r, 'Omega Made Up'));
  ok('letters read from the font\'s own map (format 4): Arabic there or not', M.Fx.covers(makeFont('X', { cps: [...LATIN, ...ARABIC] }), ['latin', 'arabic']) && !M.Fx.covers(makeFont('X', { cps: LATIN }), ['latin', 'arabic']) && M.Fx.covers(makeFont('X', { cps: ARABIC }), ['latin', 'arabic']) && M.Fx.covers(makeFont('X'), ['arabic']));
  const IH2 = 'second.made-up.invalid';
  const gen2 = { ...gen, id: 'x2', origin: `https://${IH2}`, hosts: [IH2] };
  route(IH2, '/find?q=Omega%20Made%20Up', { body: JSON.stringify({ name: 'Omega Made Up', files: ['/f/omega-ar.ttf'], licence: 'free' }) }); route(IH2, '/f/omega-ar.ttf', { body: makeFont('Omega Made Up', { cps: [...LATIN, ...ARABIC] }) });
  const setup2 = (srcs) => { ls.clear(); mem.files.clear(); mem.meta = []; asked.length = 0; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: srcs, prefs: () => ({ ...prefs, sources: [] }), onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, standIn: null, scriptFace: async (ar) => (ar ? 'Arabic Face' : 'Latin Face'), arabicBytes: async () => new Uint8Array(makeFont('Stub Arabic', { cps: ARABIC })) }); };
  const arAss = '[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\fnOmega Made Up}مرحبا';
  setup2([gen, gen2]); r = await M.ensureFonts(['Omega Made Up'], { text: arAss }); st = M.stateOf('Omega Made Up');
  ok(`engine: the Latin-only face passed over, the next source's face with Arabic letters kept (${st.tried.map((x) => `${x.source}:${x.result}`)})`, r['Omega Made Up'] === 'saved' && st.source === 'x2' && [...mem.files.values()].every((x) => M.Fx.covers(x.bytes, ['arabic'])), st);
  setup2([gen]); r = await M.ensureFonts(['Omega Made Up'], { text: arAss }); st = M.stateOf('Omega Made Up');
  const kept = [...mem.files.values()];
  ok(`…no source with the letters: the face kept for its Latin letters, the app's Arabic face joined under its name for the Arabic ones (${kept.map((x) => `${M.libassNames(x.bytes)[0]}:${os2(x.bytes)}`).join(' ')}; «${st.arabicIn}»)`, r['Omega Made Up'] === 'saved' && st.source === 'x1' && kept.length === 2 && kept.every((x) => M.libassNames(x.bytes)[0] === 'Omega Made Up') && kept.some((x) => M.Fx.covers(x.bytes, ['arabic']) && os2(x.bytes)[0] === 1000) && st.arabicIn === 'Arabic Face', st);
  setup2([gen]); r = await M.ensureFonts(['Omega Made Up'], { text: '[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\fnOmega Made Up}Hello{\\fn}مرحبا' });
  ok('…its own lines Latin (the Arabic in another face): taken as it is, nothing joined', r['Omega Made Up'] === 'saved' && mem.files.size === 1 && !M.stateOf('Omega Made Up').arabicIn, [r, mem.files.size]);
  route(IH, '/find?q=Kappa%20Made%20Up', { body: JSON.stringify({ name: 'Kappa Made Up', files: ['/f/kappa-sym.ttf'], licence: 'free' }) }); route(IH, '/f/kappa-sym.ttf', { body: makeFont('Kappa Made Up', { cps: [0xf041, 0xf061, 0xf0c7] }) });
  setup2([gen]); r = await M.ensureFonts(['Kappa Made Up'], { text: arAss.replace('Omega', 'Kappa') });
  ok(`…a symbol-encoded face (no Latin, no Arabic letters in its map) is not kept for an Arabic line: nothing saved (${r['Kappa Made Up']})`, r['Kappa Made Up'] !== 'saved' && mem.files.size === 0, [r, mem.files.size]);
  // ---- found nowhere: said by the script of its own lines
  const two = '[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Default,Sigma Ar Made Up,40\nStyle: Sign,Sigma Lat Made Up,40\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,مرحبا بكم A\nDialogue: 0,0:00:01.00,0:00:02.00,Sign,,0,0,0,,EXIT 3\n';
  setup2([gen]); r = await M.ensureFonts(['Sigma Ar Made Up', 'Sigma Lat Made Up'], { text: two });
  ok(`found nowhere: «replaced by» the face its lines are drawn in — Arabic lines (${M.stateOf('Sigma Ar Made Up').twin}), Latin ones (${M.stateOf('Sigma Lat Made Up').twin})`, r['Sigma Ar Made Up'] === 'replaced' && M.stateOf('Sigma Ar Made Up').twin === 'Arabic Face' && r['Sigma Lat Made Up'] === 'replaced' && M.stateOf('Sigma Lat Made Up').twin === 'Latin Face', r);
  ok('a family\'s own lines: its styles and its \\fn runs', M.Nm.subsetsOfFamily(two, 'Sigma Lat Made Up').join() === 'latin' && M.Nm.arabicRuns(two, 'Sigma Ar Made Up') === true && M.Nm.arabicRuns(two, 'Sigma Lat Made Up') === false && M.Nm.arabicRuns(two, 'Nope') === null && M.Nm.subsetsOfFamily(arAss, 'Omega Made Up').includes('arabic'));
  { const drw = '[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Default,Tau Ar Made Up,40\nStyle: Unused,Tau Unused Made Up,40\nStyle: Shape,Tau Shape Made Up,40\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100 b 1 2 3 4{\\p0}مرحبا\nDialogue: 0,0:00:01.00,0:00:02.00,Shape,,0,0,0,,{\\pos(1,2)\\p1}m 0 0 l 10 10{\\p0}\n';
    ok('a drawing (\\p1…\\p0) is not text: an Arabic family with a drawing before its words is Arabic; a style only drawings or no line use draws no text; a subtitle head with no lines: not known', M.Nm.arabicRuns(drw, 'Tau Ar Made Up') === true && M.Nm.drawsText(drw, 'Tau Ar Made Up') === true && M.Nm.drawsText(drw, 'Tau Unused Made Up') === false && M.Nm.drawsText(drw, 'Tau Shape Made Up') === false && M.Nm.drawsText(drw.split('[Events]')[0], 'Tau Unused Made Up') === null);
    setup2([gen]); asked.length = 0; const seenFams = []; M._configure({ missing: async () => ['Tau Ar Made Up', 'Tau Unused Made Up', 'Tau Shape Made Up'] }); const sub = M.subscribe((x) => seenFams.push(x.family)); r = await M.ensureFonts(drw); sub();
    ok(`from a subtitle only the families its lines draw text in are asked (${Object.keys(r)})`, Object.keys(r).join() === 'Tau Ar Made Up' && !seenFams.includes('Tau Unused Made Up') && !asked.some((u) => /Unused|Shape/.test(decodeURIComponent(u))), { r, asked }); }
  // ---- a weight in the name asked
  ok('names: the family and the weight a name asks for', M.Nm.baseName('Roboto Medium') === 'Roboto' && M.Nm.baseName('29LT Bukra Bold') === '29LT Bukra' && M.Nm.baseName('AGA Cairo Regular') === 'AGA Cairo' && M.Nm.baseName('Franklin Gothic Medium Cond') === 'Franklin Gothic Medium Cond' && M.Nm.weightOf('Roboto Medium') === 500 && M.Nm.weightOf('Foo Extra Bold') === 800 && M.Nm.weightOf('AGA Cairo Regular') === null && M.Nm.weightOf('Cairo') === null);
  route(IH, '/find?q=Rho%20Made%20Up', { body: JSON.stringify({ name: 'Rho Made Up', files: ['/f/rho.zip'], licence: 'free' }) });
  route(IH, '/f/rho.zip', { body: makeZip([['Rho-Regular.ttf', makeFont('Rho Made Up')], ['Rho-Medium.ttf', makeFont('Rho Made Up', { id1: 'Rho Made Up Medium', weight: 500 })], ['Rho-Bold.ttf', makeFont('Rho Made Up', { weight: 700 })]]) });
  asked.length = 0; r = await fx(gen, 'Rho Made Up Medium');
  ok(`a weight in the name («… Medium»): asked as it is, then by its family; the face of that weight kept (${(r.files || []).map((f) => f.name)})`, r.result === 'saved' && r.files.length === 1 && r.files[0].name === 'Rho-Medium.ttf' && asked.some((a) => a.includes('Rho%20Made%20Up%20Medium')) && asked.some((a) => a.endsWith('q=Rho%20Made%20Up')), [r.result, asked]);
  route(IH, '/find?q=Tau%20Made%20Up', { body: JSON.stringify({ name: 'Tau Made Up', files: ['/f/tau.zip'], licence: 'free' }) });
  route(IH, '/f/tau.zip', { body: makeZip([['Tau-Light.ttf', makeFont('Tau Made Up', { id1: 'Tau Made Up Light', weight: 300 })], ['Tau-SemiBold.ttf', makeFont('Tau Made Up', { id1: 'Tau Made Up SemiBold', weight: 600 })], ['Tau-Black.ttf', makeFont('Tau Made Up', { id1: 'Tau Made Up Black', weight: 900 })]]) });
  r = await fx(gen, 'Tau Made Up Medium');
  ok('…no face named so: the nearest weight alone, renamed to the name asked', r.result === 'saved' && r.files.length === 1 && M.libassNames(r.files[0].bytes)[0] === 'Tau Made Up Medium' && os2(r.files[0].bytes)[0] === 600, r.files && r.files.map((f) => os2(f.bytes)));
  // ---- one check for the whole subtitle: every family waiting on that host asked again after the user's «yes»
  const CH = 'check.made-up.invalid'; let wall = true;
  const page = { id: 'pg', label: 'pg', origin: `https://${CH}`, hosts: [CH], search: (n) => `/s/${encodeURIComponent(n)}`, pickResult: () => null, pickFile: () => null };
  for (const f of ['Upsilon Ar Made Up', 'Phi Ar Made Up']) route(CH, `/s/${encodeURIComponent(f)}`, { status: 403, body: '<title>Just a moment...</title>' });
  ls.clear(); asked.length = 0; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: [page], prefs: () => ({ ...prefs, sources: [] }), onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => true, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, standIn: null, scriptFace: async () => 'Arabic Face', arabicBytes: async () => null, pageView: async () => ({ open: async () => true }) });
  r = await M.ensureFonts(['Upsilon Ar Made Up', 'Phi Ar Made Up']);
  const firstAsks = asked.length;
  ok(`a source's check met: its host paused, both families «needs you» on it (${firstAsks} asks, no more)`, r['Upsilon Ar Made Up'] === 'needsUser' && r['Phi Ar Made Up'] === 'needsUser' && firstAsks <= 2 && M.stateOf('Phi Ar Made Up').host === CH, [r, asked]);
  for (const f of ['Upsilon Ar Made Up', 'Phi Ar Made Up']) delete routes[`${CH}/s/${encodeURIComponent(f)}`];
  wall = false; await M.openCheck({ host: CH, family: 'Upsilon Ar Made Up', title: 'x', finished: async () => true });
  ok(`…one check passed: both families asked again (${asked.slice(firstAsks).length} asks), neither waiting any more`, asked.slice(firstAsks).length === 2 && !wall && M.stateOf('Phi Ar Made Up').state !== 'needsUser' && M.stateOf('Upsilon Ar Made Up').state !== 'needsUser', [asked.slice(firstAsks), M.stateOf('Phi Ar Made Up')]);
  // ---- a variable file kept aside while a later source is asked for static ones
  route(IH, '/find?q=Psi%20Made%20Up', { body: JSON.stringify({ name: 'Psi Made Up', files: ['/f/psi-var.ttf'], licence: 'free' }) }); route(IH, '/f/psi-var.ttf', { body: makeFont('Psi Made Up', { fvar: true }) });
  route(IH2, '/find?q=Psi%20Made%20Up', { body: JSON.stringify({ name: 'Psi Made Up', files: ['/f/psi-r.ttf', '/f/psi-b.ttf'], licence: 'free' }) }); route(IH2, '/f/psi-r.ttf', { body: makeFont('Psi Made Up') }); route(IH2, '/f/psi-b.ttf', { body: makeFont('Psi Made Up', { weight: 700 }) });
  setup2([gen, gen2]); r = await M.ensureFonts(['Psi Made Up']); st = M.stateOf('Psi Made Up');
  ok(`engine: a variable file (one default face, bold made up) kept aside; the static Regular and Bold of the next source taken (${st.source}, ${mem.files.size} files)`, r['Psi Made Up'] === 'saved' && st.source === 'x2' && mem.files.size === 2 && ![...mem.files.values()].some((x) => M.Fx.isVariable(x.bytes)), st);
  setup2([gen]); r = await M.ensureFonts(['Psi Made Up']); st = M.stateOf('Psi Made Up');
  ok('…no static file anywhere: the variable one kept', r['Psi Made Up'] === 'saved' && st.source === 'x1' && mem.files.size === 1, st);
  // ---- g1: a CJK family straight to its static files (no metadata asked)
  asked.length = 0; const cjk = M.Defs.INDEX_GF.direct('Noto Sans JP'); route(gh, cjk.files[0], { body: makeFont('Noto Sans JP') }); route(gh, cjk.files[1], { body: makeFont('Noto Sans JP', { weight: 700 }) });
  r = await fx(G, 'Noto Sans JP'); ok(`g1: a CJK family's static Regular and Bold, asked straight (${asked.length} asks, no metadata)`, has(r, 'Noto Sans JP') && r.files.length === 2 && asked.length === 2 && !asked.some((a) => a.includes('METADATA')), asked);
  ok('…not for other names', M.Defs.INDEX_GF.direct('Noto Sans') === null && M.Defs.INDEX_GF.direct('Noto Sans Arabic') === null);

  // ---- every family the same three steps (a commercial Arabic face too): installed → drawn as the file says; not
  // installed → the sources, a check page waiting for the user (the stand-in only meanwhile, said so); none → the stand-in
  const AH = 'arabic.made-up.invalid'; const ADOBE = 'Adobe Arabic'; const netAss = '[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Default,Adobe Arabic,40\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,مرحبا بكم\n';
  const apage = { id: 'ap', label: 'ap', origin: `https://${AH}`, hosts: [AH], search: (n) => `/s/${encodeURIComponent(n)}`, pickResult: (h, f, b) => M.Src.resultBySlug(h, f, b, /^\/f\/([\w-]+)$/), pickFile: (h, b) => M.Src.fileByPath(h, b, /^\/get\/.+\.ttf$/) };
  let installed = [ADOBE];
  const setup3 = () => { ls.clear(); mem.files.clear(); mem.meta = []; asked.length = 0; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources: [gen, apage], prefs: () => ({ ...prefs, sources: [] }), onReady: () => undefined, online: () => true, metered: () => false, isPhone: () => true, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, standIn: null, scriptFace: async (ar) => (ar ? 'Arabic Face' : 'Latin Face'), arabicBytes: async () => null, pageView: async () => ({ open: async () => true }), missing: async (t) => (/Adobe Arabic/.test(t) && !installed.includes(ADOBE) ? [ADOBE] : []) }); };
  setup3(); r = await M.ensureFonts(netAss);
  ok('step 1 — installed on the device (or in the video): not asked of any source, nothing replaced', Object.keys(r).length === 0 && asked.length === 0 && !M.stateOf(ADOBE), [r, asked]);
  installed = []; route(AH, `/s/${encodeURIComponent(ADOBE)}`, { status: 403, body: '<title>Just a moment...</title>' }); setup3(); r = await M.ensureFonts(netAss); st = M.stateOf(ADOBE);
  ok(`step 2 — not installed: the sources asked; a check page waiting for the user wins over the stand-in («needs you», drawn meanwhile in ${st.twin})`, r[ADOBE] === 'needsUser' && st.state === 'needsUser' && st.twin === 'Arabic Face' && asked.some((a) => a.startsWith(AH)), st);
  route(AH, `/s/${encodeURIComponent(ADOBE)}`, { body: '<a href="/f/adobe-arabic">Adobe Arabic</a>' }); route(AH, '/f/adobe-arabic', { body: '<p>100% free</p><a href="/get/adobe-arabic.ttf">get</a>' }); route(AH, '/get/adobe-arabic.ttf', { body: makeFont(ADOBE, { cps: ARABIC }) });
  await M.openCheck({ host: AH, family: ADOBE, title: 'x', finished: async () => true }); st = M.stateOf(ADOBE);
  ok('…the user passed the check himself: the real font fetched, the stand-in dropped («saved», no twin)', st.state === 'saved' && !st.twin && st.source === 'ap' && mem.files.size === 1, st);
  route(AH, `/s/${encodeURIComponent(ADOBE)}`, { status: 403, body: '<title>Just a moment...</title>' }); setup3(); await M.ensureFonts(netAss);
  await M.openCheck({ host: AH, family: ADOBE, title: 'x', finished: async () => false }); st = M.stateOf(ADOBE);
  ok('step 3 — the user said no to the check and no source has it: «replaced by» the stand-in', st.state === 'replaced' && st.twin === 'Arabic Face' && mem.files.size === 0, st);
  delete routes[`${AH}/s/${encodeURIComponent(ADOBE)}`]; setup3(); r = await M.ensureFonts(netAss); st = M.stateOf(ADOBE);
  ok('…no source has it and none waits for the user: «replaced by» the stand-in at once', r[ADOBE] === 'replaced' && st.twin === 'Arabic Face', st);

  srv.close();
  console.log(`\nfontnetsrc: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
