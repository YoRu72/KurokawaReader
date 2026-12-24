// node tests/trailerplan.cjs: a trailer played in the app, the pure part (src/video/trailerPlan.ts): the size by the
// connection, yt-dlp's arguments (joined with ffmpeg; one progressive MP4 without, or after joining failed) — which the
// page's and the computer's own vetting accept —, the id checked, and which kept trailers are let go.
const esbuild = require('esbuild'); const path = require('node:path'); const Module = require('node:module'); const fs = require('node:fs'); const os = require('node:os');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const load = (f) => { const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports = {}); return m.exports; };
const P = load('src/video/trailerPlan.ts'); const V = load('src/downloads/videoArgs.ts');

// the size
ok('no connection facts: 720p', P.qualityHint(undefined) === '720p' && P.qualityHint(null) === '720p');
ok('data saver: 360p', P.qualityHint({ saveData: true, downlink: 50 }) === '360p');
ok('3G or slower: 360p', ['slow-2g', '2g', '3g'].every((e) => P.qualityHint({ effectiveType: e }) === '360p'));
ok('under 5 Mbit/s: 360p; 4G at 10: 720p', P.qualityHint({ downlink: 4.9 }) === '360p' && P.qualityHint({ effectiveType: '4g', downlink: 10 }) === '720p');

// the id
ok('a YouTube id is kept', P.trailerId('dQw4w9WgXcQ') === 'dQw4w9WgXcQ' && P.trailerId('ab-cd_ef') === 'ab-cd_ef');
ok('anything else is refused', [null, 3, '', 'abc', 'x/../y', 'a b c d e', '--exec x', 'a'.repeat(21), 'https://youtu.be/x'].every((x) => P.trailerId(x) === null));
ok('the page address', P.trailerUrl('abcdefghijk') === 'https://www.youtube.com/watch?v=abcdefghijk');

// the arguments
const J = (a) => JSON.stringify(a); const val = (a, f) => a[a.indexOf(f) + 1];
const m720 = P.trailerArgs('720p', { merged: true, outName: 'trailer-abcdefghijk-720p', fragments: 4 });
ok('joined 720p: best picture up to 720, H.264 + AAC, 30 fps, MP4', val(m720, '-f') === 'bv*+ba/b' && val(m720, '-S') === 'res:720,fps:30,hdr:SDR,vcodec:h264,acodec:m4a' && val(m720, '--merge-output-format') === 'mp4', m720);
ok('…named trailer-<id>-<size>, one video, no cover, tags or chapters', val(m720, '-o') === 'trailer-abcdefghijk-720p.%(ext)s' && m720.includes('--no-playlist') && !m720.some((a) => /embed|write|sponsor/.test(a)), m720);
const m360 = P.trailerArgs('360p', { merged: true, outName: 'trailer-abcdefghijk-360p' });
ok('joined 360p: up to 360', val(m360, '-S').startsWith('res:360,'), m360);
const p720 = P.trailerArgs('720p', { merged: false, outName: 'trailer-abcdefghijk-720p' });
ok('progressive 720p: 22, then 18, then the best single MP4 up to 720; nothing to join or remux', val(p720, '-f') === P.PROGRESSIVE['720p'] && !p720.includes('-S') && !p720.includes('--merge-output-format') && !p720.includes('--remux-video'), p720);
const p360 = P.trailerArgs('360p', { merged: false, outName: 'trailer-abcdefghijk-360p' });
ok('progressive 360p: 18 first', val(p360, '-f').startsWith('18/') && val(p360, '-o') === 'trailer-abcdefghijk-360p.%(ext)s', p360);
// the size chosen in Settings (Trailer size)
ok('Settings: auto or unknown follows the connection; a size chosen is kept', P.resolveQuality('auto', { saveData: true }) === '360p' && P.resolveQuality(undefined, null) === '720p' && P.resolveQuality('x', { downlink: 1 }) === '360p' && ['360p', '720p', '1080p', 'best'].every((q) => P.resolveQuality(q, { saveData: true }) === q));
const m1080 = P.trailerArgs('1080p', { merged: true, outName: 'trailer-abcdefghijk-1080p' }); const mBest = P.trailerArgs('best', { merged: true, outName: 'trailer-abcdefghijk-best' });
ok('joined 1080p: up to 1080; best: 1080 too (a 4K trailer is hundreds of megabytes before it starts)', /^res:1080,/.test(val(m1080, '-S')) && /^res:1080,/.test(val(mBest, '-S')) && val(mBest, '--merge-output-format') === 'mp4', { m1080, mBest });
const p1080 = P.trailerArgs('1080p', { merged: false, outName: 'trailer-abcdefghijk-1080p' }); const pBest = P.trailerArgs('best', { merged: false, outName: 'trailer-abcdefghijk-best' });
ok('without joining: the best single MP4 up to that size, 18 last', val(p1080, '-f') === P.PROGRESSIVE['1080p'] && val(pBest, '-f') === P.PROGRESSIVE.best && !p1080.includes('-S') && !pBest.includes('-S'), { p1080, pBest });
const all = [m720, m360, p720, p360, m1080, mBest, p1080, pBest];
ok('every list passes the page\'s vetting', all.every((a) => J(V.vetArgs(a)) === J(a)), all.filter((a) => J(V.vetArgs(a)) !== J(a)));
{ const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kttr-')); const l = Module._load; Module._load = function (req, ...rest) { if (req === 'electron') return { app: { getPath: () => tmp }, net: { fetch: async () => { throw new Error('offline'); } } }; return l.call(this, req, ...rest); };
  const Y = require(path.join(__dirname, '..', 'desktop', 'ytdlp.cjs')); Module._load = l;
  ok('…and the computer\'s own', all.every((a) => { const v = Y.vetArgs(a); return Array.isArray(v) && v.length === a.length; }));
  fs.rmSync(tmp, { recursive: true, force: true }); }
// (Android's KtVideo.java keeps the same allow-list: every flag written is in it.)
{ const java = fs.readFileSync(path.join(__dirname, '..', 'native', 'android', 'KtVideo.java'), 'utf8'); const flags = [...new Set(all.flat().filter((a) => a.startsWith('-')))];
  ok('every flag is in the phone\'s allow-list too', flags.every((f) => java.includes(`"${f}"`)), flags.filter((f) => !java.includes(`"${f}"`))); }

// the kept ones
const now = Date.UTC(2026, 11, 16); const D = 864e5;
const kept = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`id${i}:720p`, { task: `t${i}`, at: now - i * 3600e3 }]));
kept['old:360p'] = { task: 'tOld', at: now - 15 * D }; kept['gone:720p'] = { task: 'tGone', at: now };
const live = new Set([...Object.values(kept).map((v) => v.task)].filter((x) => x !== 'tGone'));
const sw = P.sweepKept(kept, now, live);
ok('the eight played last stay', J(Object.keys(sw.keep).sort()) === J(Array.from({ length: 8 }, (_, i) => `id${i}:720p`).sort()), Object.keys(sw.keep));
ok('the older ones and one over two weeks go (their downloads removed)', J(sw.drop.sort()) === J(['t8', 't9', 'tOld'].sort()), sw.drop);
ok('one gone from the list is only forgotten', !sw.drop.includes('tGone') && !('gone:720p' in sw.keep));
ok('nothing kept: nothing to do', J(P.sweepKept({}, now, new Set())) === J({ keep: {}, drop: [] }));
ok('a broken entry is forgotten', J(P.sweepKept({ x: null, y: { task: 3 } }, now, new Set(['3']))) === J({ keep: {}, drop: [] }));
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
