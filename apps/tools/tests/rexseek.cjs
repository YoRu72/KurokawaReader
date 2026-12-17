// node tests/rexseek.cjs
// The seek bar's and the start's rules taken from another player, without a browser (made-up numbers only):
// - one list of chapters and bookmarks by time, a bookmark first at the same time, the stop playing now (seekDrag.ts);
// - a drag counted from where playback was, «Release to cancel» within 8 % (15–400 s) of the start but never at 0:00,
//   a tap within 8 px of a bookmark landing on it;
// - the time left at the playback speed and up to the A/B loop's B (or the file's own when the option is off);
// - the wave's height eased flat and back, its line faded out at the played edge (waveBar.ts);
// - where a video starts: «Resumed from» (always, and «ask» that resumes by itself), «Watched up to» (ask that does
//   not), mpv's start the same (resume.ts, nextRules.ts);
// - the new choices' defaults (prefs.ts); «Precise seeking» reaching mpv is tests/rexseekmpv.cjs's;
// - the stats pages' rows (stats.ts pageRows).
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const run = (text) => { const mod = { exports: {} }; new Function('module', 'exports', 'require', text)(mod, mod.exports, require); return mod.exports; };
const load = async (f) => run((await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', loader: { '.ttf': 'empty', '.woff2': 'empty', '.woff': 'empty', '.png': 'empty', '.svg': 'empty', '.wasm': 'empty' }, logLevel: 'silent' })).outputFiles[0].text);
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

(async () => {
  globalThis.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const SD = await load('player/seekDrag.ts');
  // ---- one list of stops
  const chapters = [{ start: 0, title: 'Opening' }, { start: 120, title: 'Part A' }, { start: 1080, title: 'Part B' }];
  const marks = [{ t: 720, label: 'The sign' }, { t: 120, label: 'Same as a chapter' }];
  const stops = SD.mergeStops(chapters, marks);
  ok('stops: chapters and bookmarks in one list by time', stops.map((s) => s.at).join() === '0,120,120,720,1080', stops);
  ok('stops: a bookmark before a chapter at the same time', stops[1].kind === 'bookmark' && stops[2].kind === 'chapter');
  ok('stops: a bookmark keeps its place in the bookmarks (for rename and delete)', stops[3].kind === 'bookmark' && stops[3].index === 0 && stops[1].index === 1);
  ok('stops: the one playing now is the last one at or before the time', SD.activeStop(stops, 800) === 3 && SD.activeStop(stops, 1079.6) === 4 && SD.activeStop(stops, 30) === 0);
  ok('stops: none, none lit', SD.activeStop([], 5) === -1);
  ok('stops: chapters alone, bookmarks alone', SD.mergeStops(chapters, []).length === 3 && SD.mergeStops([], marks).every((s) => s.kind === 'bookmark'));
  // ---- a relative drag
  ok('relative drag: from the place, by the share of the bar the finger moved', near(SD.relativeTo(600, 50, 400, 3600), 1050));
  ok('relative drag: a right-to-left bar runs the other way', near(SD.relativeTo(600, 50, 400, 3600, true), 150));
  ok('relative drag: kept inside the video', SD.relativeTo(100, -400, 400, 3600) === 0 && SD.relativeTo(3500, 400, 400, 3600) === 3600);
  ok('relative drag: no width or length, no move', SD.relativeTo(5, 30, 0, 100) === 5 && SD.relativeTo(5, 30, 100, 0) === 5);
  // ---- release to cancel
  ok('cancel zone: 8 % of the length, 15 s at least, 400 s at most', SD.cancelZone(40) === 15 && near(SD.cancelZone(1440), 115.2) && SD.cancelZone(36000) === 400);
  const zone = (o) => SD.inCancelZone({ on: true, moves: 3, duration: 1440, ...o });
  ok('cancel: back near where the drag began', zone({ from: 600, to: 650 }) && zone({ from: 600, to: 500 }));
  ok('cancel: not when far from it', !zone({ from: 600, to: 800 }));
  ok('cancel: not at 0:00 (a drag to the very start starts over)', !zone({ from: 10, to: 1.5 }) && zone({ from: 10, to: 3 }));
  ok('cancel: not on the first move, nor when switched off', !zone({ from: 600, to: 600, moves: 1 }) && !zone({ from: 600, to: 610, on: false }));
  // ---- a tap near a bookmark
  ok('snap: within 8 px of a bookmark, on it', SD.snapToBookmark(724, [720, 1500], 400, 3600) === 720);
  ok('snap: the nearest of two', SD.snapToBookmark(700, [690, 715], 400, 3600) === 690);
  ok('snap: farther than 8 px, where it was tapped', SD.snapToBookmark(800, [720], 400, 3600) === 800);
  ok('snap: no bookmarks', SD.snapToBookmark(800, [], 400, 3600) === 800);
  // ---- the time left
  ok('remaining: at 2×, half', SD.remaining({ pos: 0, duration: 120, speed: 2, adjust: true }) === 60);
  ok('remaining: up to the A/B loop\'s B', SD.remaining({ pos: 30, duration: 120, speed: 1, adjust: true, loopEnd: 90 }) === 60);
  ok('remaining: off — the file\'s own, the speed and the loop left out', SD.remaining({ pos: 30, duration: 120, speed: 2, adjust: false, loopEnd: 90 }) === 90);
  ok('remaining: never negative, a speed of 0 is no division by 0', SD.remaining({ pos: 100, duration: 120, speed: 1, adjust: true, loopEnd: 90 }) === 0 && Number.isFinite(SD.remaining({ pos: 0, duration: 10, speed: 0, adjust: true })));
  // ---- the wave
  const W = await load('player/waveBar.ts');
  ok('wave: flattens in 550 ms, rises again in 800 ms', W.easeHeight(1, 0, 275) === 0.5 && W.easeHeight(1, 0, 600) === 0 && near(W.easeHeight(0, 1, 400), 0.5) && W.easeHeight(0, 1, 900) === 1);
  const peak = Math.max(...Array.from({ length: 64 }, (_, x) => Math.abs(W.waveY(x, 0, 1, 1000))));
  ok('wave: its height is the amplitude while playing, nothing when flat', near(peak, W.WAVE.amp, 0.05) && Array.from({ length: 64 }, (_, x) => W.waveY(x, 3, 0, 1000)).every((y) => y === 0));
  ok('wave: faded out past the played edge (meets the flat track)', W.waveY(1100, 8, 1, 1000) === 0);
  // ---- where a video starts
  const R = await load('player/resume.ts'); const N = await load('player/nextRules.ts');
  const mem = { pos: 600, duration: 1440 };
  ok('start: «always» resumes and says so (Restart offered)', JSON.stringify(R.startChoice({ mem, duration: 1440, resume: 'always', mpv: false })) === '{"seek":600,"resumed":600}');
  ok('start: «ask» that resumes by itself — the same', JSON.stringify(R.startChoice({ mem, duration: 1440, resume: 'ask', autoResumeAsk: true, mpv: false })) === '{"seek":600,"resumed":600}');
  ok('start: «ask» that does not — from the start, «Resume» offered', JSON.stringify(R.startChoice({ mem, duration: 1440, resume: 'ask', autoResumeAsk: false, mpv: false })) === '{"offer":600}');
  ok('start: mpv already told its start: only the pill', JSON.stringify(R.startChoice({ mem, duration: 1440, resume: 'always', mpv: true })) === '{"resumed":600}');
  ok('start: «never», a place asked for, nothing kept: no pill', !R.startChoice({ mem, duration: 1440, resume: 'never', mpv: false }).resumed && JSON.stringify(R.startChoice({ startAt: 50, mem, duration: 1440, resume: 'always', mpv: false })) === '{"seek":50}' && JSON.stringify(R.startChoice({ duration: 1440, resume: 'always', mpv: false })) === '{}');
  ok('mpv start: «ask» that resumes by itself opens at the place', N.mpvStart({ mem, resume: 'ask', autoResumeAsk: true }) === 600 && N.mpvStart({ mem, resume: 'ask', autoResumeAsk: false }) === 0);
  // ---- the defaults and mpv's options
  const P = await load('player/prefs.ts'); const D = P.DEFAULT_PREFS;
  ok('defaults: a drag counted from the place, release to cancel on, a tap seeks', D.seekRelative === true && D.seekReleaseCancel === true && D.seekNoTap === false);
  ok('defaults: the time left at the speed (as before), no bounce, no glass, the loading circle on', D.speedRemaining === true && D.seekBounce === false && D.seekGlass === false && D.loadingCircle === true);
  ok('defaults: controls at start (as before), screen let go at a pause, opened playing, not precise, «ask» resumes by itself, the overview page', D.controlsOnPlay === true && D.keepScreenPaused === false && D.autoplayOnOpen === true && D.preciseSeek === false && D.autoResumeAsk === true && D.statsPage === 'overview');
  // ---- the stats pages
  const S = await load('player/stats.ts');
  const read = { engine: 'mpv', w: 1920, h: 1080, fps: 23.976, vcodec: 'hevc', acodec: 'aac', hwdec: 'mediacodec', vbr: 4e6, abr: 128e3, dropDec: 1, dropVo: 2, cache: 42, cacheSecs: 18.5, cacheBytes: 31457280, ahead: 18.5, audio: 'Japanese', sub: 'English', rate: 1, level: 1, muted: false };
  const keysOf = (rows) => rows.map((r) => r[0]);
  ok('stats: six pages, overview first', S.STATS_PAGES.join() === 'overview,frames,cache,keys,tracks,system');
  ok('stats: the overview is every row', S.pageRows('overview', read).length === S.statsRows(read).length);
  ok('stats: frame timing', keysOf(S.pageRows('frames', read)).join() === 'Resolution,Frame rate,Hardware decoding,Dropped (decode / output),Speed', keysOf(S.pageRows('frames', read)));
  ok('stats: the cache, with its seconds and size', keysOf(S.pageRows('cache', read)).join() === 'Cache,Buffered ahead,Cache ahead,Cache size,Video bitrate,Audio bitrate' && S.pageRows('cache', read)[3][1] === '30.0 MiB', S.pageRows('cache', read));
  ok('stats: the tracks', keysOf(S.pageRows('tracks', read)).join() === 'Resolution,Video codec,Audio codec,Audio track,Subtitle track');
  ok('stats: the keys as given', JSON.stringify(S.pageRows('keys', read, [['Space', 'Play / pause']])) === '[["Space","Play / pause"]]');
  ok('stats: the system', keysOf(S.pageRows('system', read, [], { cores: 8, memory: 4, screen: '1080×2400 @3×' })).join() === 'Engine,Hardware decoding,CPU cores,Memory,Screen');
  // ---- «Play when opened» off: a start that is ready and paused waits for the play button (no kick, no start failure)
  { const R = await load('player/recovery.ts');
    const run60 = (openedPaused) => { let now = 0; const r = new R.Recovery({ now: () => now, network: true, startupMs: 20_000, openedPaused }); const steps = [];
      for (let i = 0; i < 60; i++) { now += 1000; const s = r.tick({ pos: 0, buffered: 30, readyState: 4, paused: true, waiting: false, hidden: false }); if (s) steps.push(s.do); } return steps; };
    ok('recovery: opened paused on purpose, 60 s ready and paused — nothing done', run60(true).length === 0, run60(true));
    ok('recovery: a normal start paused at its first frame is still kicked', run60(false).includes('kick') || run60(false).includes('fail'), run60(false)); }
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
