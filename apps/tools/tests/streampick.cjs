// Picking a stream by itself (src/streams/pick.ts, regexMatch.ts, autoplay.ts's wait), with fakes only. Checked: the
// settings' defaults and allowed values; when picking is on at all; each mode (I choose, the first stream, the first
// matching a pattern); only playable streams, within the scope and the add-ons or plugins ticked; the pattern —
// case-insensitive over source, name, label, description and address, the words its look-aheads leave out, a bad
// or too long or catastrophic one refused with its reason, a slow one ended by the time budget in its own thread;
// the release group (file name made the next episode's, then hash, then the group; «I choose» with it is binge-only);
// the next-episode rules; the last link's key, expiry and removal; failing over (only after the failed one, never
// wrapping round, the count, the same hash from the same source and the same address skipped, waiting while sources
// answer, cancelled); and the wait setting (at once, N seconds, every source answered, no limit). The trust filter
// (banner, program or archive, trailer, fake group, under 5 MiB never picked; a trailer word in the show's title kept)
// and the stub preflight (Range 0-1: under 5 MiB, 404/410 a stub; manifests not asked; answers kept; a stub passed
// over when failing over without using an attempt). The «best stream» mode (Harbor's scoring): points per signal,
// tiers, cached first, never a cam by choice, the order kept when failing over.
const path = require('node:path'); const esb = require('esbuild'); const { Worker: NodeWorker } = require('node:worker_threads');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const STUBS = {
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`,
  'ui/dom': `export const toast = (m) => (globalThis.__toasts = globalThis.__toasts || []).push(m);`,
  i18n: `export const t = (k, v) => k + (v ? JSON.stringify(v) : ''); export const localDigits = (n) => String(n);`,
  engine: `export const getEngine = () => ({});`, http: `export const request = (u, i) => globalThis.__net(u, i || {}); export const header = (r, n) => { for (const k of Object.keys(r.headers || {})) if (k.toLowerCase() === n.toLowerCase()) return r.headers[k]; };`, 'views/player': `export const canPlayExternally = () => false; export const openPlayer = async () => {};`,
  // (The batch in use has its own test, batchuse.cjs.)
  'streams/batch': `export const goOnInBatch = async () => false; export const noteStream = () => {}; export const batchInUse = () => undefined; export const covers = () => false; export const sameBatch = () => undefined; export const sayLacks = async () => {}; export const packsFirst = (x) => x;`,
  'streams/gather': `export const gather = async () => { throw new Error('not here'); };`,
  'player/starting': `export const openStart = () => ({ status() {}, fail() {}, close() {}, cancelled: false });`, 'anime/stream': `export const playableUrl = async (s) => s.url;`, 'streams/resolve': `export const streamServices = async () => [];`,
  debrid: `export const debridMessage = () => ''; export const debridServices = async () => []; export const magnetFromHash = (h) => 'magnet:?xt=urn:btih:' + h;`,
  'debrid/prepare': `export const dropPrepared = () => {}; export const preparationSignature = () => ''; export const prepareCached = async () => {}; export const preparedLink = async () => null;`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
globalThis.__settings = { addons: [] };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.window = globalThis;

(async () => {
  const entry = `export * as K from './streams/pick'; export * as R from './streams/regexMatch'; export * as S from './streams/parse'; export { waitForPick } from './streams/autoplay'; export * as PF from './streams/preflight'; export * as T from './streams/trust'; export * as SC from './streams/score'; export * as M from './streams/mode'; export * as DD from './streams/dead'; export * as L from './streams/langs'; export * as CF from './streams/customFilters'; export * as FI from './streams/filters';`;
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { K, R, S, waitForPick, PF, T, SC, M, DD, L, CF, FI } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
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
  // (A first pick made out of order — «Blu-ray first», the release group's match — does not hide the streams before it.)
  const bdl = [mk({ name: 'b1', url: 'https://cdn.example.test/b1.mp4' }), mk({ name: 'b2', url: 'https://cdn.example.test/b2.mp4' }), mk({ name: 'b3 BluRay', url: 'https://cdn.example.test/b3.mp4', label: 'Show.1080p.BluRay.x264' }), mk({ name: 'b4', url: 'https://cdn.example.test/b4.mp4' })];
  const bctxF = { ...fctx, bluRay: true }; const bfirst = (await K.pickStream(bdl, bctxF)).pick;
  run = new K.FallbackRun(3); run.mark(bfirst, false);
  nxt = await K.nextCandidate(run, bfirst, bctxF, () => bdl, () => false, noWait);
  ok('«Blu-ray first»: the Blu-ray one far down failing, the next is the first of the others, not only those after it', bfirst?.name === 'b3 BluRay' && nxt?.name === 'b1', [bfirst?.name, nxt?.name]);
  const bg = [mk({ name: 'g1', url: 'https://cdn.example.test/g1.mp4' }), mk({ name: 'g2', url: 'https://cdn.example.test/g2.mp4' }), mk({ name: 'g3 group', url: 'https://cdn.example.test/g3.mp4', bingeGroup: 'grp' })];
  const gp = N({ streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlayPreferBingeGroup: true, streamAutoPlayReuseBingeGroup: true });
  const gfirst = (await K.pickStream(bg, { prefs: gp, torrents: true, binge: { group: 'grp', at: 0 } })).pick;
  run = new K.FallbackRun(3); run.mark(gfirst, false);
  nxt = await K.nextCandidate(run, gfirst, { prefs: gp, torrents: true, binge: { group: 'grp', at: 0 } }, () => bg, () => false, noWait);
  ok('the release group\'s match failing: the next is the first stream not tried', gfirst?.name === 'g3 group' && nxt?.name === 'g1', [gfirst?.name, nxt?.name]);
  ok('failing over is on only with its setting, a mode other than «I choose», and the app\'s own player', K.fallbackActive(N({ streamAutoPlayFallbackOnFailure: true, streamAutoPlayMode: 'FIRST_STREAM' }), false) && !K.fallbackActive(N({ streamAutoPlayFallbackOnFailure: true }), false) && !K.fallbackActive(N({ streamAutoPlayFallbackOnFailure: true, streamAutoPlayMode: 'FIRST_STREAM' }), true));

  // ---------- trust ----------
  const MB = 1024 * 1024; const U = (o) => T.untrusted({ url: 'https://cdn.example.test/v.mkv', size: 0, ...o }, o.titles);
  ok('trust: an ordinary release passes', U({ name: 'Show 1080p', filename: 'Show.S01E02.1080p.WEB-NTb.mkv', size: 900 * MB }) === null);
  ok('trust: a program or archive, a trailer, a banner, a status card, a fake group, under 5 MiB are refused', U({ filename: 'Show.1080p.exe' }) === 'suspicious-extension:.exe' && U({ filename: 'Show.S01.rar' }) === 'suspicious-extension:.rar' && U({ name: 'Show Official Trailer 1080p' }) === 'trailer-or-extra'
    && U({ name: '🚫 No streams found', url: 'https://x.test/a' }) === 'addon-placeholder-banner' && U({ name: 'RD', description: 'Premium expires in 3 days', url: 'https://x.test/status' }) === 'addon-status-card'
    && U({ filename: 'Movie.2024.1080p.WEB-LAMA.mkv' }) === 'known-fake-group' && U({ name: 'Show', size: 3 * MB }) === 'size-stub' && U({ name: 'Show', videoSize: 2 * MB, size: 900 * MB }) === 'size-stub');
  ok('trust: a trailer word that is the show\'s own title is not a trailer; «rude» in free text is not a group', U({ name: 'Extras S01E01 1080p', titles: ['Extras'] }) === null && U({ name: 'The Rude Awakening 1080p', filename: 'The.Rude.Awakening.1080p-NTb.mkv' }) === null);
  const withBad = [mk({ name: 'Show Trailer', url: 'https://cdn.example.test/tr.mp4' }), mk({ name: 'Tiny', url: 'https://cdn.example.test/tiny.mp4', size: MB }), mk({ name: 'Real 1080p', url: 'https://cdn.example.test/real.mp4' })];
  ok('trust: the first stream skips the refused ones', (await pick({ streamAutoPlayMode: 'FIRST_STREAM' }, {}, withBad)) === 'Real 1080p');

  // ---------- the stub preflight ----------
  const asked = []; const answers = {
    'https://p.test/stub': { status: 206, headers: { 'Content-Range': 'bytes 0-1/1048576' } }, 'https://p.test/big': { status: 206, headers: { 'content-range': 'bytes 0-1/900000000' } },
    'https://p.test/gone': { status: 410, headers: {} }, 'https://p.test/small200': { status: 200, headers: { 'content-length': '4000' } }, 'https://p.test/err': { status: 503, headers: {} },
  };
  globalThis.__net = async (u, i) => { asked.push([u, i.headers?.Range, i.timeoutMs, i.maxBytes]); if (u === 'https://p.test/down') throw new Error('offline'); return { status: 200, url: u, body: '', ...answers[u] }; };
  const pf = async (u) => PF.preflightCheck(u);
  ok('preflight: Range 0-1, 1.2 s, two bytes read', (await pf('https://p.test/big')).ok && eq(asked[0].slice(1), ['bytes=0-1', 1200, 2]));
  ok('preflight: under 5 MiB by Content-Range, 404/410, a 200 under 5 MiB: stubs', (await pf('https://p.test/stub')).reason === 'stub' && (await pf('https://p.test/gone')).reason === 'stub' && (await pf('https://p.test/small200')).reason === 'stub');
  ok('preflight: an error status and no answer are not stubs (asked again)', (await pf('https://p.test/err')).reason === 'http-error' && (await pf('https://p.test/down')).reason === 'unreachable' && !PF.readPreflightMemo('https://p.test/down'));
  const n0 = asked.length; await pf('https://p.test/stub'); await pf('https://p.test/a.m3u8?x=1');
  ok('preflight: answers kept; a manifest not asked', asked.length === n0 && PF.knownStub('https://p.test/stub') && (await pf('https://p.test/a.m3u8')).ok);
  const sl = [mk({ name: 's0', url: 'https://p.test/big' }), mk({ name: 's1 stub', url: 'https://p.test/stub' }), mk({ name: 's2 gone', url: 'https://p.test/gone' }), mk({ name: 's3', url: 'https://p.test/ok3' })];
  run = new K.FallbackRun(1); run.mark(sl[0], false);
  const stub = async (s) => { const r = await PF.preflightCheck(s.url); return !r.ok && r.reason === 'stub'; };
  nxt = await K.nextCandidate(run, sl[0], { ...fctx, stub }, () => sl, () => false, noWait);
  ok('failing over passes the stubs by without using an attempt', nxt?.name === 's3' && run.left === 1, [nxt?.name, run.left]);

  // ---------- the best stream ----------
  const sc = (o) => SC.scoreStream({ resolution: 0, cached: {}, ...o });
  ok('best: cached +60, else a direct link +25 (+4 prelinked)', sc({ infoHash: 'c'.repeat(40), cached: { torbox: true } }).score === 60 && sc({ url: 'https://x.test/a' }).score === 29);
  ok('best: resolution 25/20/8/2, HDR, HEVC, Atmos, 5.1', sc({ resolution: 2160 }).score === 25 && sc({ resolution: 1080 }).score === 20 && sc({ resolution: 720 }).score === 8 && sc({ resolution: 480 }).score === 2
    && sc({ resolution: 2160, name: '2160p DV HDR10 Atmos 5.1', codec: 'hevc' }).score === 25 + 6 + 1 + 3 + 2);
  ok('best: seeders up to +10, zero seeders −28 for a torrent', sc({ infoHash: 'd'.repeat(40), seeders: 250 }).score === 10 && sc({ infoHash: 'd'.repeat(40), seeders: 0 }).score === -28);
  ok('best: cinema copies far down (CAM −80, TS −60, TC −50, SCR −40) and tiered ROUGH', sc({ name: 'Film HDCAM' }).score === -80 && sc({ name: 'Film 2024 TS 1080p', resolution: 1080 }).score === -40 && sc({ name: 'Film TELECINE' }).score === -50 && sc({ name: 'Film DVDSCR' }).score === -40 && sc({ name: 'Film CAM', resolution: 1080 }).tier === 'ROUGH');
  ok('best: tiers 4K_DV, 4K_HDR, 1080p_HDR, 720p, SD', sc({ resolution: 2160, name: 'DoVi' }).tier === '4K_DV' && sc({ resolution: 2160, name: 'HDR10' }).tier === '4K_HDR' && sc({ resolution: 1080, name: 'HDR' }).tier === '1080p_HDR' && sc({ resolution: 720 }).tier === '720p' && sc({}).tier === 'SD');
  ok('best: a trusted group +2, remux +3, DTS in an mkv −9', sc({ filename: 'Film.2020.1080p.WEB-FLUX.mkv' }).score === 2 && sc({ name: 'Film Remux' }).score === 3 && sc({ filename: 'Film.DTS.mkv' }).score === -9);
  const best = [
    mk({ name: 'CAM 2160p', url: 'https://b.test/cam', resolution: 2160, description: 'HDCAM' }), mk({ name: 'Direct 720p', url: 'https://b.test/720', resolution: 720 }),
    mk({ name: 'Torrent 1080p', infoHash: 'e'.repeat(40), resolution: 1080, seeders: 500 }), mk({ name: 'Cached 720p', infoHash: 'f'.repeat(40), resolution: 720, cached: { realdebrid: true } }),
  ];
  const bctx = (x) => ({ prefs: N({ streamAutoPlayMode: 'BEST' }), torrents: true, ...x });
  let br = await K.pickStream(best, bctx());
  ok('best: on at all; the cached one first, the cam never by choice', K.isEffectivelyEnabled(N({ streamAutoPlayMode: 'BEST' })) && br.pick?.name === 'Cached 720p' && br.ready.map((x) => x.name).join('|') === 'Cached 720p|Direct 720p|Torrent 1080p|CAM 2160p', br.ready.map((x) => x.name));
  br = await K.pickStream(best.slice(0, 3), bctx({ torrents: false }));
  ok('best: no cache — the best that is not a cinema copy', br.pick?.name === 'Direct 720p');
  ok('best: a cam only when nothing else is there', (await K.pickStream([best[0]], bctx())).pick?.name === 'CAM 2160p');
  run = new K.FallbackRun(3); run.mark(best[3], false);
  nxt = await K.nextCandidate(run, best[3], bctx(), () => best, () => false, noWait);
  ok('best: failing over takes the next by score (one listed before the failed one too)', nxt?.name === 'Direct 720p', nxt?.name);
  ok('best: kept by the settings', N({ streamAutoPlayMode: 'BEST' }).streamAutoPlayMode === 'BEST');

  // ---------- Harbor's leftovers: languages, sanity checks, add-on order, kind of stream, dead marks, own filters ----------
  ok('languages: a title\'s own short words (Man, Dan, Fin, Dual) are not languages; their tags in capitals, and whole words in any case, are', eq(L.audioLangsOf('Spider-Man.No.Way.Home.2021.1080p.WEB-DL.x264'), []) && eq(L.audioLangsOf('Spider-Man.No.Way.Home.2021.1080p.ITA.WEB-DL'), ['it']) && eq(L.audioLangsOf('Dan.Fin.Dual.2020.1080p'), []) && eq(L.audioLangsOf('Film.2020.MAN.1080p'), ['zh']) && eq(L.audioLangsOf('Film 2020 Italian 1080p'), ['it']), [L.audioLangsOf('Spider-Man.No.Way.Home.2021.1080p.ITA.WEB-DL')]);
  ok('languages: words, flags, two-letter tags; several make «multi», MULTI/DUAL alone too', eq(L.audioLangsOf('Film.2020.1080p.ENG.WEB'), ['en']) && eq(L.audioLangsOf('Film 🇫🇷 🇬🇧'), ['multi', 'fr', 'en']) && eq(L.audioLangsOf('Film.2020.[AR].1080p'), ['ar']) && eq(L.audioLangsOf('Film MULTI 1080p'), ['multi']) && eq(L.audioLangsOf('Film 1080p WEB'), []), [L.audioLangsOf('Film 🇫🇷 🇬🇧'), L.audioLangsOf('Film.2020.[AR].1080p')]);
  const sco = (o, x) => SC.scoreStream({ resolution: 0, cached: {}, ...o }, x).score;
  ok('language: +12 the user\'s, +4 several, −14 another, −3 not said; nothing when no language is set', sco({ name: 'Film ENG' }, { langs: ['en'] }) === 12 && sco({ name: 'Film MULTI' }, { langs: ['en'] }) === 4 && sco({ name: 'Film ITA' }, { langs: ['en'] }) === -14 && sco({ name: 'Film' }, { langs: ['en'] }) === -3 && sco({ name: 'Film ITA' }) === 0);
  ok('add-ons: MediaFusion/Comet +8, Torrentio +4; the user\'s order 12/8/4/0', sco({ sourceName: 'Comet | RD' }) === 8 && sco({ sourceName: 'Torrentio' }) === 4 && sco({}, { priority: 0 }) === 12 && sco({}, { priority: 2 }) === 4 && sco({}, { priority: 5 }) === 0);
  const GB = 1024 ** 3;
  ok('size: a 1080p film of 100 min under a quarter of 1.8 GB −120, under half −60, under ¾ −20; a YTS encode or a cam not', sco({ resolution: 1080, size: 300 * MB }, { runtime: 100 }) === 20 - 120 && sco({ resolution: 1080, size: 800 * MB }, { runtime: 100 }) === 20 - 60 && sco({ resolution: 1080, size: 1.2 * GB }, { runtime: 100 }) === 20 - 20 && sco({ resolution: 1080, size: 3 * GB }, { runtime: 100 }) === 20
    && sco({ resolution: 1080, size: 300 * MB, filename: 'Film.2020.1080p.WEBRip-YTS.mp4' }, { runtime: 100 }) === 20 - 0 + 0);
  ok('a «1080p WEB» whose description says HDCAM is a cinema copy (−80, ROUGH)', sco({ resolution: 1080, name: 'Film 1080p WEB', description: 'hdcam audio' }) === 20 - 80 && SC.scoreStream({ resolution: 1080, cached: {}, name: 'Film 1080p WEB', description: 'hdcam audio' }).tier === 'ROUGH');
  const now = Date.parse('2026-06-01T00:00:00Z'); const ago = (d) => new Date(now - d * 86400e3).toISOString();
  ok('a film out 20 days: a «4K» of 4 GB −250 (and −10 fresh), a 1080p of 200 MB −200 −250 (and −10); a series never', sco({ resolution: 2160, size: 4 * GB, name: 'x' }, { released: ago(20), kind: 'movie', now }) === 25 - 250 - 10 && sco({ resolution: 1080, size: 200 * MB }, { released: ago(20), kind: 'movie', now }) === 20 - 200 - 250 - 10 && sco({ resolution: 2160, size: 4 * GB }, { released: ago(20), kind: 'series', now }) === 25);
  const cams = [0, 1, 2, 3].map((i) => mk({ name: `Cam ${i}`, url: `https://c.test/${i}`, description: 'Film 2026 HDCAM' }));
  const corpus = SC.corpusOf([...cams, mk({ name: 'Web', url: 'https://c.test/w', resolution: 1080, description: 'Film 2026 1080p WEB-DL' })]);
  ok('in cinemas (most copies cams): a cam +95, a «web 1080p» a fake −45 / −90 in its first two weeks', corpus.tracked === 5 && corpus.theater === 4 && SC.scoreStream({ resolution: 0, cached: {}, name: 'HDCAM' }, { released: ago(20), kind: 'movie', now }, corpus).score === -80 + 95 && SC.scoreStream({ resolution: 1080, cached: {}, name: 'Film WEB-DL 1080p' }, { released: ago(20), kind: 'movie', now }, corpus).score === 20 - 45 && SC.scoreStream({ resolution: 1080, cached: {}, name: 'Film WEB-DL 1080p' }, { released: ago(5), kind: 'movie', now }, corpus).score === 20 - 90, corpus);
  ok('bandwidth: 25 Mbps — a 60 GB film of 100 min (80 Mbps) −120, a 4K with no size −60 (−30 cached)', sco({ resolution: 2160, size: 60 * GB }, { bandwidth: 25, runtime: 100 }) === 25 - 120 && sco({ resolution: 2160 }, { bandwidth: 10 }) === 25 - 60 && sco({ resolution: 2160, infoHash: 'c'.repeat(40), cached: { torbox: true } }, { bandwidth: 10 }) === 60 + 25 - 30);
  ok('runtime: «2h 15min» 135, «101 min» 101, «45» 45', SC.runtimeMinutes('2h 15min') === 135 && SC.runtimeMinutes('101 min') === 101 && SC.runtimeMinutes('45') === 45 && SC.runtimeMinutes('') === undefined);
  // (The order of sources weighs only with «follow my order» on: then +12/+8 by place, and the first source's comes first.)
  const ord = [mk({ name: 'A 720p', url: 'https://o.test/a', resolution: 720, src: 's1', srcName: 'One' }), mk({ name: 'B 1080p', url: 'https://o.test/b', resolution: 1080, src: 's2', srcName: 'Two' })];
  let rb = SC.rankBest(ord);
  ok('order off: no points for an add-on\'s place — the 1080p best by quality', rb.primary.name === 'B 1080p' && !rb.all.some((x) => x.reasons.some(([w]) => w.startsWith('addon-priority'))), rb.all.map((x) => [x.s.name, x.score]));
  rb = SC.rankBest(ord, { byOrder: true });
  ok('follow my order: the first source +12, its stream picked and listed first', rb.primary.name === 'A 720p' && rb.all[0].s.name === 'A 720p' && rb.all[0].reasons.some(([w, n]) => w === 'addon-priority-0' && n === 12));
  ok('tiers: the best of each, a cached one first', rb.byTier['1080p']?.name === 'B 1080p' && rb.byTier['720p']?.name === 'A 720p');
  br = await K.pickStream(ord, bctx({ prefs: N({ streamAutoPlayMode: 'BEST', streamFollowOrder: true }) }));
  ok('best pick with «follow my order» on', br.pick?.name === 'A 720p', br.pick?.name);
  // (The kind of stream.)
  const tor = mk({ name: 'T', infoHash: '1'.repeat(40) }); const dir = mk({ name: 'D', url: 'https://d.test/v.mkv' }); const page = mk({ name: 'P', url: 'https://d.test/watch' }); const rdTag = mk({ name: '[RD+] T', infoHash: '2'.repeat(40) });
  ok('mode: peer to peer — only the torrents not cached', eq(M.byMode([tor, dir, rdTag], 'p2p').map((x) => x.name), ['T']) && M.isP2p(tor) && !M.isP2p(rdTag) && !M.isP2p({ ...tor, cached: { torbox: true } }));
  ok('mode: direct and debrid — the torrents out; a watch page alone keeps everything; none of a kind keeps everything', eq(M.byMode([tor, dir, rdTag], 'addons').map((x) => x.name), ['D', '[RD+] T']) && M.byMode([tor, page], 'addons').length === 2 && M.byMode([dir], 'p2p').length === 1 && M.byMode([tor, dir], 'both').length === 2);
  br = await K.pickStream([tor, dir], bctx({ prefs: N({ streamAutoPlayMode: 'FIRST_STREAM', streamMode: 'addons' }) }));
  ok('mode applies to the pick (the torrent first in the list passed by)', br.pick?.name === 'D' && N({ streamMode: 'x' }).streamMode === 'both' && N({ streamMode: 'p2p' }).streamMode === 'p2p');
  ok('bandwidth snaps to its steps (0 when unknown)', N({ streamBandwidthMbps: 25 }).streamBandwidthMbps === 25 && N({ streamBandwidthMbps: 7 }).streamBandwidthMbps === 0);
  // (Dead marks.)
  DD.clearDead(); const t0d = 1_000_000;
  DD.markDead(dir, 'load-failed', DD.STUB_TTL_MS, t0d); DD.markDead({ infoHash: '3'.repeat(40) }, 'gone', undefined, t0d);
  ok('dead: a marked link is dead until its time is up; a whole torrent counts for each of its files', DD.isDead(dir, t0d + 3600e3) && !DD.isDead(dir, t0d + DD.STUB_TTL_MS + 1) && DD.isDead({ infoHash: '3'.repeat(40), fileIdx: 4 }, t0d + 3600e3) && !DD.isDead(tor, t0d));
  ok('dead: an expired mark is dropped; the count; Clear', DD.deadCount() === 1 && (DD.clearDead(), DD.deadCount() === 0));
  DD.markDead(dir, 'stub', DD.STUB_TTL_MS);
  br = await K.pickStream([dir, mk({ name: 'D2', url: 'https://d.test/w.mkv' })], bctx({ prefs: N({ streamAutoPlayMode: 'FIRST_STREAM' }) }));
  ok('dead: the pick passes a dead stream by', br.pick?.name === 'D2'); DD.clearDead();
  ok('a short play is a stub: under 3 min of a 100-min film; not a 1-min short, not an anime of unknown length, not a file under 100 MB', DD.shortIsStub({ durationSec: 60, runtimeMinutes: 100 }) && !DD.shortIsStub({ durationSec: 200, runtimeMinutes: 100 }) && !DD.shortIsStub({ durationSec: 50, runtimeMinutes: 1 }) && !DD.shortIsStub({ durationSec: 60, anime: true }) && DD.shortIsStub({ durationSec: 60, anime: true, runtimeMinutes: 24 }) && !DD.shortIsStub({ durationSec: 60, bytes: 50 * MB }));
  // (Own filters.)
  const fs4k = { id: 'a', name: '4K remux', resolution: ['4K'], source: ['REMUX'] };
  ok('own filter: resolution and release', CF.matchesFilter(mk({ resolution: 2160, name: 'Film 2160p Remux' }), fs4k) && !CF.matchesFilter(mk({ resolution: 2160, name: 'Film 2160p WEB' }), fs4k) && !CF.matchesFilter(mk({ resolution: 1080, name: 'Film Remux' }), fs4k));
  ok('own filter: HDR, cached, seeders, size, codec, audio', CF.matchesFilter(mk({ name: 'DV' }), { id: 'h', name: 'h', hdr: true }) && !CF.matchesFilter(mk({ name: 'SDR' }), { id: 'h', name: 'h', hdr: true })
    && CF.matchesFilter(rdTag, { id: 'c', name: 'c', cachedOnly: true }) && !CF.matchesFilter(tor, { id: 'c', name: 'c', cachedOnly: true })
    && CF.matchesFilter(mk({ seeders: 60 }), { id: 's', name: 's', minSeeders: 50 }) && !CF.matchesFilter(mk({}), { id: 's', name: 's', minSeeders: 50 })
    && !CF.matchesFilter(mk({ size: 9 * GB }), { id: 'z', name: 'z', maxSizeGb: 8 }) && CF.matchesFilter(mk({ size: 0 }), { id: 'z', name: 'z', maxSizeGb: 8 })
    && CF.matchesFilter(mk({ codec: 'hevc' }), { id: 'k', name: 'k', codec: ['HEVC'] }) && CF.matchesFilter(mk({ name: 'Atmos' }), { id: 'u', name: 'u', audio: ['Atmos'] }) && !CF.matchesFilter(mk({ name: 'AAC' }), { id: 'u', name: 'u', audio: ['Atmos'] }));
  const nf = CF.normalizeFilters([{ id: 'x', name: '  Mine  ', resolution: ['4K', '8K'], source: ['CAM'], minSeeders: '12', maxSizeGb: -3 }, { name: 'no id' }, 5]);
  ok('own filters stored cleaned: unknown values out, names trimmed, bad entries dropped; empty and summary', nf.length === 1 && nf[0].name === 'Mine' && eq(nf[0].resolution, ['4K']) && nf[0].minSeeders === 12 && nf[0].maxSizeGb === undefined && CF.isEmptyFilter({ id: 'e', name: 'e' }) && CF.summarizeFilter(fs4k, { hdr: 'HDR', cached: 'C', seeds: (n) => `${n}+`, size: (n) => `≤${n}` }) === '4K / REMUX', nf);
  // (Each add-on's wait.)
  ok('add-on wait: the setting, but 22 s at least for a slow add-on and 8 for any', FI.addonTimeoutMs({ name: 'Torrentio', id: 't', code: '' }, 8) === 22000 && FI.addonTimeoutMs({ name: 'Mine', id: 'm', code: '' }, 8) === 8000 && FI.addonTimeoutMs({ name: 'Mine', id: 'm', code: '' }, 35) === 35000 && FI.normalizeChoice({ timeoutSec: 9 }).timeoutSec === 35 && FI.normalizeChoice({}).timeoutSec === 35);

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

  // ---------- the debrid link checks and streak (the real resolve.ts, its services stood in) ----------
  const out2 = await esb.build({ stdin: { contents: `export * as RS from './streams/resolve';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [{ name: 'stubs2', setup(b) {
    b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return rel !== 'streams/resolve' && STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' })); } }], logLevel: 'error' });
  const { RS } = await import('data:text/javascript;base64,' + Buffer.from(out2.outputFiles[0].text).toString('base64'));
  const MiB = 1024 ** 2;
  ok('link: under 80 MiB refused unless the stream said it was that small; under 40 % of a stream over 100 MB refused', !RS.validateLink({ size: 50 * MiB }) && RS.validateLink({ size: 50 * MiB }, 60 * MiB) && !RS.validateLink({ size: 900 * MiB }, 4000 * MiB) && RS.validateLink({ size: 1700 * MiB }, 4000 * MiB) && RS.validateLink({ size: 900 * MiB }, 90 * MiB) && RS.validateLink({}, 4000 * MiB));
  const svc = { id: 'torbox', name: 'TorBox' }; let calls = 0;
  const sized = { ...svc, playableUrl: async () => { calls++; return { ok: true, data: { url: 'https://cdn.test/e.mkv', name: 'e.mkv', size: 500 * MiB } }; } };
  const rr = await RS.resolveViaDebrids({ infoHash: 'a'.repeat(40), cached: { torbox: true }, size: 4000 * MiB }, [sized], new AbortController().signal);
  ok('resolve: a link far smaller than the stream said is another file (stub-or-error-video)', !rr.ok && rr.code === 'stub-or-error-video' && calls === 1, rr);
  const pack = await RS.resolveViaDebrids({ infoHash: 'a'.repeat(40), cached: { torbox: true }, size: 4000 * MiB, release: { packSize: 4000 * MiB } }, [sized], new AbortController().signal);
  ok('resolve: a size that is the whole pack\'s is not held against one episode\'s file', pack.ok);
  let clock = 0; const st = new RS.DebridStreak(600000, () => clock); const sbad = { ok: false, code: 'upstream-unavailable', tried: [] }; const key = { ok: false, code: 'unauthorized', tried: [{ debrid: svc, fail: { code: 'unauthorized' } }] };
  ok('streak: a refused key is not the service down; two service failures in a row are', !st.note(key) && !st.note(sbad) && !st.down && st.note(sbad) && st.down);
  clock = 600001; ok('streak: down for ten minutes, then asked again; a success sets it back', !st.down && (st.note(sbad), !st.note({ ok: true }) && st.streak === 0));
  ok('streak: a failure of another kind between two service failures breaks the run', (st.note(sbad), !st.note(key) && !st.note(sbad) && !st.down));
  ok('a failure on the service\'s side (5xx, network, an error video) is tried once more; an account one is not', RS.debridSide(sbad) && RS.debridSide({ ok: false, code: 'http-502', tried: [] }) && !RS.debridSide(key) && !RS.debridSide({ ok: false, code: 'aborted', tried: [] }));

  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
