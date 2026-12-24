// node tests/videonames.cjs: a video's file name always fits. A phone's disks take 255 BYTES for one name; Arabic takes two
// and Japanese three bytes a letter, and yt-dlp adds «.f616.webm.part-Frag120.part» while it works. Every name the app
// writes — the presets, a list's folder, split chapters, a caller's own name, the reader's own pattern — is worked out here
// as yt-dlp fills it in (its «.NB» cuts by bytes), with the longest texts a page can have. (src/downloads/videoNames.ts.)
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const out = esbuild.buildSync({ stdin: { contents: "export * from './src/downloads/videoArgs'; export * from './src/downloads/videoNames';", resolveDir: path.join(__dirname, '..'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports = {}); const V = m.exports;
const bytes = (s) => Buffer.byteLength(s); const cut = (s, n) => { let o = ''; for (const ch of s) { if (bytes(o + ch) > n) break; o += ch; } return o; };
/** yt-dlp's evaluate_outtmpl for the forms the app writes: %(field)s, %(field).NB, %(field.:N).MB, numbers. */
const fill = (tpl, info) => tpl.replace(/%%|%\((\w+)(?:\.:(\d+))?(?:[>|][^()]*)?\)0?(\d*)(?:\.(\d+))?([sdBlqSUjh])/g, (all, k, slice, w, prec, conv) => {
  if (all === '%%') return '%'; if (conv === 'd') return String(info[k] ?? 0).padStart(Number(w || 0), '0'); let v = String(info[k] ?? 'NA'); if (slice) v = [...v].slice(0, Number(slice)).join(''); return prec === undefined ? v : conv === 'B' ? cut(v, Number(prec)) : [...v].slice(0, Number(prec)).join(''); });
const LONG = { ar: 'مراجعة شاملة لأجمل المدن في العالم ', ja: '世界で最も美しい都市を巡る旅の完全な記録と解説、', en: 'The complete guide to every city in the world, part one of many. ' };
const info = (l) => { const t = LONG[l].repeat(30); return { title: t, uploader: t, channel: t, id: 'x'.repeat(120), playlist_title: t, playlist_index: 7, section_title: t, section_number: 3, ext: 'mp4', upload_date: '20260101', tags: t, fulltitle: t }; };
const ENDING = '.f616-drc.webm.part-Frag1203.part'; const names = (o, ctx = {}) => { const a = V.buildVideoArgs(V.normaliseOptions(o), ctx).args; return a.flatMap((x, i) => (a[i - 1] === '-o' ? [x.replace(/^(chapter|thumbnail):/, '').replace(/\.%\(ext\)s$/, '')] : [])); };
const worst = (o, ctx) => Math.max(...Object.keys(LONG).flatMap((l) => names(o, ctx).flatMap((n) => fill(n, info(l)).split('/').map((p) => bytes(p) + bytes(ENDING)))));
for (const [n, o, ctx] of [['title', {}], ['uploader and title', { name: 'uploader' }], ['numbered in a list', { name: 'uploader' }, { playlistIndex: 12 }], ['a list\'s folder', { name: 'playlist' }, { playlistIndex: 3, playlistTitle: LONG.ar.repeat(20) }], ['the list in one job', { name: 'playlist', playlist: 'all' }],
  ['split chapters', { chapters: 'split' }], ['split chapters, numbered', { chapters: 'split', name: 'uploader' }, { playlistIndex: 12 }], ['a cover beside it', { thumbFile: true }], ['a name given by the caller', {}, { extras: { outName: LONG.ja.repeat(20) } }], ['…with split chapters', { chapters: 'split' }, { extras: { outName: LONG.ar.repeat(20) } }],
  ['own pattern', { name: 'custom', custom: '%(title)s' }], ['own pattern, many fields', { name: 'custom', custom: '%(uploader)s %(channel)s %(title)s %(fulltitle)s %(playlist_title)s %(id)s %(upload_date>%Y-%m-%d)s' }], ['own pattern with a limit in letters', { name: 'custom', custom: '%(title).120s — %(uploader).80s' }], ['own pattern, a list of tags', { name: 'custom', custom: '%(title)s %(tags)l' }], ['own pattern, long plain text', { name: 'custom', custom: `${LONG.ar.repeat(3).trim()} %(title)s` }], ['own pattern, plain text alone', { name: 'custom', custom: LONG.ar.repeat(4).slice(0, 148).trim() }]]) {
  const w = worst(o, ctx); ok(`${n}: at most 255 bytes with the longest ending (${w})`, w <= 255, names(o, ctx));
}
const one = (o, ctx) => names(o, ctx)[0];
ok('a short title is not touched', fill(one({}), { title: 'A walk in Kyoto', id: 'dQw4w9WgXcQ' }) === 'A walk in Kyoto [dQw4w9WgXcQ]', fill(one({}), { title: 'A walk in Kyoto', id: 'dQw4w9WgXcQ' }));
ok('the id stays, whole, behind a cut title (two videos with one title are two files)', / \[dQw4w9WgXcQ\]$/.test(fill(one({}), { ...info('ja'), id: 'dQw4w9WgXcQ' })));
ok('a title of 80 Arabic letters stays whole', fill(one({}), { title: LONG.ar.repeat(3).slice(0, 80), id: 'a' }).startsWith(LONG.ar.repeat(3).slice(0, 80)));
ok('a limit in letters that fits is left as it was written', one({ name: 'custom', custom: '%(title).30s (%(upload_date>%Y)s)' }) === '%(title).30s (%(upload_date>%Y)s)', one({ name: 'custom', custom: '%(title).30s (%(upload_date>%Y)s)' }));
ok('…one that does not keeps its letters and gets a limit in bytes too', /^%\(title\.:80\)\.\d+B$/.test(one({ name: 'custom', custom: '%(title).80s' })), one({ name: 'custom', custom: '%(title).80s' }));
ok('a «%» in a list\'s title stays one, and is never cut in half', !/(^|[^%])%($|[^%(])/.test(one({ name: 'playlist' }, { playlistIndex: 1, playlistTitle: '100% '.repeat(60) }).replace(/%\([^)]*\)[^ ]*[sdB]/g, '')), one({ name: 'playlist' }, { playlistIndex: 1, playlistTitle: '100% '.repeat(60) }));
ok('a cut leaves no space or full stop at the end of a folder (Windows drops them)', !/[ .]\//.test(one({ name: 'playlist' }, { playlistIndex: 1, playlistTitle: 'a. '.repeat(100) })));
{ const room = 259 - 40 - 1 - 90; const n = fill(one({ name: 'playlist' }, { playlistIndex: 3, playlistTitle: LONG.en.repeat(9), room }), info('en')); ok('Windows, a deep folder: folder, name and endings stay within its 260 letters', 90 + 1 + n.length + ENDING.length <= 259, [n.length, room]); }
ok('every name passes the shells\' vetting', V.vetArgs(V.buildVideoArgs(V.normaliseOptions({ name: 'custom', custom: '%(title).80s %(uploader)s', chapters: 'split' }), { playlistIndex: 2 }).args) !== null);
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
