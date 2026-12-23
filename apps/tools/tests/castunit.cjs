// Casting to a television, the parts of the page's side without a screen (src/cast/subs.ts, video.ts), in plain node: which
// subtitle a television is given — the one chosen before the start, the language or the «off» of the episode before it,
// the source's own default, the reader's languages — and what the rest of the app hears of a video played there.
//   node tests/castunit.cjs
'use strict';
const assert = require('node:assert/strict'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os');
const esbuild = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let n = 0; const ok = (what) => { n++; console.log(`ok ${n} - ${what}`); };
const srt = (x) => `1\n00:00:01,000 --> 00:00:02,000\n${x}\n`; const bytes = (x) => new TextEncoder().encode(x);

(async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kt-castunit-')), 'm.mjs');
  await esbuild.build({ stdin: { contents: "export * from './cast/subs'; export * from './cast/video';", resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'browser', outfile: out, logLevel: 'error', loader: { '.css': 'text', '.svg': 'text', '.ttf': 'empty', '.woff2': 'empty', '.wasm': 'empty' } });
  const store = new Map(); const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'en', languages: ['en'], userAgent: 'node' }, configurable: true });
  Object.assign(globalThis, { window: globalThis, localStorage: ls, sessionStorage: ls, location: { hash: '', href: 'http://127.0.0.1/', protocol: 'http:' }, addEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }), document: { documentElement: { classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, dataset: {} }, addEventListener: () => {}, querySelector: () => null, getElementById: () => null } });
  const M = await import(out);

  /* ---------- the subtitle ---------- */
  const file = (name, lang, x, isDefault) => ({ url: `blob:${name}`, name, lang, isDefault, x }); const files = [file('a.en.srt', 'en', 'Hello', true), file('a.ar.srt', 'ar', 'مرحبًا'), file('a.fr.srt', 'fr', 'Salut')];
  globalThis.fetch = async (u) => ({ arrayBuffer: async () => bytes(srt(files.find((f) => f.url === u).x)).buffer });
  const src = (more = {}) => ({ url: 'http://127.0.0.1:1/x', name: 'Show 02', subtitles: files, ...more }); const shown = (r) => (r.on < 0 ? null : r.list[r.on].lang);
  let r = await M.subsOf(src(), ['ar', 'en']); assert.equal(r.list.length, 3); assert.equal(shown(r), 'en'); assert.match(r.list[1].vtt, /^WEBVTT\n\n00:00:01\.000 --> 00:00:02\.000\nمرحبًا/); ok("the source's own default is shown");
  r = await M.subsOf(src({ subtitles: files.map((f) => ({ ...f, isDefault: false })) }), ['ar', 'en']); assert.equal(shown(r), 'ar'); ok("without one, the reader's first language");
  r = await M.subsOf(src(), ['ar'], undefined, { off: false, lang: 'fr' }); assert.equal(shown(r), 'fr'); ok('the next episode keeps the language of the one before it');
  r = await M.subsOf(src(), ['ar'], undefined, { off: true }); assert.equal(r.on, -1); assert.equal(r.list.length, 3); ok('…or none, with the list still there to choose from');
  r = await M.subsOf(src({ picked: { file: { name: 'mine.srt', bytes: bytes(srt('Bonjour')), lang: 'fr' } } }), ['ar'], undefined, { off: true, lang: 'en' }); assert.equal(r.on, 0); assert.match(r.list[0].srt, /Bonjour/); assert.equal(r.list.length, 4); ok('one chosen before the start wins over all of it');
  r = await M.subsOf(src({ picked: { off: true } }), ['ar']); assert.equal(r.on, -1); ok('«without subtitles» chosen before the start is kept');
  r = await M.subsOf(src({ picked: {} }), ['ar', 'en']); assert.equal(shown(r), 'en'); ok('nothing chosen there: as without the question');
  const had = { list: [M.tvSub({ name: 'x.ass', lang: 'ara', cues: [{ start: 1, end: 2, text: '<i>a</i> & b' }] }, 0.5)], on: 0 }; r = await M.subsOf(src({ picked: { off: true } }), ['en'], had, { off: true }); assert.equal(r.on, 0); assert.equal(r.list.length, 1); assert.match(r.list[0].vtt, /00:00:01\.500 --> 00:00:02\.500\na &amp; b/); ok('sent from the player: what was on there, with its timing, styles left out');

  /* ---------- the video ---------- */
  const said = []; const told = []; const v = new M.CastVideo({ play: () => told.push('play'), pause: () => told.push('pause'), seek: (s) => told.push(`seek ${s}`) }, 40, 0);
  for (const e of ['loadedmetadata', 'durationchange', 'play', 'playing', 'pause', 'waiting', 'ended']) v.addEventListener(e, () => said.push(e));
  const st = (state, pos, dur = 100) => ({ state, pos, dur, volume: null }); v.feed(st('loading', 40)); assert.ok(v.stalled && !v.paused); assert.equal(v.currentTime, 40); v.feed(st('playing', 41)); assert.deepEqual(said, ['durationchange', 'play', 'waiting', 'loadedmetadata', 'playing']); ok('a start is told as a player tells it');
  said.length = 0; v.pause(); assert.deepEqual(told, ['pause']); v.feed(st('paused', 42)); assert.deepEqual(said, ['pause']); void v.play(); v.currentTime = 500; assert.deepEqual(told, ['pause', 'play', 'seek 99']); ok('pause, play and a jump are sent there, a jump past the end kept inside');
  said.length = 0; v.feed(st('ended', 100)); assert.ok(v.ended && v.paused); assert.equal(v.currentTime, 100); assert.ok(said.includes('ended')); ok('and its end');
  for (const [title, label, want] of [['The Show', 'The Show · S01E03', 'S01E03'], ['One', 'One-Punch Man - 2', 'One-Punch Man - 2'], ['The Show', 'Another - 1', 'Another - 1'], ['', 'x.mkv', 'x.mkv']]) assert.equal(M.nextLabel(title, label), want); ok('the next one is named by its episode, the show standing above it');
  fs.rmSync(path.dirname(out), { recursive: true, force: true }); console.log(`castunit: ${n} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
