// Picking a stream by itself (src/streams/pick.ts, regexMatch.ts, autoplay.ts's wait), with fakes only. Checked: the
// settings' defaults and allowed values; when picking is on at all; each mode (I choose, the first stream, the first
// matching a pattern); only playable streams, within the scope and the add-ons or plugins ticked; the pattern —
// case-insensitive over source, name, label, description and address, the words its look-aheads leave out, a bad
// or too long or catastrophic one refused with its reason, a slow one ended by the time budget in its own thread;
// the release group (file name made the next episode's, then hash, then the group; «I choose» with it is binge-only);
// the next-episode rules; the last link's key, expiry and removal; failing over (only after the failed one, never
// wrapping round, the count, the same hash from the same source and the same address skipped, waiting while sources
// answer, cancelled); and the wait setting (at once, N seconds, every source answered, no limit).
const path = require('node:path'); const esb = require('esbuild'); const { Worker: NodeWorker } = require('node:worker_threads');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const STUBS = {
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`,
  'ui/dom': `export const toast = (m) => (globalThis.__toasts = globalThis.__toasts || []).push(m);`,
  i18n: `export const t = (k, v) => k + (v ? JSON.stringify(v) : ''); export const localDigits = (n) => String(n);`,
  engine: `export const getEngine = () => ({});`, 'views/player': `export const canPlayExternally = () => false; export const openPlayer = async () => {};`,
  'streams/gather': `export const gather = async () => { throw new Error('not here'); };`,
  'player/starting': `export const openStart = () => ({ status() {}, fail() {}, close() {}, cancelled: false });`, 'anime/stream': `export const playableUrl = async (s) => s.url;`, 'streams/resolve': `export const streamServices = async () => [];`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
globalThis.__settings = { addons: [] };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.window = globalThis;

(async () => {
  const entry = `export * as K from './streams/pick'; export * as R from './streams/regexMatch'; export * as S from './streams/parse'; export { waitForPick } from './streams/autoplay';`;
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { K, R, S, waitForPick } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  // (A worker as the page has one: its own thread, running the module's own worker code.)
  globalThis.Worker = class {
    constructor() { this.w = new NodeWorker(`const { parentPort } = require('node:worker_threads'); const self = { postMessage: (m) => parentPort.postMessage(m) }; ${R.WORKER_SOURCE}; parentPort.on('message', (d) => self.onmessage({ data: d }));`, { eval: true }); this.w.on('message', (d) => this.onmessage?.({ data: d })); this.w.on('error', (e) => this.onerror?.({ message: e.message, preventDefault() {} })); }
    postMessage(m) { this.w.postMessage(m); } terminate() { void this.w.terminate(); }
  };

  // ---------- settings ----------
  const D = K.normalizePick({});
  ok('defaults: I choose, all sources, wait 3 s, prefer the group but not reuse it, no failover (3 streams, 15 s), no last link (24 h), no preload', D.streamAutoPlayMode === 'MANUAL' && D.streamAutoPlaySource === 'ALL_SOURCES' && D.streamAutoPlayTimeoutSeconds === 3 && D.streamAutoPlayPreferBingeGroup && !D.streamAutoPlayReuseBingeGroup && !D.streamAutoPlayFallbackOnFailure && D.streamAutoPlayFallbackMaxSources === 3 && D.streamAutoPlayFallbackStartupTimeoutSeconds === 15 && !D.streamReuseLastLinkEnabled && D.streamReuseLastLinkCacheHours === 24 && !D.preloadNextEpisodeSources && D.streamAutoPlayNextEpisodeFallbackEnabled && !D.streamAutoPlayNextEpisodeEnabled);
  const N = (p) => K.normalizePick(p);
  ok('the wait snaps to its steps (0–10, 15, 20, 25, 30, no limit)', N({ streamAutoPlayTimeoutSeconds: 12 }).streamAutoPlayTimeoutSeconds === 10 && N({ streamAutoPlayTimeoutSeconds: 13 }).streamAutoPlayTimeoutSeconds === 15 && N({ streamAutoPlayTimeoutSeconds: 2147483647 }).streamAutoPlayTimeoutSeconds === K.UNLIMITED && N({ streamAutoPlayTimeoutSeconds: 0 }).streamAutoPlayTimeoutSeconds === 0);
  ok('failover count 1–10, start-up 5–45 in fives, link kept 1–168 h; a bad mode falls back', N({ streamAutoPlayFallbackMaxSources: 40 }).streamAutoPlayFallbackMaxSources === 10 && N({ streamAutoPlayFallbackMaxSources: 0 }).streamAutoPlayFallbackMaxSources === 3 && N({ streamAutoPlayFallbackStartupTimeoutSeconds: 3 }).streamAutoPlayFallbackStartupTimeoutSeconds === 5 && N({ streamAutoPlayFallbackStartupTimeoutSeconds: 22 }).streamAutoPlayFallbackStartupTimeoutSeconds === 20 && N({ streamAutoPlayFallbackStartupTimeoutSeconds: 99 }).streamAutoPlayFallbackStartupTimeoutSeconds === 45 && N({ streamReuseLastLinkCacheHours: 500 }).streamReuseLastLinkCacheHours === 168 && N({ streamAutoPlayMode: 'X' }).streamAutoPlayMode === 'MANUAL');
  const on = (p) => K.isEffectivelyEnabled(N(p));
  ok('on at all: last link, or group reused and preferred, or first stream, or a pattern set — not «I choose» alone', !on({}) && on({ streamReuseLastLinkEnabled: true }) && on({ streamAutoPlayReuseBingeGroup: true }) && !on({ streamAutoPlayReuseBingeGroup: true, streamAutoPlayPreferBingeGroup: false }) && on({ streamAutoPlayMode: 'FIRST_STREAM' }) && !on({ streamAutoPlayMode: 'REGEX_MATCH' }) && !on({ streamAutoPlayMode: 'REGEX_MATCH', streamAutoPlayRegex: '  ** ' }) && on({ streamAutoPlayMode: 'REGEX_MATCH', streamAutoPlayRegex: '1080p' }));

  // ---------- the pattern ----------
  const P = K.regexProblem;
  ok('a pattern refused with its reason: empty, no letter or digit, too long, not valid, catastrophic, a back-reference', P('') === 'empty' && P('.*') === 'empty' && P('a'.repeat(301)) === 'long' && P('(1080') === 'invalid' && P('^(a+)+$') === 'complex' && P('(x*)*') === 'complex' && P('(\\w+\\s?)+$') === 'complex' && P('(a|b+){2,}') === 'complex' && P('(a)\\1') === 'complex', ['^(a+)+$', '(\\w+\\s?)+$'].map(P));
  ok('every preset is usable', K.REGEX_PRESETS.every((x) => P(x.pattern) === ''), K.REGEX_PRESETS.filter((x) => P(x.pattern)).map((x) => x.id));
  ok('the words a negative look-ahead leaves out', eq(K.exclusionWords('^(?!.*\\b(cam|ts|hd cam)\\b).+'), ['cam', 'ts', 'hd cam']) && eq(K.exclusionWords('1080p'), []));
  const t0 = Date.now(); let slow = ''; try { await R.matchTexts('^(a+)+$', ['a'.repeat(34) + 'b'], 300); } catch (e) { slow = e.message; }
  ok('a slow pattern is ended at its time budget, in its own thread (the page goes on)', slow === 'slow' && Date.now() - t0 < 2000, [slow, Date.now() - t0]);
  let bad = ''; try { await R.matchTexts('(', ['x']); } catch (e) { bad = e.message; }
  ok('a bad pattern in the worker: «invalid»', bad === 'invalid');
  ok('matching is case-insensitive', eq(await R.matchTexts('1080P', ['a 1080p b', 'x720']), [true, false]));

  // ---------- the streams ----------
  let n = 0; const mk = (o) => { const it = { key: `k${n++}`, sourceId: o.src ?? 'a1', sourceName: o.srcName ?? 'Alpha', sourceKind: o.kind ?? 'addon', resolution: 0, size: 0, ...o }; it.release = { title: o.label ?? o.name ?? '' }; return it; };
  const items = [
    mk({ name: 'ext', externalUrl: 'https://watch.example.test/' }),
    mk({ name: 'yt', ytId: 'abc' }),
    mk({ name: 'Torrent CAM 1080p', infoHash: 'a'.repeat(40), bingeGroup: 'g1', filename: 'Show.S01E03.1080p.mkv' }),
    mk({ name: 'Direct 720p', url: 'https://cdn.example.test/720.mp4' }),
    mk({ name: 'Plugin 1080p', url: 'https://cdn.example.test/p1080.mp4', kind: 'plugin', srcName: 'Plug', src: 'p1' }),
    mk({ name: 'Direct 1080p', url: 'https://cdn.example.test/1080.mp4', description: 'WEB-DL', bingeGroup: 'g1', filename: 'Show.S01E03.WEB.mkv' }),
  ];
  const ctx = (p, extra = {}) => ({ prefs: N(p), torrents: false, ...extra });
  const pick = async (p, extra, xs = items) => (await K.pickStream(xs, ctx(p, extra))).pick?.name ?? null;
  ok('«I choose»: nothing picked', (await pick({})) === null && (await K.pickStream(items, ctx({}))).why === 'manual');
  ok('first stream: the first playable one (an outside address and a video id never; a torrent only where torrents stream)', (await pick({ streamAutoPlayMode: 'FIRST_STREAM' })) === 'Direct 720p' && (await pick({ streamAutoPlayMode: 'FIRST_STREAM' }, { torrents: true })) === 'Torrent CAM 1080p');
  ok('scope: plugins only / installed add-ons only', (await pick({ streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlaySource: 'ENABLED_PLUGINS_ONLY' })) === 'Plugin 1080p' && (await pick({ streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlaySource: 'INSTALLED_ADDONS_ONLY', streamAutoPlaySelectedAddons: [] }, {}, items.slice(4))) === 'Direct 1080p');
  ok('only the add-ons and plugins ticked', (await pick({ streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlaySelectedAddons: ['Other'] })) === 'Plugin 1080p' && (await pick({ streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlaySelectedAddons: ['Other'], streamAutoPlaySelectedPlugins: ['Nope'] })) === null);
  const rx = (re, extra) => pick({ streamAutoPlayMode: 'REGEX_MATCH', streamAutoPlayRegex: re }, extra);
  ok('pattern: the first match, case-insensitive', (await rx('1080P')) === 'Plugin 1080p');
  ok('pattern over the source name, the description and the address', (await rx('^plug$|\\bplug\\b')) === 'Plugin 1080p' && (await rx('web-dl')) === 'Direct 1080p' && (await rx('cdn\\.example\\.test/720')) === 'Direct 720p');
  ok('the look-ahead\'s words leave a stream out (whole words)', (await rx('^(?!.*\\b(cam)\\b).*1080p', { torrents: true })) === 'Plugin 1080p' && (await rx('1080p', { torrents: true })) === 'Torrent CAM 1080p');
  ok('a bad pattern chooses nothing', (await K.pickStream(items, ctx({ streamAutoPlayMode: 'REGEX_MATCH', streamAutoPlayRegex: '(a+)+$' }))).why === 'invalid');

  // ---------- the release group ----------
  ok('the next episode\'s file name: S01E02 → S01E03, 1x02 → 1x03, widths kept', K.nextFilename('Show.S01E02.1080p.mkv', 1, 3) === 'Show.S01E03.1080p.mkv' && K.nextFilename('show 1x02 web', 1, 3) === 'show 1x03 web' && K.nextFilename('Show.s1e9.mkv', 1, 10) === 'Show.s1e10.mkv');
  const bp = { streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlayReuseBingeGroup: true };
  const binge = { group: 'g1', filename: 'Show.S01E02.WEB.mkv', infoHash: 'a'.repeat(40), at: 0 };
  ok('the group: its file name made this episode\'s first (over the first stream)', (await pick(bp, { binge, season: 1, episode: 3, torrents: true })) === 'Direct 1080p');
  ok('then its hash', (await pick(bp, { binge: { ...binge, filename: 'Other.S01E02.mkv' }, season: 1, episode: 3, torrents: true })) === 'Torrent CAM 1080p');
  ok('then the group alone (first playable of it)', (await pick(bp, { binge: { group: 'g1', at: 0 }, season: 1, episode: 3 })) === 'Direct 1080p');
  ok('not reused unless both «prefer» and «reuse» are on', (await pick({ ...bp, streamAutoPlayReuseBingeGroup: false }, { binge, season: 1, episode: 3 })) === 'Direct 720p' && (await pick({ ...bp, streamAutoPlayPreferBingeGroup: false }, { binge, season: 1, episode: 3 })) === 'Direct 720p');
  ok('«I choose» with a group kept: that group only, else nothing', (await pick({ streamAutoPlayReuseBingeGroup: true }, { binge, season: 1, episode: 3 })) === 'Direct 1080p' && (await pick({ streamAutoPlayReuseBingeGroup: true }, { binge: { group: 'gone', at: 0 } })) === null);
  K.saveBinge('tt1', { bingeGroup: 'g1', filename: 'f.mkv', infoHash: 'A'.repeat(40) }); const kept = K.bingeOf('tt1');
  ok('kept per title: group, file name, hash (lower-cased); a stream with no group forgets it', kept.group === 'g1' && kept.infoHash === 'a'.repeat(40) && (K.saveBinge('tt1', { bingeGroup: '' }), K.bingeOf('tt1') === undefined));
  const nx = K.effectivePrefs(N({ streamAutoPlayNextEpisodeEnabled: true }), true);
  ok('the next episode: «I choose» becomes the first stream from every source, nothing else filtered', nx.streamAutoPlayMode === 'FIRST_STREAM' && nx.streamAutoPlaySource === 'ALL_SOURCES' && K.effectivePrefs(N({}), false).streamAutoPlayMode === 'MANUAL');
  ok('the next episode with its fallback off: the group\'s match or nothing', (await pick({ streamAutoPlayNextEpisodeFallbackEnabled: false }, { nextEpisode: true })) === null && (await pick({ streamAutoPlayNextEpisodeEnabled: true, streamAutoPlayNextEpisodeFallbackEnabled: true }, { nextEpisode: true })) === 'Direct 720p' && (await pick({ streamAutoPlayNextEpisodeFallbackEnabled: true }, { nextEpisode: true })) === null);

  // ---------- the last link ----------
  ok('the last link\'s key: type|parent|s|e|video id, else type|video id', K.lastLinkKey('Series', 'tt1:1:2', 'tt1', 1, 2) === 'series|tt1|s1|e2|tt1:1:2' && K.lastLinkKey('movie', 'tt5') === 'movie|tt5' && K.lastLinkKey('series', 'x', undefined, 1, 2) === 'series|x');
  K.saveLastLink('series|a', items[3]);
  ok('a kept link plays while young enough', K.lastLink('series|a', 24)?.url === 'https://cdn.example.test/720.mp4');
  ok('past its hours it is dropped', K.lastLink('series|a', 1, Date.now() + 2 * 3600e3) === null && K.lastLinkAny('series|a') === undefined);
  K.saveLastLink('series|b', items[0]);
  ok('one with nothing to play (no address, hash or NZB) is dropped', K.lastLink('series|b', 24) === null);
  K.saveLastLink('series|c', items[3]); K.dropLastLink('series|c'); ok('dropped when failing over ends', K.lastLink('series|c', 24) === null);

  // ---------- failing over ----------
  const list = [
    mk({ name: 'f1', url: 'https://cdn.example.test/1.mp4' }), mk({ name: 'f2', url: 'https://cdn.example.test/2.mp4' }),
    mk({ name: 'f3', infoHash: 'b'.repeat(40), fileIdx: 1 }), mk({ name: 'f4 same hash, same source', infoHash: 'b'.repeat(40), fileIdx: 2 }),
    mk({ name: 'f5', url: 'https://cdn.example.test/5.mp4' }), mk({ name: 'f6', url: 'https://cdn.example.test/6.mp4' }),
  ];
  const fctx = { prefs: N({ streamAutoPlayMode: 'FIRST_STREAM' }), torrents: true };
  let run = new K.FallbackRun(3); run.mark(list[1], false);
  const noWait = async () => {};
  let nxt = await K.nextCandidate(run, list[1], fctx, () => list, () => false, noWait);
  ok('the next stream comes after the failed one (f1, before it, is never taken: no wrapping round)', nxt?.name === 'f3', nxt?.name);
  run.mark(nxt, true); nxt = await K.nextCandidate(run, list[2], fctx, () => list, () => false, noWait);
  ok('the same hash from the same source is left out', nxt?.name === 'f5', nxt?.name);
  run.mark(nxt, true); nxt = await K.nextCandidate(run, list[4], fctx, () => list, () => false, noWait); run.mark(nxt, true);
  ok('the count: three tries, then no more', nxt?.name === 'f6' && run.left === 0 && (await K.nextCandidate(run, list[5], fctx, () => list, () => false, noWait)) === null);
  run = new K.FallbackRun(3); run.mark(list[5], false);
  ok('the last stream failing: nothing after it — the end, not the first again', (await K.nextCandidate(run, list[5], fctx, () => list, () => false, noWait)) === null);
  const twin = [mk({ name: 't1', url: 'https://cdn.example.test/same.mp4' }), mk({ name: 't2 same address', url: 'https://cdn.example.test/same.mp4', key: 'other' }), mk({ name: 't3', url: 'https://cdn.example.test/t3.mp4' })];
  run = new K.FallbackRun(3); run.mark(twin[0], false);
  ok('a stream with the failed one\'s address is skipped', (await K.nextCandidate(run, twin[0], fctx, () => twin, () => false, noWait))?.name === 't3');
  // (While sources still answer and nothing is there yet: asked again every half second.)
  const later = [list[0]]; let polls = 0;
  run = new K.FallbackRun(3); run.mark(list[0], false);
  nxt = await K.nextCandidate(run, list[0], fctx, () => later, () => true, async () => { polls++; if (polls === 3) later.push(list[1]); });
  ok('it waits while sources answer, and takes one that arrives', nxt?.name === 'f2' && polls === 3, [nxt?.name, polls]);
  polls = 0; run = new K.FallbackRun(3); run.mark(list[0], false);
  nxt = await K.nextCandidate(run, list[0], fctx, () => [list[0]], () => true, async () => { polls++; });
  ok('thirty waits at most', nxt === null && polls === 30, polls);
  run = new K.FallbackRun(3); run.mark(list[0], false); run.cancelled = true;
  ok('cancelled (Back, or another stream chosen): nothing more', (await K.nextCandidate(run, list[0], fctx, () => list, () => false, noWait)) === null);
  ok('failing over is on only with its setting, a mode other than «I choose», and the app\'s own player', K.fallbackActive(N({ streamAutoPlayFallbackOnFailure: true, streamAutoPlayMode: 'FIRST_STREAM' }), false) && !K.fallbackActive(N({ streamAutoPlayFallbackOnFailure: true }), false) && !K.fallbackActive(N({ streamAutoPlayFallbackOnFailure: true, streamAutoPlayMode: 'FIRST_STREAM' }), true));

  // ---------- the wait ----------
  const fake = () => { const fns = new Set(); const s = { groups: [{ state: 'loading', items: [] }, { state: 'loading', items: [] }], get loading() { return s.groups.some((g) => g.state === 'loading'); }, items: () => s.groups.flatMap((g) => g.items), subscribe(f) { fns.add(f); f(s); return () => fns.delete(f); }, arrive(i, xs) { s.groups[i] = { state: 'done', items: xs }; for (const f of [...fns]) f(s); } }; return s; };
  const wctx = (p) => ({ prefs: N({ streamAutoPlayMode: 'FIRST_STREAM', ...p }), torrents: false });
  let fs = fake(); let at = Date.now(); let w = waitForPick(fs, wctx({ streamAutoPlayTimeoutSeconds: 1 }));
  { const f = fs; setTimeout(() => f.arrive(0, [items[3]]), 50); }
  let got = await w;
  ok('N seconds: picked at the end of the wait (not at the first arrival)', got?.name === 'Direct 720p' && Date.now() - at >= 950, Date.now() - at);
  fs = fake(); at = Date.now(); w = waitForPick(fs, wctx({ streamAutoPlayTimeoutSeconds: 5 }));
  { const f = fs; setTimeout(() => f.arrive(0, [items[3]]), 30); } { const f = fs; setTimeout(() => f.arrive(1, []), 60); }
  got = await w; ok('… or as soon as every source has answered', got?.name === 'Direct 720p' && Date.now() - at < 1000, Date.now() - at);
  fs = fake(); w = waitForPick(fs, wctx({ streamAutoPlayTimeoutSeconds: 0 }));
  { const f = fs; setTimeout(() => f.arrive(0, [items[0]]), 20); } { const f = fs; setTimeout(() => f.arrive(1, [items[3]]), 200); }
  ok('at once: the first answer with nothing playable ends it (the list then)', (await w) === null);
  fs = fake(); w = waitForPick(fs, wctx({ streamAutoPlayTimeoutSeconds: 0 }));
  { const f = fs; setTimeout(() => f.arrive(0, [items[3]]), 20); }
  ok('at once: the first playable answer is taken', (await w)?.name === 'Direct 720p');
  fs = fake(); at = Date.now(); w = waitForPick(fs, wctx({ streamAutoPlayTimeoutSeconds: K.UNLIMITED }));
  { const f = fs; setTimeout(() => f.arrive(0, []), 20); } { const f = fs; setTimeout(() => f.arrive(1, [items[3]]), 300); }
  got = await w; ok('no limit: each answer looked at until one fits', got?.name === 'Direct 720p' && Date.now() - at >= 280, [got?.name, Date.now() - at]);
  fs = fake(); w = waitForPick(fs, { ...wctx({ streamAutoPlayTimeoutSeconds: 5, streamAutoPlayReuseBingeGroup: true }), binge: { group: 'g1', at: 0 } });
  { const f = fs; setTimeout(() => f.arrive(0, [items[3], items[5]]), 20); } at = Date.now();
  ok('the release group\'s match starts before the wait is over', (await w)?.name === 'Direct 1080p' && Date.now() - at < 1000);
  fs = fake(); w = waitForPick(fs, wctx({ streamAutoPlayTimeoutSeconds: 5 }), undefined, () => true);
  ok('cancelled: nothing picked', (await w) === null);

  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
