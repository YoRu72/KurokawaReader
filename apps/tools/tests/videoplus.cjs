// node tests/videoplus.cjs: words told from links, the services whose videos are copy-protected, a premiere's hour and its
// start by itself, a stream from now or from its beginning, what is said of one that was stopped (src/video/{sites,live}.ts,
// the real files), and yt-dlp's answers for these (core/kt-core/src/ytdlp-fake, the ones both stand-in engines give) as the page reads them.
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const ROOT = path.join(__dirname, '..'); const G = globalThis; const store = {}; G.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } }; G.told = [];
const STUBS = { '../i18n': 'export const t=(k,v)=>v?k+":"+JSON.stringify(v):k;export const getLang=()=>"en";export const localDigits=(x)=>String(x)', '../notify/notify': 'export const tell=async(n)=>{globalThis.told.push(n)}' };
const load = async (entry, stubs = STUBS) => { const r = await esbuild.build({ entryPoints: [path.join(ROOT, entry)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', plugins: [{ name: 's', setup(b) { b.onResolve({ filter: /.*/ }, (a) => (a.kind === 'dynamic-import' && stubs[a.path] === undefined ? { path: a.path, external: true } : a.kind !== 'entry-point' && stubs[a.path] !== undefined ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path] })); } }] }); const m = { exports: {} }; new Function('module', 'exports', 'require', r.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const fake = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'core/kt-core/src/ytdlp-fake', n), 'utf8'));
(async () => {
  const S = await load('src/video/sites.ts');
  // Words and links.
  for (const x of ['mountain film', 'lofi', 'فيلم الجبل', 'node.js tutorial', 'AC/DC live', '山 映画', 'what is 1080p?']) ok(`words: ${x}`, S.wordsOf(x) === x, S.wordsOf(x));
  for (const x of ['', ' ', '?', 'https://youtu.be/aaaaaaaaaa1', 'youtu.be/aaaaaaaaaa1', 'example.com', 'a.com b.com', 'look https://a.com/x', 'magnet:?xt=urn:btih:abc', 'a'.repeat(40), 'www.site.com/page.html now']) ok(`no words: ${x.slice(0, 40)}`, S.wordsOf(x) === null, S.wordsOf(x));
  ok('several lines of words are one search', S.wordsOf(' mountain \n film ') === 'mountain film');
  // Copy-protected: yt-dlp's own examples, and neighbours that are not.
  for (const [u, n] of [['https://www.netflix.com/watch/80100172', 'Netflix'], ['https://www.disneyplus.com', 'Disney+'], ['https://hsesn.apps.disneyplus.com', 'Disney+'], ['https://www.primevideo.com/region/eu/detail/0H3', 'Prime Video'], ['https://www.amazon.co.jp/gp/video/detail/B09X5HBYRS/', 'Prime Video'], ['https://www.crunchyroll.com/watch/GY2P1Q98Y/x', 'Crunchyroll'], ['https://beta.crunchyroll.com/pt-br/watch/G8', 'Crunchyroll'], ['https://tv.apple.com/it/show/x', 'Apple TV+'], ['https://open.spotify.com/track/1', 'Spotify'], ['https://play.hbomax.com/x', 'HBO Max'], ['https://www.hulu.com/movie/x', 'Hulu'], ['https://music.amazon.co.jp/albums/B0', 'Amazon Music'], ['https://www.channel4.com/programmes/x', 'channel4.com'], ['https://plus.rtl.de/video-tv/', 'plus.rtl.de'], ['https://m.sonycrackle.com', 'm.sonycrackle.com'], ['https://www.web.nhk/tv/an/x', 'web.nhk'], ['https://watch.mech-plus.com/details/1', 'watch.mech-plus.com'], ['HTTPS://WWW.NETFLIX.COM/title/1', 'Netflix']]) ok(`protected: ${u}`, S.protectedSite(u) === n, S.protectedSite(u));
  for (const u of ['https://www.youtube.com/watch?v=x', 'https://www.amazon.com/dp/B01', 'https://plus.rtl.de/podcast/x', 'https://notnetflix.com/x', 'https://netflix.com.evil.test/x', 'https://www3.nhk.or.jp/nhkworld/x', 'https://www.nowtv.it/x', 'https://example.com/?u=netflix.com', 'netflix.com']) ok(`not protected: ${u}`, S.protectedSite(u) === null, S.protectedSite(u));

  // yt-dlp's answers.
  const Y = await load('src/video/ytdlp.ts', { ...STUBS, '../settings': 'export const getSettings=()=>({addons:[]});export const updateSettings=()=>{}', '../native': 'export const nativePlatform=()=>"web";export const ktPlugin=()=>null', '../addons': 'export const isOn=()=>true' });
  const soon = Y.normalise(fake('upcoming.json')); ok('a premiere: its hour, its length, no quality yet', soon.kind === 'video' && soon.soon.at === 4102444800000 && soon.duration === 5400 && !soon.choices.length && !soon.live, soon);
  const live = Y.normalise(fake('live.json')); ok('a stream on the air: its qualities, no «soon»', live.live && !live.soon && live.choices.length === 2, live);
  const found = Y.normalise(fake('search.json')); ok('a search: title, channel, length, picture; one on the air, one not begun, one gone', found.kind === 'playlist' && found.entries.length === 5 && found.entries[0].by === 'Mountain Films' && found.entries[0].duration === 5400 && /aaaaaaaaaa1/.test(found.entries[0].thumb) && found.entries[1].live === true && found.entries[2].soon === true && found.entries[3].by === 'قناة الجبال' && found.entries[4].gone === true, found.entries);

  const chan = Y.normalise(fake('channel.json')); ok('a channel: its three parts, each video its own, never the channel three times', chan.kind === 'playlist' && chan.tabs.map((x) => x.key).join() === 'videos,shorts,live' && chan.entries.length === 5 && new Set(chan.entries.map((e) => e.id)).size === 5 && chan.entries[3].live && chan.entries[4].soon, chan);

  // Its hour.
  const L = await load('src/video/live.ts'); const at = 1_800_000_000_000, MIN = 60_000;
  ok('a premiere is taken once it was shown whole, a stream as it begins', L.beginOf(at, 5400) === at + 5400_000 + 2 * MIN && L.beginOf(at) === at);
  ok('from the beginning only where it can be', L.canStart(live) && !L.canStart({ live: true, site: 'Kick' }) && !L.canStart(soon));
  const T = (o) => ({ id: 'a', kind: 'video', state: 'paused', done: 0, files: [], source: {}, meta: { soon: at }, ...o }); const LATE = 'ERROR: [youtube] a: This live event will begin in 5 minutes.';
  ok('one that waits: its hour', L.soonAt(T()) === at && /vlBeginsAt/.test(L.liveNote(T()))); ok('one without an hour waits for nothing', L.soonAt(T({ meta: {} })) === null && L.liveNote(T({ meta: {} })) === '');
  let went = []; const go = async (id) => { went.push(id); }; await L.beginDue([T()], go, at - 1); ok('not before its hour', !went.length); await L.beginDue([T()], go, at); ok('at its hour it begins', went.join() === 'a');
  ok('paused by hand after it began: left alone', L.soonAt(T()) === null); ok('late: asked again ten minutes after', L.soonAt(T({ state: 'failed', error: LATE })) === at + 10 * MIN);
  await L.beginDue([T({ state: 'failed', error: LATE })], go, at + 10 * MIN); ok('… and again', went.length === 2 && L.soonAt(T({ state: 'failed', error: LATE })) === at + 20 * MIN);
  ok('failed for another reason: not asked again by itself', L.soonAt(T({ state: 'failed', error: 'ERROR: [youtube] a: Private video' })) === null); ok('on its way or done: nothing to wait for', L.soonAt(T({ state: 'downloading' })) === null && L.soonAt(T({ state: 'done' })) === null);
  for (let i = 0; i < 60; i++) { const w = L.soonAt(T({ state: 'failed', error: LATE })); if (w === null) break; await L.beginDue([T({ state: 'failed', error: LATE })], go, w); } ok('a stream that never comes is given up', went.length === 36, went.length);
  await L.beginDue([T({ id: 'b' }), T({ id: 'c' })], async (id) => { if (id === 'b') throw new Error('refused'); went.push(id); }, at + 1); ok('one that cannot be started does not hold up the next', went[went.length - 1] === 'c'); ok('… and is tried again ten minutes after, not at every look', L.soonAt(T({ id: 'b' })) === at + 1 + 10 * MIN, L.soonAt(T({ id: 'b' })));
  await L.beginDue([T({ id: 'b' })], go, at + 1 + 10 * MIN); ok('… started then, it is left alone', went[went.length - 1] === 'b' && L.soonAt(T({ id: 'b' })) === null);
  await L.sayAt({ id: 'a' }, 'Film', at, 'https://p.test/x.jpg'); ok('its notice waits for the hour and leads to the download', G.told[0].when === at && G.told[0].key === 'begin:a' && G.told[0].kind === 'videos', G.told[0]);

  // Stopped, cut off.
  const on = T({ state: 'downloading', meta: { live: 'now' } }); ok('on the air: «Stop and keep», not «Pause»', L.pauseWords(on).label === 'vlStop' && L.pauseWords(on).icon === 'stop' && L.liveNote(on) === 'vlOn'); ok('any other download: «Pause»', L.pauseWords(T({ state: 'downloading', meta: {} })).label === 'pause');
  ok('being put together: nothing to stop and keep', L.pauseWords(T({ state: 'downloading', meta: { live: 'now', phase: 'merge' } })).label === 'pause'); ok('what is said after', L.liveNote(T({ state: 'done', meta: { livePart: true } })) === 'vlPart' && L.liveNote(T({ state: 'done', meta: { liveCut: true } })) === 'vlCut' && L.liveNote(T({ state: 'done', meta: {} })) === '');
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
