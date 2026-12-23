// node tests/videonext.cjs: what happens after a video download fails, one table for the phone (KtVideoNext.java), the
// computer (core/kt-core/src/videonext.rs) and what the page says and offers (src/video/errors.ts, src/downloads/errors.ts):
// the native rows are the same word for word; over the same lines of yt-dlp (videonext-cases.txt) a check, a private
// video, a country or a protected one never offers «Try again» on its card; the room a download needs; the line of a
// video whose site asked to slow down; what the page tells the shells' queue. No browser, no network, nothing real.
const fs = require('node:fs'); const path = require('node:path'); const esbuild = require('esbuild');
const ROOT = path.join(__dirname, '..'); const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const rows = (src, from, to, re) => { const a = src.indexOf(from); return [...src.slice(a, src.indexOf(to, a)).matchAll(re)].map((m) => [m[1], m[2]]); };

const rs = rows(read('core/kt-core/src/videonext.rs'), 'pub const TABLE', '\n];', /\("([a-z]+)", "([^"]+)"\)/g);
const java = rows(read('native/android/KtVideoNext.java'), 'String[][] TABLE', '\n    };', /\{ "([a-z]+)", "([^"]+)" \}/g);
ok(`the phone's and the computer's tables are the same (${rs.length} rows)`, rs.length > 10 && JSON.stringify(rs) === JSON.stringify(java), rs.map((r, i) => (JSON.stringify(r) === JSON.stringify(java[i]) ? null : i)).filter((i) => i !== null));

const store = new Map(); const noop = () => undefined;
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = Object.assign(globalThis, { addEventListener: noop, removeEventListener: noop, dispatchEvent: noop, matchMedia: () => ({ matches: false, addEventListener: noop }) });
globalThis.document = { documentElement: { classList: { contains: () => false, toggle: noop, add: noop, remove: noop }, style: { setProperty: noop, removeProperty: noop }, setAttribute: noop, dataset: {} }, addEventListener: noop, createElement: () => ({ style: {}, classList: { add: noop }, setAttribute: noop, append: noop }), head: { append: noop }, body: null, querySelector: () => null };
const entry = `export * as V from './src/video/errors'; export * as D from './src/downloads/errors'; export * as L from './src/downloads/live'; export { videoNeed } from './src/video/space'; export { applyVideoQueue } from './src/video/queue'; export { updateSettings } from './src/settings';`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', define: { 'import.meta.url': '"file:///x"' }, loader: { '.woff2': 'empty', '.ttf': 'empty' }, logLevel: 'error' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const { V, D, L, videoNeed, applyVideoQueue, updateSettings } = m.exports;

(async () => {
  await D.videoWords();
  const en = read('src/i18n/en.ts'); const cases = read('core/kt-core/src/videonext-cases.txt').split('\n').filter((l) => l && !/^(#|next |site )/.test(l)).map((l) => { const i = l.indexOf(' | '); return [l.slice(0, i), l.slice(i + 3)]; });
  ok('lines of yt-dlp to read', cases.length > 30, cases.length);
  // (What the page may offer for each kind; «stop asking» kinds never the same try again.)
  const MAY = { person: ['signIn', null], never: [null, 'retryLater'], limited: ['retryLater'], disk: ['retry'], name: ['retry'], engine: ['update'], changed: ['update', 'getDeno'], expired: ['update'], net: ['retry'], busy: ['retry'], after: ['retry'], other: ['retry'] };
  for (const shell of ['android', 'tauri']) {
    if (shell === 'tauri') { window.__KT_SHELL__ = 'tauri'; window.kurokawaTools = {}; }
    const wrong = []; const card = [];
    for (const [kind, line] of cases) {
      const e = V.videoError(line, shell); if (!MAY[kind].includes(e.action) || !new RegExp(`\\b${e.key}:`).test(en)) wrong.push([kind, line.slice(0, 60), e.kind, e.action]);
      const f = D.failureOf(line, 'video'); const own = kind === 'person' || (kind === 'never' && !/will begin|Unsupported/.test(line));
      if (own ? !(f?.noRetry && ['signIn', 'browser'].includes(f.step)) : !!f?.noRetry) card.push([kind, line.slice(0, 60), f]);
    }
    ok(`${shell}: every line's message and action fit what the queue does with it`, !wrong.length, wrong);
    ok(`${shell}: the card offers signing in or the page, and never «Try again», for what only the person can mend`, !card.length, card);
  }
  const step = (l) => D.failureOf(l, 'video');
  ok('a country and a protected video open the page; a check signs in', step('This video is not available from your location').step === 'browser' && step('This video is DRM protected').step === 'browser' && step('Sign in to confirm you’re not a bot').step === 'signIn');
  ok('a full disk and a name too long ask for another folder; yt-dlp that will not start, for its update', step('unable to write data: [Errno 28] No space left on device').step === 'chooseFolder' && step('File name too long').step === 'chooseFolder' && step('kt-video:nostart:yt-dlp').step === 'update');
  const MB = 1024 * 1024; const need = (xs) => Math.round(videoNeed(xs) / MB);
  ok('the room needed: the streams, the joined file beside them for one video at a time, a little more; unknown asks nothing', need([{ video: { expect: 100 * MB, args: ['-f', '137+140'] } }, { video: { expect: 300 * MB, args: ['-f', '137+140'] } }]) === 750 && need([{ video: { expect: 100 * MB, args: ['-f', '22'] } }]) === 150 && videoNeed([{ video: {} }]) === 0 && videoNeed(null) === 0);
  const at = Date.now() + 5 * 60000; const line = L.retryLine({ state: 'queued', retryWhy: 'limited', retryAt: at }, String);
  ok('a site that asked to slow down: its waiting video says until when', !!line && /slow down/.test(line) && /\d/.test(line.split('·')[1]) && L.retryLine({ state: 'queued', retryWhy: 'limited', retryAt: Date.now() - 1000 }, String) === null, line);
  let told = null; window.kurokawaTools = { configure: async (o) => { told = o; } }; updateSettings({ maxVideo: 4, videoLimit: 512000, ytChannel: 'stable', continueAfterKill: false }); await applyVideoQueue();
  ok('the queue is told the limit at once, the speed, the releases followed and whether to go on after a kill', told && told.maxVideo === 4 && told.videoLimit === 512000 && told.ytChannel === 'stable' && told.continueAfterKill === false, told);
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
