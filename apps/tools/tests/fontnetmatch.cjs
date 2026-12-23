// node tests/fontnetmatch.cjs — online fonts: names as subtitles write them, and what the search does with them (alone,
// node; made-up names, made-up hosts answered in-process, never the network). A table of names and what each is or is
// not (fontNet/match.ts): foundry marks, cuts, letter weights, articles, spellings, Arabic and Latin, camel case, versions,
// digits, names cut at 31 letters; the names a source is asked by. Then the engine: a font here under another name used
// under the one asked; a check on one source not stopping the others, nor asked for a script it is not for; a font's
// arrival told before the slowest is done; several fonts of one archive; a broken download carried on in pieces; copies of
// one catalogue not all asked.
const path = require('node:path'); const zlib = require('node:zlib'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 120000).unref();
/** A made-up font: its name table (IDs 1, 4, 6) and OS/2 weight; `latin`: a letter map of A–z alone. */
function makeFont(family, o = {}) {
  const names = [[1, o.own || family], [2, 'Regular'], [4, o.own || family], [6, (o.own || family).replace(/\s+/g, '')], ...(o.own ? [[16, family]] : [])]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const name = Buffer.alloc(6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0)); name.writeUInt16BE(names.length, 2); name.writeUInt16BE(6 + names.length * 12, 4); let off = 0;
  names.forEach(([id], i) => { const r = 6 + i * 12; name.writeUInt16BE(3, r); name.writeUInt16BE(1, r + 2); name.writeUInt16BE(0x409, r + 4); name.writeUInt16BE(id, r + 6); name.writeUInt16BE(strs[i].length, r + 8); name.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = 6 + names.length * 12; for (const s of strs) { s.copy(name, p); p += s.length; }
  const os2 = Buffer.alloc(96); os2.writeUInt16BE(4, 0); os2.writeUInt16BE(o.weight || 400, 4); os2.writeUInt16BE(0x40, 62); os2.writeUInt16BE(800, 74); os2.writeUInt16BE(200, 76);
  const head = Buffer.alloc(54); head.writeUInt32BE(0x00010000, 0); head.writeUInt32BE(0x5f0f3cf5, 12);
  const cmap = Buffer.alloc(44); [[2, 1], [4, 3], [6, 1], [10, 12], [12, 4], [14, 32], [18, 4], [26, 0x7a], [28, 0xffff], [32, 0x41], [34, 0xffff], [36, 1], [38, 1]].forEach(([at, v]) => cmap.writeUInt16BE(v, at));
  const tables = [['OS/2', os2], ...(o.latin ? [['cmap', cmap]] : []), ['head', head], ['name', name]];
  const dir = Buffer.alloc(12 + tables.length * 16); dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(tables.length, 4);
  let at = dir.length; const bodies = [];
  tables.forEach(([tag, data], i) => { const r = 12 + i * 16; dir.write(tag, r, 'latin1'); dir.writeUInt32BE(at, r + 8); dir.writeUInt32BE(data.length, r + 12); const padded = Buffer.alloc((data.length + 3) & ~3); data.copy(padded); bodies.push(padded); at += padded.length; });
  return Buffer.concat([dir, ...bodies, Buffer.alloc(64)]);
}

/** A zip of stored files. */
function zip(files) {
  const parts = [], cd = []; let at = 0;
  for (const [n, body] of files) {
    const nb = Buffer.from(n); const crc = zlib.crc32 ? zlib.crc32(body) : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(body.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(body.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(at, 42);
    parts.push(lh, nb, body); cd.push(ch, nb); at += 30 + nb.length + body.length;
  }
  const c = Buffer.concat(cd); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(c.length, 12); e.writeUInt32LE(at, 16); return Buffer.concat([...parts, c, e]);
}

(async () => {
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }; global.dispatchEvent = () => true;
  const out = await esb.build({ stdin: { contents: "export * from './index'; export * as Nm from '../../../../../shared/font-ts/normalise'; export * as Mt from '../../../../../shared/font-ts/match'; export * as Sd from '../../../../../shared/font-ts/steady'; export * as Fx from '../../../../../shared/font-ts/fetcher'; export * as St from './store'; export * as Sx from '../../../../../shared/font-ts/stats'; export { familyNames } from '../fonts'; export { libassNames } from '../../../../../shared/font-ts/fontSet'; export { drawnBytes } from '../fontSources';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); const M = mod.exports;

  // ---- 1. the table: asked, offered, what it is ('same': taken; 'maybe': only when the file has the subtitle's own
  //         letters; 'no': another font)
  const T0 = [
    ['QX_El Marbat', 'El Marbat', 'same'], ['QX_El Marbat', 'Al Marbat', 'same'], ['QX_El Marbat', 'AlMarbat', 'same'], ['QX_El Marbat', 'QX_Al Marbat', 'same'], ['QX_El Marbat', 'Marbat', 'same'],
    ['QX_El Marbat', 'المربط', 'maybe'], ['QX_El Marbat', 'GE Marbat', 'no'], ['QX_El Marbat', 'El Marbat 2', 'no'], ['QX_El Marbat', 'El Marbat Outline', 'no'], ['QX_El Marbat', 'Marbut Kufi', 'no'],
    ['Velorr SIL', 'Velorr', 'same'], ['Velorr SIL', 'Quarrel SIL', 'no'], ['Velorr', 'Velorr 0.0.53', 'same'],
    ['ACS Velorr', 'ACS  Velorr Extra Bold', 'same'], ['ACS Velorr', 'Velorr', 'same'], ['ACS Velorr', 'ACS Velor', 'same'], ['ACS Velorr', 'Velor', 'maybe'], ['ACS Velorr', 'AZ Velor', 'no'],
    ['A-OTF Morin Pro-En B', 'MorinPro-Bold', 'same'], ['A-OTF Morin Pro-En B', 'Morin Pro', 'same'], ['A-OTF Morin Pro-En B', 'A-OTF Morin Pr6N H', 'same'], ['A-OTF Morin Pro-En B', 'Morin', 'maybe'], ['A-OTF Morin Pro-En B', 'A-OTF Shin Morin Pro B', 'no'],
    ['@FOT-Serrat ProN B', 'FOT-Serrat Pro B', 'same'], ['FOT-Rodan Pro DB', 'FOT-RodanTLG Pro DB', 'no'], ['DFPKoin-W5', 'DF Koin W5', 'same'],
    ['Zephyr Pro', 'Zephyr', 'no'], ['Zephyr Sans', 'Zephyr Sans Condensed', 'no'], ['Zephyr Sans', 'ZephyrSans-Regular', 'same'], ['Zephyr', 'Zephyr 2', 'no'], ['Zephyr Sans', 'Zephyr Serif', 'no'], ['Zephyr Sans JP', 'Zephyr Sans KR', 'no'],
    ['Zephyr Typesetting v1.02', 'Zephyr Typesetting', 'same'], ['خط المربط', 'المربط', 'same'], ['QX_El Marbat', 'خط المربط', 'maybe'], ['Bahir Nadim', 'باهر نديم', 'same'], ['Mirsa Kolle', 'Mirsa Kooli', 'maybe'], ['Zephyr Hand CO', 'Zephyr Hand CU', 'maybe'], ['Free', 'Freed', 'no'], ['المَرْبَط', 'المربط', 'same'], ['زفير ٢', 'زفير 2', 'same'],
    ['Zephyr Long Family Name Extra C', 'Zephyr Long Family Name Extra Condensed', 'same'], ['Zephyr Long Family Name', 'Zephyr Long Family Name Extra Condensed', 'no'],
    ['PZ Sans', 'Sans', 'no'], ['XY Gothic', 'Gothic', 'no'], ['B Zefira', 'Zefira', 'same'], ['Zefira', 'Zafira', 'no'],
  ];
  const wrong = T0.filter(([a, b, w]) => { const s = M.Mt.matchScore(a, b); return w !== (s >= M.Mt.STRONG ? 'same' : s >= M.Mt.WEAK ? 'maybe' : 'no'); }).map(([a, b, w]) => [a, b, w, M.Mt.matchScore(a, b)]);
  ok(`the name table: ${T0.length} pairs`, wrong.length === 0, wrong);
  const asks = (n) => M.Mt.askNames(n).join('|');
  ok('asked by: as written, then without the mark, with the other article', asks('QX_El Marbat') === 'QX_El Marbat|QX El Marbat|El Marbat|Al Marbat|Marbat', asks('QX_El Marbat'));
  ok('…a cut name: its family with the cut, then alone', asks('A-OTF Morin Pro-En B') === 'A-OTF Morin Pro-En B|Morin Pro|Morin', asks('A-OTF Morin Pro-En B'));
  ok('…a plain name: once', asks('Zephyr Sans') === 'Zephyr Sans', asks('Zephyr Sans'));
  ok('the letter weights: B 700, DB 600, H 800; none for a plain name', M.Mt.letterWeight('A-OTF Morin Pro-En B') === 700 && M.Mt.letterWeight('FOT-Rodan Pro DB') === 600 && M.Mt.letterWeight('A-OTF Morin Pr6N H') === 800 && M.Mt.letterWeight('Zephyr B') === null);
  ok('of a list, the nearest name', M.Mt.bestMatch('ACS Velorr', ['AZ Velor', 'ACS Velor', 'ACS Velorr Bold'], (x) => x) === 'ACS Velorr Bold');

  // ---- the engine
  const sites = {}; const asked = []; let T = 1e6; const clock = { now: () => T, sleep: async (ms) => { T += ms; } };
  const src = (id, o = {}) => { const host = `${id}.made-up.invalid`; sites[host] = { fonts: {}, ...o }; return { kind: 'index', id, label: id, origin: `https://${host}`, hosts: [host], scripts: o.scripts, copyOf: o.copyOf, first: (f) => `/find?q=${encodeURIComponent(f)}`, steps: 1, step: (a) => { if (a.status !== 200) return null; const j = JSON.parse(a.body); return j.at ? { files: [j.at] } : null; } }; };
  const answer = async (u, part) => {
    const x = new URL(u); const s = sites[x.host]; asked.push(`${x.host.split('.')[0]} ${x.searchParams.get('q') ?? x.pathname}${part ? ` ${part.from}` : ''}`);
    if (s.mute) throw new Error('timeout'); if (s.delay) await new Promise((r) => setTimeout(r, s.delay)); if (s.check) return { status: 403, body: Buffer.from('<title>Just a moment...</title>') };
    if (x.pathname === '/find') { const k = s.fonts[x.searchParams.get('q')]; return { status: k ? 200 : 404, body: Buffer.from(JSON.stringify(k ? { at: `/f/${encodeURIComponent(x.searchParams.get('q'))}.${k.zip ? 'zip' : 'ttf'}` } : {})) }; }
    const k = s.fonts[decodeURIComponent(x.pathname.slice(3).replace(/\.(ttf|zip)$/, ''))]; return s.serve ? s.serve(k, part) : { status: 200, body: k.zip ?? k };
  };
  const net = { text: async (u) => { const r = await answer(u); return { status: r.status, body: r.body.toString(), url: u }; }, bytes: async (u, _m, part) => { const r = await answer(u, part); return { status: r.status, bytes: new Uint8Array(r.body), url: u, total: r.total }; } };
  const mem = { files: new Map(), meta: [] }; let nid = 0; const put = (b) => mem.files.set(`f${++nid}`, { name: 'x.ttf', bytes: new Uint8Array(b) });
  const backend = { add: async (f) => { const id = `f${++nid}`; mem.files.set(id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); return id; }, remove: async (id) => { mem.files.delete(id); }, ids: async () => new Set(mem.files.keys()), names: async () => [...mem.files.values()].flatMap((x) => M.familyNames(x.bytes)), fonts: async () => [...mem.files.values()].map((x) => ({ names: M.familyNames(x.bytes), read: async () => x.bytes })), read: async () => JSON.parse(JSON.stringify(mem.meta)), write: async (v) => { mem.meta = JSON.parse(JSON.stringify(v)); } };
  let readies = []; const t0 = () => Date.now();
  const setup = (sources) => { ls.clear(); mem.files.clear(); mem.meta = []; asked.length = 0; readies = []; M._configure({ net: async () => net, clock, keep: { get: (k) => ls.get(k) ?? null, set: (k, v) => ls.set(k, v) }, store: M.St.makeStore(backend, () => T), sources, prefs: () => ({ enabled: true, sources: [], wifiOnly: false, twins: true }), onReady: () => { readies.push(t0()); }, online: () => true, metered: () => false, isPhone: () => false, familyNames: M.familyNames, capBytes: async () => 500 << 20, origins: {}, scriptFace: async () => 'Stand In', arabicBytes: async () => null, hedgeMs: 30 }); };
  const drawn = (n) => [...mem.files.values()].some((x) => M.libassNames(x.bytes).includes(n));

  // ---- 2. here under another name (the phone's row that said «missing» and «added to the app» at once)
  setup([src('a')]); put(makeFont('ACS  Velorr Extra Bold', { weight: 800 }));
  let r = await M.ensureFonts(['ACS Velorr']); ok('a font here as «… Extra Bold» asked by its family: kept under the name asked, no request, the player told once', r['ACS Velorr'] === 'present' && drawn('ACS Velorr') && !asked.length && readies.length === 1, [r, asked, readies.length]);
  r = await M.ensureFonts(['ACS Velorr']); ok('…asked again: told at most once more, never in a circle', r['ACS Velorr'] === 'present' && readies.length <= 2, readies.length);
  const n1 = readies.length; await M.ensureFonts(['ACS Velorr']); await M.ensureFonts(['ACS Velorr']); ok('…and then no more', readies.length === n1);
  setup([src('a')]); put(makeFont('ACS  Velorr')); r = await M.ensureFonts(['ACS Velorr', 'ACS Velorr Extra Bold']);
  ok('two names of one family are two rows: a weight not here is looked for, else drawn in the family\'s own face', asked.some((x) => /Extra Bold/.test(x)) && drawn('ACS Velorr Extra Bold') && M.stateOf('ACS Velorr Extra Bold').state === 'present', [r, asked]);
  // (A collection cannot be renamed: never «here», nor the player told of it again and again.)
  const ttc = (b) => { const h = Buffer.alloc(16); h.write('ttcf', 0, 'latin1'); h.writeUInt32BE(0x00010000, 4); h.writeUInt32BE(1, 8); h.writeUInt32BE(16, 12); const c = Buffer.from(b); for (let i = 0; i < c.readUInt16BE(4); i++) c.writeUInt32BE(c.readUInt32BE(20 + i * 16) + 16, 20 + i * 16); return Buffer.concat([h, c]); };
  setup([src('a')]); put(ttc(makeFont('ACS  Velorr Extra Bold'))); await M.ensureFonts(['ACS Velorr']); r = await M.ensureFonts(['ACS Velorr']);
  ok('a collection here under another name: not called here, not stored again, the player not told', r['ACS Velorr'] !== 'present' && !readies.length && mem.files.size === 1, [r, readies.length, mem.files.size]);
  setup([src('a')]); put(makeFont('AZ Velor')); r = await M.ensureFonts(['ACS Velorr']); ok('another foundry\'s font of a like name: not taken', !drawn('ACS Velorr') && r['ACS Velorr'] !== 'present', r);

  // (Found by its typographic family alone — a name libass does not look at: a copy under the name asked; else as it is.)
  const ref = (b) => `url:data:font/ttf;base64,${b.toString('base64')}`;
  const d16 = await M.drawnBytes(ref(makeFont('Wide Made Up', { own: 'Wide Made Up Heavy' })), 'Wide Made Up'), d1 = await M.drawnBytes(ref(makeFont('Wide Made Up')), '@wide made up');
  ok('a font whose own family is «… Heavy», asked by its family: every drawer gets it under the name asked; one that has the name is handed as it is', d16.renamed && M.libassNames(d16.bytes).includes('Wide Made Up') && !d1.renamed, [d16?.renamed, d1?.renamed]);

  // ---- 3. a source's check
  const AR = ['latin', 'arabic']; const ass = (f, text) => `[V4+ Styles]\nFormat: Name, Fontname\nStyle: D,${f}\n[Events]\nFormat: Style, Text\nDialogue: D,${text}\n`;
  setup([src('wall', { check: true, scripts: ['arabic'] }), src('next', { scripts: ['arabic'], fonts: { 'El Marbat': makeFont('El Marbat') } })]);
  r = await M.ensureFonts(['QX_El Marbat']); ok('one source asks for a check: the next is asked, by the names it may have, and has it', r['QX_El Marbat'] === 'saved' && M.stateOf('QX_El Marbat').source === 'next' && drawn('QX_El Marbat'), [r, asked]);
  setup([src('wall', { check: true, scripts: ['latin'] }), src('next', { scripts: ['arabic'] })]);
  r = await M.ensureFonts(['QX_El Marbat'], { text: ass('QX_El Marbat', 'مرحبا') }); ok('a check on a site of Latin fonts is not the user\'s to pass for an Arabic one', r['QX_El Marbat'] !== 'needsUser', r);

  // (A source that gives no answer in time: the others go on; none answering at all is «offline».)
  setup([src('mute', { mute: true }), src('next', { fonts: { 'Late Made Up': makeFont('Late Made Up') } })]);
  r = await M.ensureFonts(['Late Made Up', 'Lost Made Up']); ok('a source that does not answer in time: the next still has the font; one found nowhere is «not found», not «offline», and is asked again', r['Late Made Up'] === 'saved' && !['offline', 'failed'].includes(r['Lost Made Up']) && !M._queue().missOf(M.Nm.normFamily('Lost Made Up')), [r, asked]);
  setup([src('mute', { mute: true }), src('mute2', { mute: true })]); r = await M.ensureFonts(['Lost Made Up']); ok('…no source answering: offline', r['Lost Made Up'] === 'offline', r);

  // ---- 4. told as they come
  setup([src('a', { fonts: { 'Quick Made Up': makeFont('Quick Made Up') } }), src('slow', { delay: 6000 })]);
  let s0 = t0(); r = await M.ensureFonts(['Quick Made Up']); ok(`a font found is done with at once, a slow source asked beside it not waited for (${t0() - s0} ms)`, r['Quick Made Up'] === 'saved' && readies.length === 1 && t0() - s0 < 4000, r);
  setup([src('a', { fonts: { 'Quick Made Up': makeFont('Quick Made Up') } }), src('slow', { delay: 6000 })]);
  s0 = t0(); await M.ensureFonts(['Quick Made Up', 'Never Made Up']); ok(`a font told while another is still looked for (${readies.map((x) => x - s0)} of ${t0() - s0} ms)`, readies.length === 1 && t0() - readies[0] > 1000, [readies.length]);

  // ---- 5. one archive, several of the subtitle's fonts
  const both = { zip: zip([['one.ttf', makeFont('Una Made Up')], ['two.ttf', makeFont('Duo Made Up')], ['three.ttf', makeFont('Tre Made Up')]]) };
  setup([src('a', { fonts: { 'Una Made Up': both } }), src('b', { delay: 300 })]); r = await M.ensureFonts(['Una Made Up', 'Duo Made Up']);
  ok('an archive with two of the fonts asked gives both, and not the third', r['Una Made Up'] === 'saved' && r['Duo Made Up'] === 'saved' && drawn('Duo Made Up') && mem.files.size === 2, [r, mem.files.size]);

  const half = { zip: zip([['one.ttf', makeFont('Una Made Up')], ['two.ttf', makeFont('Duo Made Up', { latin: true })]]) };
  setup([src('a', { fonts: { 'Una Made Up': half } }), src('b', { delay: 300, fonts: { 'Duo Made Up': makeFont('Duo Made Up') } })]);
  r = await M.ensureFonts(['Una Made Up', 'Duo Made Up'], { text: '[V4+ Styles]\nFormat: Name, Fontname\nStyle: D,Una Made Up\nStyle: E,Duo Made Up\n[Events]\nFormat: Style, Text\nDialogue: D,one\nDialogue: E,مرحبا\n' });
  ok('…one without the letters its lines need is left to its own search', r['Una Made Up'] === 'saved' && r['Duo Made Up'] === 'saved' && M.stateOf('Duo Made Up').source === 'b', [r, M.stateOf('Duo Made Up')]);

  // ---- 6. a bad link: pieces, each kept
  const big = Buffer.concat([makeFont('Vast Made Up'), Buffer.alloc((M.Sd.PIECE * 5) >> 1)]); let drops = 0;
  const serve = (k, part) => { if (!part) throw new Error('connection reset'); if (part.from && ++drops % 2) throw new Error('connection reset'); return { status: 206, body: k.subarray(part.from, part.to + 1), total: k.length }; };
  setup([src('a', { fonts: { 'Vast Made Up': big }, serve })]); const parts = []; const un = M.subscribe((s) => { if (s.loading?.percent !== undefined) parts.push(s.loading.percent); });
  r = await M.ensureFonts(['Vast Made Up']); un(); const from = asked.filter((x) => /^a \/f\/.* \d+$/.test(x)).map((x) => Number(x.split(' ').pop()));
  ok(`a download that breaks is carried on, not started again (${from.map((x) => x >> 10).join(' ')} KB; ${parts.join(' ')} %)`, r['Vast Made Up'] === 'saved' && from.filter((x) => x === 0).length === 1 && new Set(from).size === 3 && from.length === 5 && parts.includes(100), [r, from, parts]);

  // ---- 7. copies of one catalogue
  setup(['c1', 'c2', 'c3', 'c4'].map((id) => src(id, { copyOf: 'one' })).concat(src('z', { fonts: { 'Rare Made Up': makeFont('Rare Made Up') } })));
  r = await M.ensureFonts(['Rare Made Up']); ok('two copies of a catalogue lack a font: the other copies are not asked', r['Rare Made Up'] === 'saved' && !asked.some((x) => /^c[34]/.test(x)), asked);

  console.log(`\nfontnetmatch: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
