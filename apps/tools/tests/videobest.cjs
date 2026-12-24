// node tests/videobest.cjs: «Best» is the tallest picture this device plays, and the size shown is the size fetched.
// tests/data/video-formats.json holds made-up pages and what yt-dlp itself (2026.12.12, its own sorter and selector, run
// without a network) took from each for the `-f` and `-S` the app writes: src/downloads/formatPick.ts must name the same
// streams — a sheet that shows one file and fetches another is the fault this guards against. No yt-dlp, no network here.
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const load = (f) => { const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error' }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports; };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const P = load('src/downloads/formatPick.ts'); const V = load('src/downloads/videoArgs.ts'); const Y = load('src/video/ytdlp.ts');
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'video-formats.json'), 'utf8'));
const page = (k) => Y.normalise({ id: 'x', title: 'T', webpage_url: 'https://x.test/v', formats: FX.pages[k].formats, _format_sort_fields: FX.pages[k].site });
const names = (g) => (g ? [g.video?.id, g.audio?.id].filter(Boolean).join('+') : null);
// 1. The app's answer is yt-dlp's, page by page.
let same = 0; const other = [];
for (const [k, said] of Object.entries(FX.said)) {
  const w = k.split(' '); const i = page(w[0]); const got = w[1] === 'audio' ? P.pickAudio(i.streams, w[2], i.sortBy)?.id ?? null : names(P.pickVideo(i.streams, P.videoPlan({ height: Number(w[2]), container: w[3], codec: w[4] === 'small' ? 'small' : 'compat', fps60: w[3] !== 'webm' && w[4] !== 'least', hdr: w[4] === 'hdr', least: w[4] === 'least' }, FX.devices[w[1]]), i.sortBy));
  if (got === said) same++; else other.push([k, got, said]);
}
ok(`what the app says it fetches is what yt-dlp takes (${same} choices over ${Object.keys(FX.pages).length} pages)`, same > 150 && !other.length, other.slice(0, 5));
// 2. «Best».
const best = (k, d, more = {}) => { const i = page(k); return P.pickVideo(i.streams, P.videoPlan({ height: 0, container: 'mp4', codec: 'compat', fps60: true, ...more }, FX.devices[d]), i.sortBy); };
ok('«Best» sorts by the picture\'s size first (the codec came first: a 4K page gave 1080p)', V.buildVideoArgs(V.normaliseOptions({}), {}).args[3].startsWith('res,'), V.buildVideoArgs(V.normaliseOptions({}), {}).args);
ok('a computer: 4K of an 8K page', best('long', 'computer').height === 2160, best('long', 'computer'));
ok('a phone with a 4K VP9 decoder and none for AV1: 4K, in VP9', best('long', 'phone').video.v === 'vp9' && best('long', 'phone').height === 2160);
ok('a phone whose decoders end at 1080p: 1080p', best('long', 'oldPhone').height === 1080); ok('a new phone with an 8K AV1 decoder: 8K', best('long', 'newPhone').height === 4320);
ok('a phone that plays HEVC in 4K but VP9 only to 1440p, on a page without HEVC: 1440p, not a 4K it cannot show', best('long', 'odd').height === 1440, best('long', 'odd'));
ok('a page with AV1 alone on a phone without it: the 1080p one', best('phoneOnlyAv1', 'phone').height === 1080);
ok('an upright video is counted by its short side (1080 × 1920 is 1080p)', best('upright', 'oldPhone').height === 1080 && page('upright').choices.map((c) => c.height).join() === '1440,1080,720,360', page('upright').choices.map((c) => c.label));
// 3. The size shown.
const sz = (id) => FX.pages.long.formats.find((f) => f.format_id === id).filesize;
ok('the size of «Best» is that of the streams fetched, sound included', best('long', 'phone').size === sz('315') + sz('140'), best('long', 'phone').size);
const p1080 = P.pickVideo(page('long').streams, P.videoPlan({ height: 1080, container: 'mp4', codec: 'compat', fps60: true }, FX.devices.phone), page('long').sortBy);
ok('«1080p, plays everywhere» is H.264, with its own size', /^avc1/.test(p1080.video.v) && p1080.height === 1080 && p1080.size === sz('299') + sz('140'), p1080);
ok('a height that is not a usual one is kept (a film\'s 804 lines fell back to «Best»)', V.buildVideoArgs(V.normaliseOptions({ height: 804 }), {}).args[3].startsWith('res:804,'), V.normaliseOptions({ height: 804 }).height);
ok('every `-f` the app writes for a device passes its own vetting', Object.values(FX.devices).every((d) => V.vetArgs(V.buildVideoArgs(V.normaliseOptions({}), { device: d }).args)));
// 4. What the page's streams are read into.
ok('protected streams are not offered', Y.normalise({ id: 'x', formats: [{ format_id: 'a', url: 'x', vcodec: 'avc1', acodec: 'mp4a', height: 720, width: 1280, has_drm: true }] }).choices.length === 0);
{ const l = Y.normalise({ _type: 'playlist', title: 'Post', webpage_url: 'https://x.test/post', entries: [1, 2].map((n) => ({ id: `m${n}`, title: `M${n}`, url: `https://cdn.test/${n}.mp4?passing`, webpage_url: 'https://x.test/post', formats: [{ format_id: '1', url: 'x' }] })) });
  ok('several videos in one post: each is the post\'s address and its place in it, not the file\'s passing address', l.entries.every((e, i) => e.url === 'https://x.test/post' && e.item === i + 1), l.entries);
  const a = V.buildVideoArgs(V.normaliseOptions({}), { item: 2 }).args; ok('…and its download takes that one alone', a.join(' ').includes('--yes-playlist --playlist-items 2') && !a.includes('--no-playlist'), a); }
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
