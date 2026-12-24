// node tests/fontnetmore.cjs — online fonts: the sources added past the first eleven (fontNet/sources.ts, the generic
// shapes in source.ts). Alone (node). Never a real site and never the network: an in-process stub answers each source's
// requests in order with made-up pages, JSON and fonts built here (made-up families; a source asked only for names of
// its own table or prefix gets one of those, its bytes still made up). Hosts are read from each definition, never
// written here. For every definition: the walk reaches a verified font, every address asked is on its own hosts, and
// it asks no more than its answers. Then: a family never fetched is asked of no source; a made-up name asks nothing of
// a source of fixed names; each settings test (probe) asks only first answers.
const path = require('node:path'); const zlib = require('node:zlib'); const esb = require('esbuild');
const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();

/** A made-up font: its name table (IDs 1, 4, 6) and OS/2 weight. */
function makeFont(family, o = {}) {
  const names = [[1, family], [2, 'Regular'], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const name = Buffer.alloc(6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0)); name.writeUInt16BE(names.length, 2); name.writeUInt16BE(6 + names.length * 12, 4); let off = 0;
  names.forEach(([id], i) => { const r = 6 + i * 12; name.writeUInt16BE(3, r); name.writeUInt16BE(1, r + 2); name.writeUInt16BE(0x409, r + 4); name.writeUInt16BE(id, r + 6); name.writeUInt16BE(strs[i].length, r + 8); name.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = 6 + names.length * 12; for (const s of strs) { s.copy(name, p); p += s.length; }
  const os2 = Buffer.alloc(96); os2.writeUInt16BE(4, 0); os2.writeUInt16BE(o.weight || 400, 4); os2.writeUInt16BE(0x40, 62); os2.writeUInt16BE(800, 74); os2.writeUInt16BE(200, 76);
  const head = Buffer.alloc(54); head.writeUInt32BE(0x00010000, 0); head.writeUInt32BE(0x5f0f3cf5, 12);
  const tables = [['OS/2', os2], ['head', head], ['name', name]];
  const dir = Buffer.alloc(12 + tables.length * 16); dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(tables.length, 4);
  let at = dir.length; const bodies = [];
  tables.forEach(([tag, data], i) => { const r = 12 + i * 16; dir.write(tag, r, 'latin1'); dir.writeUInt32BE(at, r + 8); dir.writeUInt32BE(data.length, r + 12); const padded = Buffer.alloc((data.length + 3) & ~3); data.copy(padded); bodies.push(padded); at += padded.length; });
  return Buffer.concat([dir, ...bodies, Buffer.alloc(64)]);
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return (b) => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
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
  global.window = global; const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  const out = await esb.build({ stdin: { contents: "export * as Fx from '../../../../../shared/font-ts/fetcher'; export * as Src from '../../../../../shared/font-ts/source'; export * as Defs from '../../../../../shared/font-ts/sources'; export { familyNames } from '../fonts'; export { libassNames } from '../../../../../shared/font-ts/fontSet';", resolveDir: path.join(SRC, 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); const M = mod.exports;
  const D = Object.fromEntries(M.Defs.SOURCES.map((s) => [s.id, s]));

  // ---- the stub: answers in order; each request recorded (its address); past the answers, 404
  let answers = []; let asked = [];
  const answer = (u, max) => {
    asked.push(u); const a = answers.shift() ?? { s: 404 };
    const body = a.font ? makeFont(a.font, a) : a.zip ? makeZip([[`${a.zip.replace(/\s+/g, '')}/${a.zip.replace(/\s+/g, '')}-Regular.ttf`, makeFont(a.zip)], ['readme.txt', Buffer.from('made up')]]) : Buffer.from(a.j !== undefined ? JSON.stringify(a.j) : a.t ?? (a.s === 404 ? 'not here' : ''));
    return { status: a.s ?? 200, body, location: a.loc };
  };
  const net = {
    text: async (u) => { const r = answer(u); return { status: r.status, body: r.body.toString('utf8'), url: u, location: r.location }; },
    bytes: async (u, max) => { const r = answer(u); let b = new Uint8Array(r.body); if (max && b.length > max) b = b.subarray(0, max); return { status: r.status, bytes: b, url: u, location: r.location }; },
  };
  const fx = (def, fam) => M.Fx.fetchFrom(def, fam, net, { familyNames: M.familyNames, maxBytes: 40 << 20 });
  const has = (r, fam) => r.result === 'saved' && r.files.length > 0 && r.files.every((f) => M.libassNames(f.bytes).some((n) => n.toLowerCase() === fam.toLowerCase()));
  const onHosts = (def) => asked.every((u) => def.hosts.includes(new URL(u).host));

  // ---- each definition: [family, answers(H) — H(i): the definition's i-th host as an origin]
  const F = 'Zeta Made Up';
  const css = (H) => [{ t: `@font-face { font-family: '${F}'; src: url(${H(-1)}/s/zeta/v1/aaa-1.ttf) format('truetype'); }\n@font-face { font-family: '${F}'; font-weight: 700; src: url(${H(-1)}/s/zeta/v1/bbb-2.ttf) format('truetype'); }` }, { font: F }, { font: F, weight: 700 }];
  const gfm = () => [{ t: `name: "${F}"\nfonts {\n  name: "${F}"\n  style: "normal"\n  weight: 400\n  filename: "ZetaMadeUp-Regular.ttf"\n}\n` }, { font: F }];
  const gh = (fam, file) => [{ j: { files: [{ name: file }, { name: '/README.md' }] } }, { font: fam }];
  const page = (search, pg, file = { zip: F }) => [{ t: search }, { t: pg }, file];
  const FIX = {
    m01: [F, css], m02: [F, css], m03: [F, css], m04: [F, css], m05: [F, css],
    m06: [F, (H) => [{ t: `)]}'\n${JSON.stringify({ manifest: { fileRefs: [{ filename: 'static/ZetaMadeUp-Regular.ttf', url: `${H(1)}/s/zeta/v1/r.ttf` }, { filename: 'static/ZetaMadeUp-Bold.ttf', url: `${H(1)}/s/zeta/v1/b.ttf` }, { filename: 'ZetaMadeUp[wght].ttf', url: `${H(1)}/s/zeta/v1/v.ttf` }, { filename: 'OFL.txt', url: `${H(1)}/x.txt` }] } })}` }, { font: F }, { font: F, weight: 700 }]],
    m07: [F, (H) => [{ j: { family: F, variants: [{ id: 'regular', ttf: `${H(1)}/s/zeta/v1/r.ttf` }, { id: '300', ttf: `${H(1)}/s/zeta/v1/l.ttf` }] } }, { font: F }]],
    m08: [F, gfm], m09: [F, gfm], m10: [F, gfm], m11: [F, gfm], m12: [F, gfm], m13: [F, gfm],
    m14: ['Noto Sans Zetaic', () => [{ j: { zetaic: { families: { 'Noto Sans Zetaic': { files: { hinted: ['fonts/NotoSansZetaic/hinted/ttf/NotoSansZetaic-Regular.ttf'] } } } } } }, { font: 'Noto Sans Zetaic' }]],
    m15: ['Noto Sans Zetaic', () => [{ font: 'Noto Sans Zetaic' }, { s: 404 }]],
    m16: [F, (H) => [{ j: { family: F, distributable: true, files: { 'ZetaMadeUp-Regular.ttf': { axes: { wght: 400 }, flourl: `${H(1)}/fonts/x/ZetaMadeUp-Regular.ttf` }, 'ZetaMadeUp-Regular.woff2': { axes: { wght: 400 }, flourl: `${H(1)}/x.woff2` } } } }, { font: F }]],
    m17: [F, () => [{ j: { version: '1.0.0', files: [{ path: '/400Regular/ZetaMadeUp_400Regular.ttf' }, { path: '/index.js' }, { path: '/100Thin/ZetaMadeUp_100Thin.ttf' }] } }, { font: F }]],
    m18: [F, () => [{ j: { version: '1.0.0' } }, { j: { version: '1.0.0', files: [{ name: '/700Bold/ZetaMadeUp_700Bold.ttf' }] } }, { font: F, weight: 700 }]],
    m19: [F, () => [{ font: F }, { s: 404 }]],
    m20: [F, () => [{ j: { objects: [{ package: { name: 'zeta-made-up-extra' } }, { package: { name: 'zeta-made-up-font' } }] } }, { j: { package: 'zeta-made-up-font', version: '2.0.0', files: [{ path: '/dist/ZetaMadeUp-Regular.ttf' }, { path: '/dist/ZetaMadeUp-Regular.woff2' }, { path: '/dist/Farsi-Digits/ZetaMadeUp-FD.ttf' }] } }, { font: F }]],
    m21: [F, () => [{ j: { objects: [{ package: { name: '@zeta/made-up' } }] } }, { j: { version: '2.0.0' } }, { j: { files: [{ name: '/ttf/ZetaMadeUp-Regular.ttf' }] } }, { font: F }]],
    m22: [F, (H) => [{ j: { name: [F], url: `${H(1)}/zeta/zeta/releases/download/v1/ZetaMadeUp.zip` } }, { zip: F }]],
    m23: [F, (H) => [{ s: 404 }, { t: `name: ${F}\nresources:\n  zeta:\n    urls:\n    - ${H(1)}/s/zeta/v1/a.ttf\n` }, { font: F }]],
    m24: [F, (H) => [{ j: { url: [`${H(0)}/zeta/zeta/releases/download/v1/Zeta.zip#/dl.7z`] } }, { zip: F }]],
    m25: [F, () => [{ s: 404 }, { j: { ctan: { path: '/fonts/zeta-made-up-fonts' } } }, { zip: F }]],
    m26: [F, () => [{ s: 404 }, { j: { ctan: { path: '/fonts/zeta-made-up-fonts' } } }, { zip: F }]],
    m27: [F, () => [{ j: { versions: [{ version: '1.0-1' }] } }, { j: { content: [{ name: 'docs', type: 'directory' }, { name: 'fonts', type: 'directory' }] } }, { j: { content: [{ name: 'ttf', type: 'directory' }] } }, { j: { content: [{ name: 'ZetaMadeUp-Regular.ttf', type: 'file' }, { name: 'ZetaMadeUp-Thin.ttf', type: 'file' }] } }, { font: F }]],
    m28: [F, () => [{ t: '<td class="file">/usr/share/fonts/truetype/zeta/<span class="keyword">ZetaMadeUp</span>.ttf</td>\n<td>\n<a href="/sid/fonts-zeta">fonts-zeta</a>' }, { j: { versions: [{ version: '2.0' }] } }, { j: { content: [{ name: 'ZetaMadeUp.ttf', type: 'file' }] } }, { font: F }]],
    ...Object.fromEntries(['m29', 'm30', 'm31', 'm32'].map((id) => [id, [F, () => [{ j: { version: '1.0.0' } }, { j: { files: ['ttf/ZetaMadeUp-Regular.ttf', 'woff/ZetaMadeUp-Regular.woff'] } }, { font: F }]]])),
    m33: ['GG Zeta', (H) => [{ j: { 'GG Zeta': { url: { ttf: `${H(0)}/x/y/main/zeta.ttf` } } } }, { font: 'GG Zeta' }]],
    m34: ['Zeta Nerd Font', () => [{ j: { fonts: [{ patchedName: 'Zeta', folderName: 'Zeta', imagePreviewFont: 'Zeta Nerd Font' }] } }, { zip: 'Zeta Nerd Font' }]],
    m35: ['LXGW WenKai', () => [{ font: 'LXGW WenKai' }, { s: 404 }]],
    m36: [F, () => gh(F, '/fonts/ZetaMadeUp-Regular.ttf')], m37: [F, () => gh(F, '/dist/ZetaMadeUp.ttf')], m38: [F, () => gh(F, '/fonts/otf/ZetaMadeUp-Bold.otf')],
    m39: ['Estedad', () => gh('Estedad', '/fonts/Statics/ttf/Estedad-Regular.ttf')], m40: ['Homa', () => gh('Homa', '/ttf/homa.ttf')], m41: ['JetBrains Mono', () => gh('JetBrains Mono', '/fonts/ttf/JetBrainsMono-Regular.ttf')],
    m42: ['Source Serif 4', () => [{ font: 'Source Serif 4' }, { font: 'Source Serif 4', weight: 700 }]],
    m43: [F, () => [{ j: [{ id: 7, name: F, default_branch: 'main' }] }, { j: [{ type: 'blob', path: 'fonts/ZetaMadeUp-Regular.otf' }, { type: 'tree', path: 'fonts' }] }, { font: F }]],
    m44: [F, () => [{ j: [{ id: 8, name: F, default_branch: 'main' }] }, { j: [{ type: 'blob', path: 'TTF/ZetaMadeUp.ttf' }] }, { font: F }]],
    m45: [F, () => [{ j: { id: 9, default_branch: 'master' } }, { j: [{ type: 'blob', path: 'ZetaMadeUp.ttf' }] }, { font: F }]],
    m46: ['TeX Gyre Heros', (H) => [{ t: `<a href="${H(0)}/projects/e-foundry/tex-gyre/heros/tg_heros-otf-2_609-31_03_2026.zip">otf</a>` }, { zip: 'TeX Gyre Heros' }]],
    m47: ['FreeSans', () => [{ zip: 'FreeSans' }]],
    m48: [F, (H) => page('<a href="/font/zeta-made-up">Zeta</a>', `<a href="${H(2)}/download/data/2016/02/10/zeta/zeta.zip">get</a>`)],
    m49: [F, () => page('<a href="/fonts/someone/zeta-made-up">Zeta</a>', '<a href="/fonts/someone/zeta-made-up/download">get</a>')],
    m50: [F, (H) => page(`<a href="/font/123">${F}</a>`, `<a href="${H(2)}/zips/1/2/3/contents/files/Zeta Made Up.ttf">get</a>`, { font: F })],
    m51: [F, (H) => page(`<a href="${H(0)}/zeta-made-up-font-download.html">Zeta</a>`, `<button onclick="openUrl('/wp-content/fonts/x/Zeta.ttf')">get</button>`, { font: F })],
    m53: [F, (H) => page(`<a href="${H(0)}/zeta-made-up-regular/">Zeta</a>`, `<a href="${H(0)}/wp-content/uploads/2024/12/Zeta.zip">get</a>`)],
    m54: [F, (H) => page(`<a href="${H(0)}/zeta-made-up-font-free/">Zeta</a>`, `<a href="${H(1)}/download/Zeta-Font/">get</a>`)],
    m55: [F, () => page('<a href="/zeta-made-up-font/">Zeta</a>', '<a href="/wp-content/uploads/2023/05/Zeta.zip">get</a>')],
    m56: [F, (H) => page('<a href="/zeta-made-up-font/">Zeta</a>', `<a href="${H(1)}/2020/05/Zeta-Regular.zip">get</a>`)],
    m57: [F, () => [{ t: '<a href="/zeta-made-up-font-family/">Zeta</a>' }, { t: '<a href="/download/zeta/">dl</a>' }, { t: '<a href="/download/zeta/?wpdmdl=9&amp;ind=5&amp;refresh=ab1&amp;filename=zeta.zip">get</a>' }, { zip: F }]],
    m58: [F, (H) => [{ t: '<a href="/download/zeta-made-up-font.html">Zeta</a>' }, { t: '<a href="/dl/45-abc123/">get</a>' }, { s: 302, loc: `${H(2)}/24/10.6/zeta.zip` }, { zip: F }]],
    m59: [F, (H) => [{ t: '<a href="/display-fonts/zeta-made-up/">Zeta</a>' }, { t: '<a href="/download/9658/">get</a>' }, { s: 302, loc: `${H(2)}/zeta.zip?Signature=made-up` }, { zip: F }]],
    m60: [F, () => page('<a href="/fonts/zeta-made-up-font/">Zeta</a>', '<a href="/wp-content/uploads/fonts/Zeta.Made.Up.zip">get</a>')],
    m61: [F, () => page('<a href="/zeta-made-up-free-font/">Zeta</a>', '<a href="/download/Zeta-Free-Font.zip">get</a>')],
    m62: [F, () => page('<a href="/zeta-made-up-font/">Zeta</a>', '<a href="/download/?file=123">get</a>')],
    m63: [F, () => page('<a href="/fonts/view/Fancy/8684/Zeta_Made_Up">Zeta</a>', '<a href="/download/8684/Zeta_Made_Up/176C664BBEBEAFAAA470436EED6CC081">get</a>')],
    m64: [F, () => page('<a href="/release/zeta-made-up/">Zeta</a>', '<a href="/?dl_name=x/Zeta.zip">get</a>')],
    m65: [F, (H) => page(`<a href="${H(0)}/?download=zeta-made-up">Zeta</a>`, `<a href="${H(0)}/wp-content/uploads/2015/11/PS_Zeta.zip">get</a>`)],
    m66: [F, () => page('<a href="/font/search">x</a><a href="/font/zeta-made-up">Zeta</a>', '<a href="/font/download/zeta-made-up">get</a>')],
    m67: [F, () => page('<a href="/fonts/zeta-made-up-font/">Zeta</a>', '<a href="/download/zeta-made-up-font-585/">get</a>')],
    m68: [F, () => page('<a href="/zeta-made-up-font/">Zeta Made Up Font Free Download</a>', '<a href="/download/zeta-made-up-font/">get</a>')],
    m69: [F, () => [{ t: '<a href="/free-zeta-made-up-font/">Zeta</a>' }, { t: '<a href="/download/zeta-made-up-font/">dl</a>' }, { t: '<a href="/download/zeta-made-up-font/?wpdmdl=1&amp;ind=2&amp;refresh=ab12&amp;filename=Zeta.zip">get</a>' }, { zip: F }]],
    m70: [F, () => [{ t: '<a href="/zeta-made-up-font/">Zeta</a>' }, { t: '<a href="/download/zeta/">dl</a>' }, { t: '<a href="/download/zeta/?wpdmdl=9">get</a>' }, { zip: F }]],
    m71: [F, () => [{ t: '<a href="/zeta-made-up-font/">Zeta</a>' }, { t: '<a href="/download/zeta/">dl</a>' }, { t: '<a href="/download/zeta/?wpdmdl=9">get</a>' }, { zip: F }]],
    m73: [F, () => [{ t: '<a href="/font_ZetaMadeUp.htm">Zeta</a>' }, { t: '<a href="fonts/z/ZetaMadeUp.zip">get</a>' }, { zip: F }]],
    m75: [F, (H) => [{ t: `<a href="${H(1)}/zeta/zeta-made-up/releases/download/1.0/ZetaMadeUp-1.0.zip">get</a>` }, { zip: F }]],
    m76: ['Px437 Zeta', () => [{ t: '<a href="oldschool_pc_font_pack_v2.1_linux.zip">a</a><a href="oldschool_pc_font_pack_v2.2_linux.zip">b</a>' }, { zip: 'Px437 Zeta' }]],
    m77: [F, (H) => page(`<a href="${H(0)}/zeta-made-up-arabic-font-download.html">Zeta</a>`, `<a href="${H(0)}/wp-content/fonts/x/Zeta.ttf">get</a>`, { font: F })],
    m78: ['Nafees Zeta', () => [{ t: '<a href="../../../Downloads/x/Nafees_Zeta_VOLT.zip">v</a><a href="../../../Downloads/x/Nafees_Zeta_v1.0.zip">get</a>' }, { zip: 'Nafees Zeta' }]],
    m79: ['PakType Zeta', (H) => [{ t: `<item><link>${H(0)}/projects/paktype/files/PakType-Release-2026-01-01.zip/download</link></item>` }, { zip: 'PakType Zeta' }]],
    m80: ['Rabar Zeta', (H) => [{ t: '<h3 class="panel-title">Rabar Other</h3><a href="/font-info/11">i</a><h3 class="panel-title">Rabar Zeta</h3><a href="/font-info/12">i</a>' }, { t: `<a href="${H(0)}/download/12/0123456789abcdef0123456789abcdef">dl</a>` }, { t: `<meta http-equiv="refresh" content="3;url=${H(0)}/dl/tmp/55/rabar-zeta.ttf">` }, { font: 'Rabar Zeta' }]],
    m81: ['Unikurd Zeta', () => [{ zip: 'Unikurd Zeta' }]],
    m82: ['UKIJ Zeta', (H) => [{ t: `<a href="${H(1).replace('https:', 'http:')}/fonts/fonts/UKIJOther.ttf">UKIJ Other</a><a href="${H(1).replace('https:', 'http:')}/fonts/fonts/UKIJZta.ttf">UKIJ <br>Zeta</a>` }, { font: 'UKIJ Zeta' }]],
    m83: ['Zetamaru Made Up', () => [{ t: '<a href="zetamaru/">z</a><a href="other/">o</a>' }, { t: '<a href="../download/zetamaru_reg.zip">z</a><a href="../download/zetamaru_woff.zip">w</a>' }, { zip: 'Zetamaru Made Up' }]],
    m84: [F, () => [{ t: '<a href="font_zeta-made-up.php">z</a>' }, { t: '<a href="download/zeta_2020.zip">z</a>' }, { zip: F }]],
    m86: [F, (H) => [{ j: [{ link: `${H(0)}/zeta.html`, title: { rendered: `「${F}」` }, content: { rendered: `<a href="${H(0)}/wp-content/uploads/2020/01/zeta-ver2.zip">a</a><a href="${H(0)}/wp-content/uploads/2019/01/zeta-ver1.zip">b</a>` } }] }, { zip: F }]],
    m87: [F, (H) => [{ j: [{ link: `${H(0)}/zeta.html`, title: { rendered: `「${F}」のダウンロード` }, content: { rendered: `<a href="${H(0)}/wp-content/uploads/2021/05/zeta.zip">a</a>` } }] }, { zip: F }]],
    m88: [F, (H) => [{ j: [{ id: 1, link: `${H(0)}/?p=1`, title: { rendered: 'Japanese font x' }, content: { rendered: '<a href="./fontdata/zetamadeup.zip">a</a>' } }] }, { zip: F }]],
    m89: ['Azuki', () => [{ t: '<a href="Azuki.zip">a</a><a href="AzukiP.zip">p</a>' }, { zip: 'Azuki' }]],
    m90: ['TanukiMagic', (H) => [{ t: `<a href="${H(0)}/download/TanukiMagic_1_22.zip">a</a>` }, { zip: 'TanukiMagic' }]],
    m91: ['Keifont', () => [{ t: '<a href="fontdata-abc/k-font.zip">a</a>' }, { zip: 'Keifont' }]],
    m92: ['Honoka Mincho', () => [{ t: '<a href="honoka-maru-gothic-dl.html">m</a><a href="honoka-mincho-dl.html">a</a>' }, { t: '<a href="dl-font-abc/honoka-min2.zip">a</a>' }, { zip: 'Honoka Mincho' }]],
    m93: ['Koku Gothic', () => [{ t: '<a href="dl_abc/ki_kokugo.zip">a</a>' }, { zip: 'Koku Gothic' }]],
    m94: ['Misaki Gothic', () => [{ t: '<a href="arc/misaki/misaki_ttf_2021-05-05.zip">a</a>' }, { zip: 'Misaki Gothic' }]],
    m95: ['VL Gothic', () => [{ t: '<a href="releases/VLGothic-20200720.zip">a</a><a href="releases/VLGothic-20230918.zip">b</a>' }, { zip: 'VL Gothic' }]],
    m96: ['x12y16pxZeta', () => [{ t: '<a href="x12y16pxZeta.ttf">a</a>' }, { font: 'x12y16pxZeta' }]],
    m97: ['Nanum Zeta', (H) => [{ t: `<button data-url="${H(0)}/hangeul_static/webfont/zips/nanum-zeta.zip">a</button>` }, { zip: 'Nanum Zeta' }]],
    m98: ['IPAexGothic', (H) => [{ t: `<a href="${H(0)}/wp-content/ipafont/IPAexfont/ipaexm00401.zip">m</a><a href="${H(0)}/wp-content/ipafont/IPAexfont/ipaexg00401.zip">g</a>` }, { zip: 'IPAexGothic' }]],
    m99: ['Seoul Hangang', (H) => [{ t: `location.href = "${H(0)}/upload/seoul/font/seoul_font3.zip";` }, { zip: 'Seoul Hangang' }]],
    m100: ['KoPub Zeta', (H) => [{ t: `<a href="${H(0)}/wp-content/uploads/2026/04/KOPUBWORLD_TTF_FONTS2026.zip">a</a>` }, { zip: 'KoPub Zeta' }]],
    m101: ['Jeju Zeta', () => [{ t: '<a href="/download.htm?act=download&amp;seq=1&amp;no=2">a</a>' }, { zip: 'Jeju Zeta' }]],
    m102: ['Maplestory', (H) => [{ t: `<a href="${H(1)}/s2/Game/Maplestory/x/MaplestoryFont_TTF.zip">a</a>` }, { zip: 'Maplestory' }]],
    m104: [F, (H) => [{ t: '<a href="/about">a</a><a href="/zeta-made-up">z</a>' }, { t: '<a href="/rails/active_storage/blobs/redirect/abc==--0123abcd/zeta.zip">a</a>' }, { s: 302, loc: `${H(2)}/zeta.zip?X-Sig=made-up` }, { zip: F }]],
    m105: ['Zeta SIL', (H) => [{ t: `<a href="${H(0)}/downloads/r/zeta/Zeta-1.000.zip">a</a>` }, { zip: 'Zeta SIL' }]],
    m106: ['GFS Zeta', () => [{ t: '<div class="button download" for="GFS_Other.zip"></div>' }, { t: '<div class="button download" for="GFS_Zeta.zip"></div>' }, { zip: 'GFS Zeta' }]],
    m107: [F, () => [{ t: '<style>@font-face{font-family:x;src:url("/upls/fonts/zeta-made-up2.ttf")}</style>' }, { font: F }]],
    m108: [F, (H) => [{ j: { items: [{ slug: 'zeta-made-up', name: F, availability: { downloadable: true } }] } }, { s: 302, loc: `${H(1)}/fonts/x/original.ttf` }, { font: F }]],
    m109: [F, () => [{ t: `<base href="/"><a class="font-name" href="font/12/Zeta-Made-Up">${F}</a>` }, { t: '<a href="download/12">get</a>' }, { zip: F }]],
    m110: [F, () => [{ t: '<a href="/download/fonts/ZetaMadeUpANSI.ttf">a</a><a href="/download/fonts/ZetaMadeUp_20-04-07.ttf">b</a>' }, { font: F }]],
    m111: [F, () => [{ t: '<a href="/downloads/fonts/zeta/zetamadeup.zip">a</a>' }, { zip: F }]],
    m113: ['Garuda', () => [{ t: '<a href="ttf-tlwg-0.7.3.zip">a</a><a href="ttf-tlwg-0.7.4.zip">b</a><a href="otf-tlwg-0.7.4.zip">c</a>' }, { zip: 'Garuda' }]],
    m114: ['Zawgyi-One', () => [{ zip: 'Zawgyi-One' }]],
    m115: [F, (H) => page(`<a href="${H(0)}/zeta-made-up-font/">Zeta</a>`, `<a href="${H(1)}/wp-content/uploads/Zeta.zip">get</a>`)],
    m116: [F, (H) => [{ t: `<a href='${H(1)}/x/Other/archive/main.zip'>o</a><a href='${H(1)}/x/ZetaMadeUp/archive/main.zip'>z</a>` }, { zip: F }]],
    m117: ['FD Zeta', () => [{ t: '<a href="downloads/FD_allthefonts.zip">a</a><a href="downloads/FD_Zeta.zip">b</a>' }, { zip: 'FD Zeta' }]],
    m118: ['Luciole', () => [{ zip: 'Luciole' }]],
    m119: ['Unifont Upper', () => [{ t: '<a href="/pub/unifont/unifont-18.0.02/font-builds/unifont-18.0.02.otf">a</a><a href="/pub/unifont/unifont-18.0.02/font-builds/unifont_upper-18.0.02.otf">b</a>' }, { font: 'Unifont Upper' }]],
    m120: ['Everson Mono', () => [{ zip: 'Everson Mono' }]],
  };
  // (The makers' repositories: fixed tables, all of one shape — a family asked, its faces at once.)
  const tables = M.Defs.SOURCES.filter((d) => d.table); for (const d of tables) FIX[d.id] = [d.sample, () => Array.from({ length: d.direct(d.sample).files.length }, () => ({ font: d.sample }))];
  const added = M.Defs.SOURCES.filter((d) => /^m\d+$/.test(d.id));
  ok(`${added.length} sources added (${M.Defs.SOURCES.length} in all), each with its own test here`, added.length >= 100 && added.every((d) => FIX[d.id]), added.filter((d) => !FIX[d.id]).map((d) => d.id));
  for (const d of added) {
    const fx0 = FIX[d.id]; if (!fx0) continue; const [fam, mk] = fx0;
    const H = (i) => `https://${d.hosts[i < 0 ? d.hosts.length + i : i]}`;
    answers = mk(H); const n = answers.length; asked = [];
    let r; try { r = await fx(d, fam); } catch (e) { r = { result: 'threw ' + e.message }; }
    ok(`${d.id} (${d.kind || 'page'}): ${fam} — a verified font in ${asked.length} requests, all on its own hosts`, has(r, fam) && onHosts(d) && asked.length <= n + 1, { r: r.result, why: r.why, asked, left: answers.length });
  }

  // ---- the CSS API's family without italics: asked again by its name alone
  answers = [{ s: 400 }, ...FIX.m01[1]((i) => `https://${D.m01.hosts[i < 0 ? D.m01.hosts.length + i : i]}`)]; asked = [];
  let r = await fx(D.m01, F); ok('a 400 for the styles asked: asked again by the name alone, then its files', has(r, F) && /css2\?family=Zeta\+Made\+Up$/.test(asked[1]), asked);
  // ---- a source whose answer names another family takes nothing
  answers = [{ j: { family: 'Zeta Made Up Pro', variants: [{ id: 'regular', ttf: `https://${D.m07.hosts[1]}/s/z/v1/a.ttf` }] } }]; asked = [];
  r = await fx(D.m07, F); ok('an index naming another family («… Pro»): nothing downloaded', r.result === 'notFound' && asked.length === 1, asked);
  // ---- a page site's search with only similar names
  answers = [{ t: '<a href="/font/zeta-made-up-pro">Zeta Made Up Pro</a><a href="/font/zeta-made">Zeta Made</a>' }]; asked = [];
  r = await fx(D.m48, F); ok('a page source with only similar names: not taken, one request', r.result === 'notFound' && asked.length === 1, asked);
  // ---- a file guessed by name that is not there: «not found», not a failure
  answers = [{ s: 404 }, { s: 404 }]; asked = []; r = await fx(D.m19, F); ok('a guessed file that is not there (404): «notFound», not «failed»', r.result === 'notFound', r);

  // ---- a family never fetched: no source asked
  let none = true; for (const d of M.Defs.SOURCES) { answers = []; asked = []; const x = await fx(d, 'Amiri'); if (asked.length || x.result === 'saved') { none = false; console.log('  asked:', d.id, asked); } }
  ok('a family never fetched: not one of the sources asked', none);
  // ---- names of their own: a made-up name asks nothing of a source of fixed names or prefixes
  const fixed = ['m14', 'm15', 'm33', 'm34', 'm35', 'm39', 'm40', 'm41', 'm42', 'm46', 'm47', 'm76', 'm78', 'm79', 'm80', 'm81', 'm82', 'm89', 'm90', 'm91', 'm92', 'm93', 'm94', 'm95', 'm96', 'm97', 'm98', 'm99', 'm100', 'm101', 'm102', 'm106', 'm113', 'm114', 'm118', 'm119', 'm120'];
  let quiet = []; for (const id of fixed) { answers = []; asked = []; await fx(D[id], 'Quux Made Up'); if (asked.length) quiet.push(id); }
  ok(`${fixed.length} sources of fixed names or prefixes: a made-up name asks none of them`, !quiet.length, quiet);
  // ---- the makers' repositories: only the families they hold, every address on the one host at one commit, the weight asked
  quiet = []; for (const d of tables) { answers = []; asked = []; await fx(d, 'Quux Made Up'); if (asked.length) quiet.push(d.id); }
  ok(`${tables.length} repositories: a made-up name asks none of them`, tables.length === 50 && !quiet.length, quiet);
  const odd = tables.flatMap((d) => d.direct(d.sample).files).filter((f) => !/^\/[\w.-]+\/[\w.-]+\/[0-9a-f]{40}\/[^?#]+\.(ttf|otf)$/.test(f)); ok('…every address a font file at a fixed commit', !odd.length, odd.slice(0, 4));
  const plexes = tables.find((d) => d.direct('IBM Plex Sans')); const at = (n) => plexes.direct(n).files.map((f) => f.split('-').pop().replace(/\.\w+$/, '')).join();
  ok('…a plain name: upright and bold with their slanted faces; a weight named: that one', at('IBM Plex Sans') === 'Regular,Bold,Italic,BoldItalic' && at('IBM Plex Sans SemiBold') === 'SemiBold,SemiBoldItalic', [at('IBM Plex Sans'), at('IBM Plex Sans SemiBold')]);
  // (A plain name never brings a slanted or a bold face as its first — a table once left out the regular one —, and no two files claim one place.)
  const first = tables.flatMap((d) => d.direct(d.sample).files.slice(0, 1).map((f) => decodeURIComponent(f.split('/').pop()))).concat(['Red Hat Text', 'Red Hat Display', 'iA Writer Quattro S', 'CPMono_v07', 'OpenDyslexic'].map((n) => tables.map((d) => d.direct(n)).find(Boolean).files[0].split('/').pop()));
  ok('…the first face of a plain name is an upright, regular one', !first.some((f) => /ital|obliq|bold|black|light|thin/i.test(f)), first.filter((f) => /ital|obliq|bold|black|light|thin/i.test(f)));
  // ---- every source's sample (the settings' test) asks it something — a test that asks nothing would say «answers»
  const mute = M.Defs.SOURCES.filter((d) => d.kind === 'index' && !d.direct?.(d.sample || '') && d.first(d.sample || '') === null).map((d) => d.id);
  ok('every source has a sample family that it is asked for', M.Defs.SOURCES.every((d) => d.sample) && !mute.length, { mute, none: M.Defs.SOURCES.filter((d) => !d.sample).map((d) => d.id) });
  // ---- a name in another script asks no source that searches by Latin names only
  const latinOnly = ['m01', 'm06', 'm17', 'm20', 'm22', 'm27', 'm69', 'm83'];
  quiet = []; for (const id of latinOnly) { answers = []; asked = []; await fx(D[id], 'ゼータ'); if (asked.length) quiet.push(id); }
  ok('a name in Japanese letters asks none of the sources that search by Latin names', !quiet.length, quiet);

  // ---- the settings' test: first answers only, never a whole font
  answers = [{ j: { family: 'Cairo', variants: [{ id: 'regular', ttf: `https://${D.m07.hosts[1]}/x.ttf` }] } }]; asked = [];
  let p = await M.Fx.probe(D.m07, 'Cairo', net); ok('test of an index: «found», one request, no file', p === 'found' && asked.length === 1, [p, asked]);
  answers = [{ t: '<a href="/font/lobster">Lobster</a>' }]; asked = []; p = await M.Fx.probe(D.m48, 'Lobster', net); ok('test of a page source: «found» from its search page alone', p === 'found' && asked.length === 1, [p, asked]);
  answers = [{ s: 403, t: 'Just a moment...' }]; asked = []; p = await M.Fx.probe(D.m49, 'Lobster', net); ok('test met by a check page: «challenge», nothing else asked', p === 'challenge' && asked.length === 1, [p, asked]);
  answers = [{ font: 'Luciole' }]; asked = []; p = await M.Fx.probe(D.m118, 'Luciole', net); ok('test of a fixed file: its first bytes only', p === 'found' && asked.length === 1, [p, asked]);
  const throwing = { text: async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED offline'); }, bytes: async () => { throw new Error('offline'); } };
  p = await M.Fx.probe(D.m07, 'Cairo', throwing); ok('test offline: «offline»', p === 'offline', p);

  console.log(`\nfontnetmore: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
