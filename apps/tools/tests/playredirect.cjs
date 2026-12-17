// node tests/playredirect.cjs: an add-on link that only redirects to the file (src/streams/playRedirect.ts) followed once
// before the player gets it — only the measured add-on hosts, only a 206 of a real video with a size, no cookie, still
// https —, and every other answer leaves the add-on's own link. And the stream seek previews' pure rules
// (src/player/streamFrames.ts): the ffmpeg arguments of one frame, what is made next, the nearest made picture; and a
// stream's frames made on demand through a stand-in ffmpeg route. No browser, no real site.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); } };
const src = path.join(__dirname, '..', 'src');
const entry = `export * from ${JSON.stringify(path.join(src, 'streams/playRedirect'))}; export * from ${JSON.stringify(path.join(src, 'player/streamFrames'))};`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.otf': 'empty', '.css': 'empty', '.png': 'empty', '.wasm': 'empty', '.svg': 'text' } });
const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = globalThis; globalThis.navigator ??= {}; globalThis.document = { documentElement: { classList: { contains: () => false } } };
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const R = m.exports;

(async () => {
  /* ---------- the redirect ---------- */
  ok('debridio and MediaFusion links are candidates', R.redirectCandidate('https://addon.debridio.com/x/play') && R.redirectCandidate('https://mediafusion.elfhosted.com/stream/abc'));
  for (const u of ['http://addon.debridio.com/play', 'https://addon.debridio.com.example.org/play', 'https://addon.debridio.com:8443/play', 'https://user:pw@addon.debridio.com/play', 'https://cdn.example.org/file.mkv', 'not a url'])
    ok(`not a candidate: ${u}`, !R.redirectCandidate(u));
  const asked = 'https://addon.debridio.com/fixture/play';
  const good = { status: 206, url: 'https://files.example.net/f/Made.Up.Show.S01E01.mkv?sig=1', headers: { 'content-type': 'video/x-matroska', 'content-range': 'bytes 0-0/104857600' } };
  ok('a 206 of a video with a size: the file\'s address', R.fileFromAnswer(asked, good) === good.url);
  ok('header names in any case', R.fileFromAnswer(asked, { ...good, headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': 'bytes 0-0/9' } }) === good.url);
  const bad = [
    ['no redirect', { ...good, url: asked }], ['a 200', { ...good, status: 200 }], ['a 403', { ...good, status: 403 }],
    ['a page', { ...good, headers: { ...good.headers, 'content-type': 'text/html' } }], ['another range', { ...good, headers: { ...good.headers, 'content-range': 'bytes 1-1/1000' } }],
    ['no size', { ...good, headers: { ...good.headers, 'content-range': 'bytes 0-0/0' } }], ['a cookie', { ...good, headers: { ...good.headers, 'set-cookie': 'a=1' } }],
    ['down to http', { ...good, url: 'http://files.example.net/f.mkv' }], ['a user in it', { ...good, url: 'https://u:p@files.example.net/f.mkv' }],
  ];
  for (const [n, r] of bad) ok(`kept the add-on's link: ${n}`, R.fileFromAnswer(asked, r) === null);
  const calls = []; window.kurokawaTools = { http: async (o) => { calls.push(o); return good; } };
  ok('resolved through the app\'s request: one byte, as a player', (await R.resolvePlayRedirect(asked)) === good.url && calls.length === 1 && calls[0].headers.Range === 'bytes=0-0' && calls[0].headers['User-Agent'] === R.PLAYER_UA && calls[0].maxBytes === 1 && calls[0].timeoutMs === 2500, calls[0]);
  ok('a link with its own headers: left alone, nothing asked', (await R.resolvePlayRedirect(asked, { Authorization: 'x' })) === asked && calls.length === 1);
  ok('another host: left alone, nothing asked', (await R.resolvePlayRedirect('https://cdn.example.org/a.mkv')) === 'https://cdn.example.org/a.mkv' && calls.length === 1);
  window.kurokawaTools = { http: async () => { throw new Error('timeout'); } };
  ok('a failed ask: the add-on\'s link', (await R.resolvePlayRedirect(asked)) === asked);

  /* ---------- stream seek previews ---------- */
  const a = R.frameArgs('https://cdn.example.org/v.mkv', 120, '/tmp/o.jpg', { Referer: 'https://x.example/' });
  ok('one frame: the seek before the input, a network time-out, 160 px', a.indexOf('-ss') < a.indexOf('-i') && a[a.indexOf('-ss') + 1] === '120' && a.includes('-rw_timeout') && a[a.indexOf('-frames:v') + 1] === '1' && a.join(' ').includes('scale=160:-2') && a[a.length - 1] === '/tmp/o.jpg', a);
  ok('the link\'s headers handed to ffmpeg', a[a.indexOf('-headers') + 1] === 'Referer: https://x.example/\r\n' && a.indexOf('-headers') < a.indexOf('-i'));
  ok('no headers: none given', !R.frameArgs('https://x/v', 0, 'o').includes('-headers'));
  ok('HDR: tone-mapped', R.frameArgs('https://x/v', 0, 'o', undefined, true).join(' ').includes('tonemap=hable'));
  ok('next: the hovered one, then its neighbours', JSON.stringify(R.nextWanted(5, new Set(), new Set(), 100)) === '[5,6,4,7,3]');
  ok('next: made and failed ones skipped, the ends kept', JSON.stringify(R.nextWanted(0, new Set([1]), new Set([2]), 3)) === '[0]');
  ok('next: nothing hovered, nothing', R.nextWanted(-1, new Set(), new Set(), 10).length === 0);
  ok('nearest made: the closest, the later on a tie', R.nearestMade(5, new Set([2, 9])) === 2 && R.nearestMade(5, new Set([4, 6])) === 6 && R.nearestMade(5, new Set()) === -1);

  const runs = []; let readyN = 0;
  window.kurokawaTools = { ffmpeg: async (o) => { runs.push(o.args); return { code: o.args[o.args.indexOf('-ss') + 1] === '110' ? 1 : 0, log: '' }; }, writeTemp: async (n) => `/tmp/${n}`, ffprobe: async () => ({}), readFile: async () => new Uint8Array([0xff, 0xd8, 0xff, 1, 2]).buffer, removeFile: async () => undefined };
  const F = new R.StreamFrames('https://cdn.example.org/v.mkv', undefined, 600);
  F.onReady(() => readyN++);
  ok('nothing made yet: none', F.at(100) === null);
  for (let k = 0; k < 100 && runs.length < 5; k++) await new Promise((r) => setTimeout(r, 10));
  ok('the hovered picture made first, then its neighbours (the failed one skipped)', runs[0][runs[0].indexOf('-ss') + 1] === '100' && readyN === 4 && runs.length === 5, runs.map((x) => x[x.indexOf('-ss') + 1]));
  const pic = F.at(100); ok('the hovered picture: exact, a single picture', pic && pic.exact && pic.single && pic.url.startsWith('blob:'), pic);
  const near = F.at(300); ok('one not made yet: the nearest meanwhile', near && !near.exact);
  F.stop(); ok('stopped: let go', F.readyCount === 0);
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
