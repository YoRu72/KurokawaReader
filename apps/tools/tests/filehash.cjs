// node tests/filehash.cjs — the subtitle made for this very file: the video's fingerprint (src/subs/fileHash.ts), the
// two sources that answer by it (repo/tools/subs/opensubtitles.mjs, podnapisi.mjs), the question asked beside the search
// (src/subs/exactFile.ts), the ranking (search.ts) and the automatic choice (auto.ts). Without a browser and without a
// site: made files on a local server, and the sites' answers made here in the shape of their public descriptions.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const REPO = path.join(__dirname, '..', '..', '..', 'repo', 'tools');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {}; globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.dispatchEvent ??= () => true;
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const G = globalThis.__T = { settings: { subLangs: ['ar', 'en'], subHiFirst: false }, sources: [], modules: {}, key: '', providers: [], tasks: [], files: {} };
// (What the five files reach for of the rest of the app: replaced for them alone.)
const STUBS = {
  prefs: 'export const getPrefs = () => ({}); export const memoryOf = () => undefined;', native: "export const ktPlugin = () => null; export const nativePlatform = () => 'web';", lookup: 'export {};', why: 'export {};', liveUpdates: 'export {};',
  settings: 'export const getSettings = () => globalThis.__T.settings;',
  addons: 'const T = globalThis.__T; export const loadIndex = async () => ({ addons: T.sources }); export const installed = () => true; export const moduleUrl = async (id) => T.modules[id]; export const addonSettings = () => ({ apiKey: T.key });',
  providers: 'export const providers = async () => globalThis.__T.providers;', addonHealth: 'export const noteHealth = () => {};',
  engine: 'export const getEngine = () => ({ list: async () => globalThis.__T.tasks });', files: 'export const localFileUrl = async (p) => globalThis.__T.files[p] ?? null;',
  findSheet: 'export const fetchResult = async (r) => [{ name: r.title, bytes: new TextEncoder().encode(`1\\n00:00:01,000 --> 00:00:02,000\\nx\\n\\n2\\n${r.note || "00:19:00"},000 --> ${r.note || "00:19:00"},900\\ny\\n`) }];',
};
const stub = { name: 'stub', setup(b) {
  b.onResolve({ filter: /^\.\.?\/(?:.*\/)?(settings|addons|providers|addonHealth|engine|files|findSheet|prefs|lookup|why|native|liveUpdates)$/ }, (a) => (/[\\/]subs[\\/]\w+\.ts$|[\\/](source|http)\.ts$/.test(a.importer) ? { path: a.path.split('/').pop(), namespace: 'stub' } : undefined));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
const L3 = { ara: 'ar', eng: 'en' };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-hash-')); const file = path.join(dir, 'a.cjs');
  await esb.build({ stdin: { contents: "export * as H from './subs/fileHash'; export * as X from './subs/exactFile'; export * as S from './subs/search'; export * as M from './subs/manifestSubs'; export { choose } from './subs/auto';", resolveDir: SRC, loader: 'ts' }, bundle: true, outfile: file, format: 'cjs', platform: 'node', logLevel: 'error', plugins: [stub] });
  const { H, X, S, M, choose } = require(file); fs.rmSync(dir, { recursive: true, force: true });

  // ---- the sum itself, against answers worked out apart from this code
  const zeros = Buffer.alloc(131072), full = Buffer.alloc(200000, 0xff), count = Buffer.from(Array.from({ length: 300007 }, (_, i) => i % 251));
  const sum = (f) => H.hashOf(f.length, new Uint8Array(f.subarray(0, 65536)), new Uint8Array(f.subarray(f.length - 65536)));
  ok('hash: all zeros is its size; every byte 0xff wraps round; a counted pattern', sum(zeros) === '0000000000020000' && sum(full) === '000000000002cd40' && sum(count) === '681ed3944a093500', [sum(zeros), sum(full), sum(count)]);
  ok('hash: an add-on\'s is taken when it reads as one', H.goodHash(' 681ED3944A093500 ') === '681ed3944a093500' && [undefined, '', '0000000000000000', 'abc', '681ed3944a09350g', '681ed3944a0935001'].every((x) => H.goodHash(x) === null));

  // ---- read from a server
  const FILES = { '/zeros.mkv': zeros, '/count.mkv': count, '/small.mkv': count.subarray(0, 131071), '/norange.mkv': count, '/live': count, '/list': Buffer.concat([Buffer.from('#EXTM3U\n'), count]), '/closed.mkv': count, '/flaky.mkv': count, '/filling.mkv': Buffer.concat([count.subarray(0, 65536), Buffer.alloc(300007 - 65536)]) };
  let reqs = []; let flaky = true; let addonRows = null;
  const web = http.createServer((req, res) => {
    reqs.push({ url: req.url, h: req.headers });
    if (req.url.startsWith('/addon/')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ subtitles: addonRows ?? [] })); return; }
    const f = FILES[req.url.split('?')[0]]; if (!f) { res.writeHead(404); res.end(); return; }
    if (req.url.startsWith('/closed.mkv') && req.headers.referer !== 'https://site.example/') { res.writeHead(403); res.end(); return; }
    if (req.url === '/flaky.mkv' && flaky) { req.socket.destroy(); return; }
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || ''); if (!m || req.url === '/norange.mkv') { res.writeHead(200, { 'content-length': f.length }); res.end(f); return; }
    const from = +m[1], to = Math.min(+m[2], f.length - 1); res.writeHead(206, { 'content-length': to - from + 1, 'content-range': `bytes ${from}-${to}/${req.url === '/live' ? '*' : f.length}` }); res.end(f.subarray(from, to + 1));
  }).listen(0, '127.0.0.1'); await sleep(50); const at = `http://127.0.0.1:${web.address().port}`;
  const ask = async (o) => { reqs = []; return H.fileHash(typeof o === 'string' ? { url: at + o } : o); };
  let r = await ask('/count.mkv');
  ok('stream: two reads of 64 KB, the first and the last', r?.hash === '681ed3944a093500' && r.size === 300007 && reqs.length === 2 && reqs[0].h.range === 'bytes=0-65535' && reqs[1].h.range === `bytes=${300007 - 65536}-300006`, [r, reqs.map((x) => x.h.range)]);
  r = await ask('/count.mkv'); ok('stream: kept in memory for the video, no second read', r?.hash === '681ed3944a093500' && reqs.length === 0 && H.knownHash({ url: `${at}/count.mkv` })?.hash === r.hash, reqs.length);
  r = await ask({ url: `${at}/closed.mkv`, headers: { Referer: 'https://site.example/', Range: 'bytes=5-', 'Accept-Encoding': 'gzip' } });
  ok('stream: its own headers sent, never the player\'s range or packing', r?.hash === '681ed3944a093500' && reqs.every((x) => x.h.referer === 'https://site.example/' && x.h.range !== 'bytes=5-' && !/gzip/.test(x.h['accept-encoding'] ?? '')), reqs.map((x) => x.h));
  r = await ask('/closed.mkv?x'); ok('none: refused by the server, asked once and not again', r === null, r);
  { const u = { url: `${at}/nothere.mkv` }; const a = await ask(u); const n = reqs.length; const b = await ask(u); ok('none: a refusal is kept', a === null && b === null && n === 1 && reqs.length === 0, [a, b, n, reqs.length]); }
  r = await ask('/small.mkv'); ok('none: a file under 128 KB', r === null && reqs.length === 1, [r, reqs.length]);
  r = await ask('/zeros.mkv'); ok('exactly 128 KB has one', r?.hash === '0000000000020000', r);
  r = await ask('/norange.mkv'); ok('none: a server without ranges, one read', r === null && reqs.length === 1, [r, reqs.length]);
  r = await ask('/live'); ok('none: a stream that does not tell its size (live)', r === null && reqs.length === 1, r);
  r = await ask('/list'); ok('none: a list of pieces under a plain address', r === null && reqs.length === 1, r);
  { const a = await ask('/x.m3u8?t=1'); const n = reqs.length; const b = await ask({ url: `${at}/count.mkv?h`, hls: true }); ok('none: HLS, nothing asked', a === null && b === null && n + reqs.length === 0, [a, b]); }
  { const a = await ask('/flaky.mkv'); flaky = false; const b = await ask('/flaky.mkv'); ok('a line that broke is asked again next time', a === null && b?.hash === '681ed3944a093500', [a, b]); }
  r = await ask({ url: `${at}/count.mkv?told`, meta: { videoHash: '8E245D9679D31E12', videoSize: 734003200 } }); ok('stream: the fingerprint its add-on told is used, nothing read', r?.hash === '8e245d9679d31e12' && r.size === 734003200 && reqs.length === 0, r);

  // ---- a file on the device, and a torrent
  G.files['/d/count.mkv'] = `${at}/count.mkv?file`; r = await ask({ url: 'x', localPath: '/d/count.mkv', meta: { videoHash: '8e245d9679d31e12' } }); ok('local: its own bytes, whatever its link said', r?.hash === '681ed3944a093500', r);
  const task = (o) => ({ id: 't1', kind: 'torrent', state: 'downloading', name: 'pack', dir: '/d', files: [{ index: 0, path: 'count.mkv', size: 300007, done: 1000 }], ...o }); const tor = (t) => ({ url: `${at}/stream/t1/0`, task: t, fileIndex: 0 });
  G.tasks = [task({})]; r = await ask(tor(G.tasks[0])); ok('torrent: its end not here yet — nothing read, not even through its stream', r === null && reqs.length === 0, [r, reqs]);
  G.files['/d/count.mkv'] = `${at}/filling.mkv`; G.tasks = [task({ readyFile: 0 })]; r = await ask(tor(G.tasks[0])); ok('torrent: an end that reads as blank is not taken, nor remembered', r === null && reqs.length === 2, [r, reqs.length]);
  G.files['/d/count.mkv'] = `${at}/count.mkv?ready`; r = await ask(tor(G.tasks[0])); ok('torrent: both ends here while it still comes: read from the file', r?.hash === '681ed3944a093500' && reqs.length === 2 && reqs.every((x) => x.url === '/count.mkv?ready'), [r, reqs.map((x) => x.url)]);
  { const T = (meta, i = 0) => H.knownHash({ url: 'x', task: { id: 't2', kind: 'torrent', files: [{ index: 0, size: 5 }, { index: 1, size: 6 }], meta }, fileIndex: i }); const h = '8e245d9679d31e12';
    ok('torrent: the add-on\'s fingerprint for the file it named, never another of the pack', T({ videoHash: h, fileIdx: 1 }, 1)?.hash === h && T({ videoHash: h, fileIdx: 1 }, 1).size === 6 && T({ videoHash: h, fileIdx: 1 }, 0) === null && T({ videoHash: h }) === null && T({ videoHash: h, fileIdx: 0, batch: true }) === null); }

  // ---- the sources, against made answers
  const real = globalThis.fetch; const HASH = '681ed3944a093500'; let asked = []; let site = () => null;
  globalThis.fetch = async (u, o) => { const url = String(u); if (url.startsWith(at)) return real(u, o); asked.push({ url, h: o?.headers ?? {} }); const a = await site(url, o); if (a instanceof Response) return a; if (a === null) throw new Error('no answer'); return new Response(typeof a === 'string' ? a : JSON.stringify(a), { status: 200 }); };
  const src = (f) => `data:text/javascript;base64,${fs.readFileSync(path.join(REPO, 'subs', f)).toString('base64')}`;
  const OS = (await import(src('opensubtitles.mjs'))).default, PO = (await import(src('podnapisi.mjs'))).default;
  const q = { title: 'Show', kind: 'series', season: 1, episode: 3, imdbId: 'tt0100001', languages: ['ar', 'en'], videoHash: HASH, videoSize: 300007, fetch: (u, o) => globalThis.fetch(u, o) };
  const rest = (l, o = {}) => ({ MatchedBy: 'moviehash', MovieReleaseName: `Show.S01E03.${l}`, SubFileName: `Show.S01E03.${l}.srt`, ISO639: L3[l], SubDownloadsCnt: '40', SubtitlesLink: `https://os.example/${l}`, ZipDownloadLink: `https://os.example/${l}.zip`, SeriesSeason: '1', SeriesEpisode: '3', SeriesIMDBParent: '100001', IDMovieImdb: '100009', SubHearingImpaired: '0', ...o });
  site = (u) => { const l = /sublanguageid-(\w+)/.exec(u)[1]; return l === 'eng' ? [rest('eng'), rest('eng', { MatchedBy: 'imdbid', ZipDownloadLink: 'https://os.example/other.zip' }), rest('eng', { MatchedBy: undefined, ZipDownloadLink: 'https://os.example/unsaid.zip' })] : []; };
  asked = []; let rows = await OS.byHash(q, { settings: {} });
  ok('OpenSubtitles without a key: size, hash, language in alphabetical order, one question per language', asked.map((x) => x.url).join() === ['ara', 'eng'].map((l) => `https://rest.opensubtitles.org/search/moviebytesize-300007/moviehash-${HASH}/sublanguageid-${l}`).join(), asked);
  ok('… only a row that says it was matched by the hash', rows.length === 1 && rows[0].exact === true && rows[0].url === 'https://os.example/eng.zip' && rows[0].imdbId === '100001' && rows[0].episode === 3 && rows[0].archive === 'zip', rows);
  asked = []; await OS.byHash({ ...q, videoSize: undefined }, { settings: {} }); ok('… the size left out when it is not known', asked[0].url.endsWith(`/search/moviehash-${HASH}/sublanguageid-ara`), asked);
  const v1 = (id, o = {}) => ({ attributes: { release: `Show.S01E03.${id}`, language: 'en', files: [{ file_id: id, file_name: 'x.srt' }], download_count: 9, feature_details: { season_number: 1, episode_number: 3, parent_imdb_id: 100001, imdb_id: 100009 }, ...o } });
  site = (u) => (u.startsWith('https://api.') ? { data: [v1(1, { moviehash_match: true }), v1(2, { moviehash_match: false }), v1(3)] } : []);
  asked = []; rows = await OS.byHash(q, { settings: { apiKey: 'k' } }); { const p = new URL(asked[0].url).searchParams; ok('OpenSubtitles with a key: only what the answer says matched', asked.length === 1 && p.get('moviehash') === HASH && p.get('languages') === 'ar,en' && [...p.keys()].join() === 'languages,moviehash' && rows.length === 1 && rows[0].resolve.fileId === 1 && rows[0].exact && rows[0].imdbId === '100001', [asked, rows]); }
  site = (u) => (u.startsWith('https://api.') ? new Response('{}', { status: 401 }) : [rest('eng')]); rows = await OS.byHash(q, { settings: { apiKey: 'bad' } }); ok('… a key refused: the way without one', rows.length === 2 && rows.every((x) => x.url && x.exact), rows);
  asked = []; ok('… no hash, no question', (await OS.byHash({ ...q, videoHash: undefined }, { settings: {} })).length === 0 && (await PO.byHash({ ...q, videoHash: 'x/../y' })).length === 0 && !asked.length);
  site = () => new Response('busy', { status: 503 }); ok('… a site that fails is an error', await OS.byHash(q, { settings: {} }).then(() => false, () => true));
  site = () => [rest('eng', { MatchedBy: 'imdbid' })]; rows = await OS.search(q, { settings: {} }); ok('… the search by title as it was, nothing marked', rows.length === 2 && rows.every((x) => x.exact === undefined && x.url && x.site === 'OpenSubtitles'), rows);

  const sub = (pid, lang, o = {}) => `<subtitle><pid>${pid}</pid><movieId>77</movieId><title>Show &amp; Tell</title><year>2020</year><release>${o.release ?? `Show.S01E03.${pid} Show.S01E03.WEB`}</release><language>${lang}</language><flags>${o.flags ?? ''}</flags><tvSeason>1</tvSeason><tvEpisode>${o.ep ?? 3}</tvEpisode><url>https://p.example/${pid}</url><downloads>12</downloads></subtitle>`;
  const xml = (...x) => `<?xml version="1.0"?><results><pagination><results>${x.length}</results></pagination>${x.join('')}</results>`;
  site = () => xml(sub('AAA1', 'en', { flags: 'n' }), sub('AAA2', 'sl'), sub('AAA3', 'ar', { release: '', flags: 'f' }));
  asked = []; rows = await PO.byHash(q); ok('Podnapisi: asked by the hash, the rows of the languages wanted', asked.length === 1 && asked[0].url === `https://www.podnapisi.net/subtitles/search/old?sMH=${HASH}&sXML=1` && rows.length === 2 && rows.every((x) => x.exact) && rows[0].title === 'Show.S01E03.AAA1' && rows[0].hi && !rows[0].forced && rows[0].url === 'https://www.podnapisi.net/subtitles/AAA1/download?container=zip' && rows[1].title === 'Show & Tell (2020)' && rows[1].forced && !rows[1].hi, [asked, rows]);
  site = () => xml(sub('B1', 'en'), sub('B2', 'en', { ep: 4 })); ok('Podnapisi: an answer naming several episodes is no answer to a hash', (await PO.byHash(q)).length === 0);
  site = () => xml(); ok('Podnapisi: nothing matched', (await PO.byHash(q)).length === 0);
  site = () => '<html>Just a moment…</html>'; ok('Podnapisi: a browser check is said as one', await PO.byHash(q).then(() => false, (e) => e.code === 'check'));

  // ---- beside the search: a slow answer holds nothing up; an old source goes on; an add-on gets the hash
  G.modules = { os: src('opensubtitles.mjs'), po: src('podnapisi.mjs'), old: `data:text/javascript,${encodeURIComponent("export default { async search(q) { return [{ title: 'Show.S01E03.old', language: 'en', site: 'Old', url: 'https://old.example/1.srt' }]; } }")}` };
  G.sources = [['os', 'OpenSubtitles'], ['po', 'Podnapisi'], ['old', 'Old']].map(([id, name]) => ({ id, name, kind: 'subtitle-source', module: 'x' }));
  const pod = (d) => ({ data: d }); let slow;
  site = async (u) => {
    if (u.includes('/moviehash-')) { await slow; return u.includes('eng') ? [rest('eng'), rest('eng', { ZipDownloadLink: 'https://os.example/ep4.zip', SeriesEpisode: '4' }), rest('eng', { ZipDownloadLink: 'https://os.example/film.zip', SeriesIMDBParent: '555' })] : [rest('ara', { ZipDownloadLink: 'https://os.example/ara-new.zip' })]; }
    if (u.includes('rest.opensubtitles')) return u.includes('eng') ? [rest('eng', { MatchedBy: 'imdbid' }), rest('eng', { MatchedBy: 'imdbid', MovieReleaseName: 'Show.S01E03.more', ZipDownloadLink: 'https://os.example/eng2.zip', SubDownloadsCnt: '90000' })] : [];
    return u.includes('/old?') ? new Response('', { status: 500 }) : pod([]);
  };
  let open; slow = new Promise((o) => { open = o; });
  const query = { title: 'Show', kind: 'series', season: 1, episode: 3, imdbId: 'tt0100001', languages: ['ar', 'en'], fetch: (u, o) => globalThis.fetch(u, o) }; let late = [];
  const beside = X.searchExact(query, H.fileHash({ url: `${at}/count.mkv` }), (x) => { late = late.concat(x); });
  const found = await S.searchSubtitles(query, () => {}); ok('slow: the search by title is done and shown before the hash is answered', found.length === 3 && late.length === 0 && found.every((x) => !x.exact), [found.length, late]);
  open(); await beside; ok('the answers by hash: another episode or show left out, a source that fails or does not know it quiet', late.length === 2 && late.every((x) => x.exact && x.addon === 'os') && late.map((x) => x.language).sort().join() === 'ar,en', late);
  const all = X.mergeExact(found, late); ok('merged: the same file marked in its place, a new one added', all.length === 4 && all.filter((x) => x.exact).length === 2 && all.findIndex((x) => x.url === 'https://os.example/eng.zip') === found.findIndex((x) => x.url === 'https://os.example/eng.zip') && found.every((x) => !x.exact), all.map((x) => [x.url, x.exact]));
  { let n = 0; await X.searchExact(query, Promise.resolve(null), () => { n++; }); await X.searchExact(query, Promise.reject(new Error('x')), () => { n++; }); ok('no fingerprint: nothing asked', n === 0); }
  { const p = { id: 'a1', name: 'Add-on', format: 'stremio', enabled: true, serves: ['subtitles'], code: `${at}/addon`, version: '1' }; G.sources = []; G.providers = [p]; addonRows = [{ id: '9', url: `${at}/9.srt`, lang: 'eng' }]; let got = [];
    reqs = []; await X.searchExact(query, Promise.resolve({ hash: HASH, size: 300007 }), (x) => { got = got.concat(x); }); ok('an add-on: asked with the hash, its answer merged but not marked', reqs.length === 1 && reqs[0].url === `/addon/subtitles/series/tt0100001:1:3/videoSize=300007&videoHash=${HASH}.json` && got.length === 1 && !got[0].exact && got[0].addon === 'manifest:a1', [reqs.map((x) => x.url), got]);
    const k = X.withKnown(query, { url: `${at}/count.mkv` }); reqs = []; await X.searchExact(k, Promise.resolve({ hash: HASH, size: 300007 }), () => {}); ok('… not twice, when the search went with the hash already', k.videoHash === HASH && k.videoSize === 300007 && reqs.length === 0 && M.subtitlesUrl(p, k).includes(`videoHash=${HASH}`) && !M.subtitlesUrl(p, query).includes('videoHash'), [k, reqs]); }
  ok('another work: by IMDb id, by episode, a film; an anime\'s numbers prove nothing', X.otherWork({ imdbId: 'tt200' }, query) && !X.otherWork({ imdbId: '0100001', season: 1, episode: 3 }, query) && X.otherWork({ season: 2, episode: 3 }, query) && X.otherWork({ episode: 1 }, { kind: 'movie' }) && !X.otherWork({ season: 1, episode: 15 }, { kind: 'anime', season: 2, episode: 3 }) && !X.otherWork({}, query));

  // ---- the ranking and the automatic choice
  const res = (title, language, o = {}) => ({ title, language, site: 's', addon: 'a', url: `u:${title}:${o.exact ? 1 : 0}`, episode: 3, ...o }); const opt = { langs: ['ar', 'en'], episode: 3, season: 1 };
  const names = async (rs) => (await S.rankForEpisode(rs, opt)).map((x) => x.r.title);
  let list = await names([res('en best', 'en', { downloads: 9e5 }), res('ar best', 'ar', { downloads: 9e5 }), res('en exact', 'en', { exact: true, episode: undefined }), res('ar poor', 'ar', { hi: true }), res('fr exact', 'fr', { exact: true }), res('fr best', 'fr', { downloads: 9e5 })]);
  ok('ranking: the exact file first in its own language, never over the preferred one', list.join() === 'ar best,ar poor,en exact,en best,fr exact,fr best', list);
  list = await names([res('ar other episode', 'ar', { episode: 9 }), res('en best', 'en', { downloads: 9e5 }), res('en signs', 'en', { exact: true, forced: true, downloads: 9e5 }), res('en exact', 'en', { exact: true })]);
  ok('ranking: not held behind the preferred language\'s other episodes; the signs-only one second', list.join() === 'en exact,en signs,en best,ar other episode', list);
  list = await S.rankForEpisode([res('Same.S01E03', 'en', { downloads: 9e5 }), res('Same.S01E03', 'en', { exact: true })], opt); ok('ranking: of two with one name the exact one is kept', list.length === 1 && list[0].r.exact === true, list);
  { const xs = [res('a', 'ar'), res('b', 'en')]; ok('ranking: without an exact one the order is as it was', S.exactFirst(xs.map((r2) => ({ r: r2, score: 1 })), (x) => ({ code: x.r.language, rank: 0 })).map((x) => x.r.title).join() === 'a,b'); }
  const pick = async (rs, o = {}) => (await choose(await S.rankForEpisode(rs, opt), query, { title: 'Show', season: 1, episode: 3, duration: 1200, stop: () => false, ...o }, ['ar', 'en']))?.r.title;
  ok('choice: the exact file of the first language, even one that names no episode', (await pick([res('ar best', 'ar', { downloads: 9e5 }), res('ar exact', 'ar', { exact: true, episode: undefined, archive: 'zip' })])) === 'ar exact');
  ok('choice: the first language before an exact file of the second', (await pick([res('ar best', 'ar'), res('en exact', 'en', { exact: true })])) === 'ar best');
  ok('choice: the exact file of the second when the first has nothing', (await pick([res('en best', 'en', { downloads: 9e5 }), res('en exact', 'en', { exact: true })])) === 'en exact');
  ok('choice: one whose lines end far from the video\'s end is passed by', (await pick([res('ar best', 'ar'), res('ar exact', 'ar', { exact: true, note: '01:50:00' })])) === 'ar best');
  ok('choice: not a forced, partial or machine-made one', (await pick([res('ar best', 'ar'), ...['forced', 'partial', 'ai'].map((k) => res(`ar ${k}`, 'ar', { exact: true, [k]: true }))])) === 'ar best');

  web.close(); web.closeAllConnections?.(); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
