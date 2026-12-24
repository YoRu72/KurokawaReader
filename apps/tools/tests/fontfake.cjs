// A helper of the fontnet* tests, not a test: made-up fonts built here byte by byte — real enough to be measured (each
// letter a frame of a chosen thickness) —, the web's packed copies of them, zips, and the bundle of the modules under
// test. No real font, no real name, no network.
const path = require('node:path'); const zlib = require('node:zlib'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
const LATIN = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,'].join('');
const ARABIC = [...'ءآأؤإئابةتثجحخدذرزسشصضطظعغفقكلمنهوىي'].join(''); const JAPANESE = 'あいうえおアイウエオ日本語一中国'; const KOREAN = '가한글';
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16BE(v & 0xffff); return b; }; const i16 = (v) => u16(v < 0 ? v + 0x10000 : v); const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; };
const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] ?? 0) << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0; return s; };
/** Tables put together as a font file. */
function sfnt(tables, ver = 0x00010000) {
  tables = [...tables].sort((a, b) => (a[0] < b[0] ? -1 : 1)); const dir = Buffer.alloc(12 + tables.length * 16); dir.writeUInt32BE(ver, 0); dir.writeUInt16BE(tables.length, 4); let at = dir.length; const out = [];
  tables.forEach(([tag, data], i) => { const r = 12 + i * 16; dir.write(tag, r, 'latin1'); dir.writeUInt32BE(sum(data), r + 4); dir.writeUInt32BE(at, r + 8); dir.writeUInt32BE(data.length, r + 12); const p = Buffer.alloc((data.length + 3) & ~3); data.copy(p); out.push(p); at += p.length; });
  return Buffer.concat([dir, ...out]);
}
/**
 * A made-up font. `stem`: how thick its strokes are (thousandths of an em); `box`: its letters' [width, height];
 * `adv`: their advance; `chars`: the letters it has; `weight`, `width`, `italic`, `panose`: what it says of itself;
 * `names`: more name records ({ id, text, lang }); `variable`: an «fvar» table with a weight axis.
 */
function makeFont(family, o = {}) {
  const chars = [...new Set([...(o.chars ?? LATIN)])].map((c) => c.codePointAt(0)).sort((a, b) => a - b); const stem = o.stem ?? 80, [w, h] = o.box ?? [500, 560], adv = o.adv ?? 580;
  const style = o.style ?? 'Regular'; const full = o.full ?? (style === 'Regular' ? family : `${family} ${style}`);
  const names = [[1, family], [2, style], [4, full], [6, full.replace(/[^\x21-\x7e]+/g, '') || 'MadeUp'], ...(o.names ?? []).map((n) => [n.id, n.text, n.lang])]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  let off = 0; const recs = names.map(([id, , lang], i) => { const r = Buffer.concat([u16(3), u16(1), u16(lang ?? 0x409), u16(id), u16(strs[i].length), u16(off)]); off += strs[i].length; return r; });
  const name = Buffer.concat([u16(0), u16(names.length), u16(6 + names.length * 12), ...recs, ...strs]);
  // (Each letter: an outer box and the hole in it, «stem» thick; the first of them wider by `seed`, so two fonts differ.)
  const glyph = (extra) => {
    const W = w + extra, pts = [[40, 0], [40, h], [40 + W, h], [40 + W, 0], [40 + stem, stem], [40 + W - stem, stem], [40 + W - stem, h - stem], [40 + stem, h - stem]]; let px = 0, py = 0;
    const xs = [], ys = []; for (const [x, y] of pts) { xs.push(i16(x - px)); ys.push(i16(y - py)); px = x; py = y; }
    const g = Buffer.concat([i16(2), i16(40), i16(0), i16(40 + W), i16(h), u16(3), u16(7), u16(0), Buffer.from([1, 1, 1, 1, 1, 1, 1, 1]), ...xs, ...ys]); return Buffer.concat([g, Buffer.alloc((4 - (g.length % 4)) % 4)]);
  };
  const glyphs = [Buffer.alloc(0), ...chars.map((_, i) => glyph(i === 0 ? o.seed ?? 0 : 0))]; let at = 0; const loca = Buffer.concat([...glyphs, Buffer.alloc(0)].map((g) => { const r = u32(at); at += g.length; return r; }));
  const segs = []; chars.forEach((c, i) => { const s = segs[segs.length - 1]; if (s && c === s[1] + 1) s[1] = c; else segs.push([c, c, i + 1]); });
  const f12 = Buffer.concat([u16(12), u16(0), u32(16 + segs.length * 12), u32(0), u32(segs.length), ...segs.map(([a, z, g]) => Buffer.concat([u32(a), u32(z), u32(g)]))]); const cmap = Buffer.concat([u16(0), u16(1), u16(3), u16(10), u32(12), f12]);
  const os2 = Buffer.alloc(96); os2.writeUInt16BE(4, 0); os2.writeUInt16BE(o.weight ?? 400, 4); os2.writeUInt16BE(o.width ?? 5, 6); (o.panose ?? []).forEach((v, i) => { os2[32 + i] = v; }); os2.write(o.vendor ?? 'MADE', 58, 'latin1'); os2.writeUInt16BE((o.italic ? 1 : 0x40) | ((o.weight ?? 400) >= 700 ? 0x20 : 0), 62); os2.writeInt16BE(800, 68); os2.writeInt16BE(-200, 70); os2.writeUInt16BE(800, 74); os2.writeUInt16BE(200, 76); os2.writeInt16BE(h, 86);
  const head = Buffer.alloc(54); head.writeUInt32BE(0x00010000, 0); head.writeUInt32BE(0x5f0f3cf5, 12); head.writeUInt16BE(1000, 18); head.writeUInt16BE(1, 50);
  const hhea = Buffer.alloc(36); hhea.writeUInt32BE(0x00010000, 0); hhea.writeInt16BE(800, 4); hhea.writeInt16BE(-200, 6); hhea.writeUInt16BE(glyphs.length, 34); const maxp = Buffer.alloc(32); maxp.writeUInt32BE(0x00010000, 0); maxp.writeUInt16BE(glyphs.length, 4);
  const post = Buffer.alloc(32); post.writeUInt32BE(0x00030000, 0); if (o.mono) post.writeUInt32BE(1, 12);
  const tables = [['OS/2', os2], ['cmap', cmap], ['glyf', Buffer.concat(glyphs)], ['head', head], ['hhea', hhea], ['hmtx', Buffer.concat(glyphs.map(() => Buffer.concat([u16(adv), u16(40)])))], ['loca', loca], ['maxp', maxp], ['name', name], ['post', post]];
  if (o.variable) tables.push(['fvar', Buffer.concat([u32(0x00010000), u16(16), u16(2), u16(1), u16(20), u16(0), u16(8), Buffer.from('wght'), u32(o.variable[0] << 16), u32((o.weight ?? 400) << 16), u32(o.variable[1] << 16), u16(0), u16(256)])]);
  return sfnt(tables.filter(([t]) => !(o.without ?? []).includes(t)));
}
const tablesOf = (f) => Array.from({ length: f.readUInt16BE(4) }, (_, i) => { const r = 12 + i * 16; return [f.toString('latin1', r, r + 4), f.subarray(f.readUInt32BE(r + 8), f.readUInt32BE(r + 8) + f.readUInt32BE(r + 12)), f.readUInt32BE(r + 4)]; });
/** The same font as the web's older packed file. */
function toWoff(f) {
  const t = tablesOf(f); const dir = Buffer.alloc(t.length * 20); const out = []; let at = 44 + dir.length;
  t.forEach(([tag, d, s], i) => { const z = zlib.deflateSync(d); const c = z.length < d.length ? z : d; dir.write(tag, i * 20, 'latin1'); dir.writeUInt32BE(at, i * 20 + 4); dir.writeUInt32BE(c.length, i * 20 + 8); dir.writeUInt32BE(d.length, i * 20 + 12); dir.writeUInt32BE(s, i * 20 + 16); const p = Buffer.alloc((c.length + 3) & ~3); c.copy(p); out.push(p); at += p.length; });
  const head = Buffer.alloc(44); head.write('wOFF', 0, 'latin1'); f.copy(head, 4, 0, 4); head.writeUInt32BE(at, 8); head.writeUInt16BE(t.length, 12); head.writeUInt32BE(f.length, 16); return Buffer.concat([head, dir, ...out]);
}
/** The same font as the web's newer one, its tables as they are (nothing rearranged). */
function toWoff2(f) {
  const t = tablesOf(f); const num = (v) => { const o = [v & 127]; while ((v = Math.floor(v / 128))) o.unshift((v & 127) | 128); return Buffer.from(o); };
  const dir = Buffer.concat(t.map(([tag, d]) => Buffer.concat([Buffer.from([63 | (tag === 'glyf' || tag === 'loca' ? 0xc0 : 0)]), Buffer.from(tag, 'latin1'), num(d.length)]))); const z = zlib.brotliCompressSync(Buffer.concat(t.map(([, d]) => d)));
  const head = Buffer.alloc(48); head.write('wOF2', 0, 'latin1'); f.copy(head, 4, 0, 4); head.writeUInt32BE(48 + dir.length + z.length, 8); head.writeUInt16BE(t.length, 12); head.writeUInt32BE(f.length, 16); head.writeUInt32BE(z.length, 20); return Buffer.concat([head, dir, z]);
}
function makeZip(entries) {
  const locals = []; const cds = []; let off = 0;
  for (const [name, data] of entries) {
    const nb = Buffer.from(name); const body = zlib.deflateRawSync(data); const crc = zlib.crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nb.length, 28); cd.writeUInt32LE(off, 42);
    locals.push(lh, nb, body); cds.push(cd, nb); off += 30 + nb.length + body.length;
  }
  const cdBuf = Buffer.concat(cds); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}
/** The modules under test in one bundle, with a page's storage stood in for. */
async function load(contents) {
  global.window ??= global; if (!global.localStorage?.__kt) { const ls = new Map(); Object.defineProperty(global, 'localStorage', { configurable: true, value: { __kt: true, get length() { return ls.size; }, key: (i) => [...ls.keys()][i] ?? null, getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k), clear: () => ls.clear() } }); }
  if (!global.addEventListener) { global.addEventListener = () => undefined; global.removeEventListener = () => undefined; global.dispatchEvent = () => true; }
  const out = await esb.build({ stdin: { contents, resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
}
/** One check's line, and the run's end. */
function checks(limit = 300000) {
  let fails = 0, passes = 0; setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, limit).unref();
  return { ok: (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x)?.slice(0, 900))); }, end: () => { console.log(`${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0); } };
}
const bytes = (b) => new Uint8Array(b);
module.exports = { SRC, LATIN, ARABIC, JAPANESE, KOREAN, sfnt, makeFont, toWoff, toWoff2, makeZip, tablesOf, load, checks, bytes };
