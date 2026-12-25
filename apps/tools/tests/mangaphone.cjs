// node tests/mangaphone.cjs — the page's side of the manga engine on an Android phone (src/manga/shellAndroid.ts,
// engineHere.ts, packs.ts): what it asks of the app's plugin and makes of its answers. A made-up plugin and server; the
// app's own side is in native/android (KtManga, KtMangaService) and core/kt-manga/engine-android.
const http = require('http'); const path = require('path'); const esbuild = require('esbuild');
const ROOT = path.join(__dirname, '..'); let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 60000).unref();
const fake = { name: 'fake', setup(b) {
  b.onResolve({ filter: /\/packs$/ }, (a) => (a.importer.endsWith('httpEngine.ts') ? { path: 'packs', namespace: 'fake' } : undefined)); b.onResolve({ filter: /\/browserData$/ }, () => ({ path: 'dress', namespace: 'fake' }));
  b.onLoad({ filter: /^packs$/, namespace: 'fake' }, () => ({ contents: 'export const packsToFetch = (n) => globalThis.__packs.want(n); export const fetchPacks = (l, p) => globalThis.__packs.get(l, p);' }));
  b.onLoad({ filter: /^dress$/, namespace: 'fake' }, () => ({ contents: 'export const browserDress = async () => ({ words: { back: "Back" }, look: { dark: true } });' }));
} };
const build = async (entry) => { const out = await esbuild.build({ ...entry, bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [fake], define: { __APP_VERSION__: '"0.28.3"' }, loader: { '.css': 'text' }, logLevel: 'error' }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const kind = async (p) => { try { await p; return 'answered'; } catch (e) { return e.kind ?? e.name; } };
const agent = (v) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: `Mozilla/5.0 (Linux; Android ${v}; Phone) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36`, language: 'en', languages: ['en'] } });

(async () => {
  const kept = new Map(); const localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); }, key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
  const win = new EventTarget(); Object.assign(globalThis, { window: win, localStorage, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), document: Object.assign(new EventTarget(), { documentElement: { classList: { contains: () => false }, lang: 'en' } }) }); win.localStorage = localStorage;
  const asked = []; const answers = { sources: [{ id: '1', name: 'One' }] };
  const server = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }).on('end', () => { const at = q.url.slice(1); asked.push([at, JSON.parse(b || '{}')]); const v = answers[at] ?? { ok: true }; if (v === 'gone') { r.destroy(); return; } r.writeHead(v.error ? 500 : 200, { 'content-type': 'application/json' }); r.end(JSON.stringify(v)); }); });
  await new Promise((d) => server.listen(0, '127.0.0.1', d)); const did = []; let start = () => ({ port: server.address().port, key: 'k' }); let page = () => ({ passed: true });
  const plugin = { mangaStart: async (o) => { did.push(['start', o]); const d = start(); if (typeof d === 'string') throw new Error(d); return d; }, mangaStop: async (o) => { did.push(['stop', o]); }, mangaPage: async (o) => { did.push(['page', o]); return page(); }, mangaPageClose: async () => { did.push(['close']); }, packStatus: async () => ({ abi: 'arm64-v8a' }) };
  win.Capacitor = { Plugins: { KurokawaTools: plugin } }; globalThis.__packs = { want: async (n) => { did.push(['want', n]); return [{ n: 'manga' }]; }, get: async () => { did.push(['get']); } };

  // Where it is, and where it is not.
  agent('7.1.2'); const All = await build({ stdin: { contents: "export * as H from './src/manga/engineHere'; export * as P from './src/packs'; export * as E from './src/manga/engine'; export * as J from './src/manga/jobsNative'; export { phoneTooOld } from './src/manga/phoneAge';", resolveDir: ROOT, loader: 'ts' } }); const { H, P, J, phoneTooOld } = All;
  H.putEngine(); ok('Android 7: no engine, and said so', phoneTooOld() === 7 && globalThis.__ktMangaEngine === undefined && !P.packNames().includes('manga'));
  agent('8.0.0'); ok('Android 8: its pack is one of the phone’s', phoneTooOld() === 0 && P.packNames().includes('manga'), P.packNames());
  /* (its one timer, let run by the test's own time) */ let due = null; win.setTimeout = (f, ms) => { due = { at: Date.now() + ms, f }; return 0; }; globalThis.location = { hash: '#/manga' }; H.putEngine(); const E = globalThis.__ktMangaEngine; ok('put in its place, and nothing asked yet', !!E && did.length === 0);
  ok('it answers', (await E.sources())[0].id === '1' && did.map((x) => x[0]).join() === 'start' && did[0][1].ua === navigator.userAgent && did[0][1].version === '0.28.3' && did[0][1].code === 2803 && !('again' in did[0][1]), did);
  delete win.Capacitor.Plugins.KurokawaTools; ok('a browser is no old phone', phoneTooOld() === 0 && !P.packNames().includes('manga')); win.Capacitor.Plugins.KurokawaTools = plugin;

  // What is for adults: the engine is told before it is asked anything, and runs none of their sources while they are off.
  ok('off, until the reader says otherwise', did[0][1].adult === false, did[0][1]);
  asked.length = 0; localStorage.setItem('kt.manga.prefs', JSON.stringify({ adult: true })); win.dispatchEvent(new Event('kt-manga-prefs')); await E.popular('1', 1);
  ok('switched on: told first, then asked', asked.map((x) => x[0]).join() === 'options,popular' && asked[0][1].adult === true && did.at(-1)[1].adult === true, asked);
  asked.length = 0; localStorage.setItem('kt.manga.prefs', JSON.stringify({ adult: false })); win.dispatchEvent(new Event('kt-manga-prefs')); await E.popular('1', 1);
  ok('and off again', asked.map((x) => x[0]).join() === 'options,popular' && asked[0][1].adult === false && did.at(-1)[1].adult === false, asked);

  // The page was left and its engine may still run for its downloads: that one is told, and nothing is started.
  await E.stop(); did.length = asked.length = 0; const flip = (on) => { localStorage.setItem('kt.manga.prefs', JSON.stringify({ adult: on })); win.dispatchEvent(new Event('kt-manga-prefs')); };
  flip(true); await new Promise((d) => setTimeout(d, 20)); ok('told without being started', did.length === 1 && did[0][0] === 'start' && did[0][1].told === true && did[0][1].adult === true && !asked.length, did);
  flip(false); await E.sources(); ok('and started as it is now', !('told' in did.at(-1)[1]) && did.at(-1)[1].adult === false, did);
  // The same before the page has asked anything at all in this run of the app.
  delete globalThis.__ktMangaEngine; const Two = await build({ stdin: { contents: "export * as H from './src/manga/engineHere';", resolveDir: ROOT, loader: 'ts' } }); const mine = win.setTimeout; win.setTimeout = () => 0; Two.H.putEngine(); win.setTimeout = mine; did.length = 0;
  flip(true); await new Promise((d) => setTimeout(d, 100)); ok('also when nothing was asked yet', did.filter((x) => x[1].told && x[1].adult === true).length >= 1 && did.every((x) => x[1].told || x[1].adult === true), did); flip(false); await new Promise((d) => setTimeout(d, 20)); globalThis.__ktMangaEngine = E; await E.sources();

  // A site's page: a screen of the app over this one.
  answers.site = { url: 'https://site.example/list', ua: 'A/1', waits: true, sure: false, passes: ['cf_clearance'] }; answers.latest = { error: { kind: 'needs-page', message: 'the site asks', detail: { url: 'https://site.example/list', ua: 'A/1' } } }; did.length = 0;
  ok('the site asks for its reader', (await kind(E.latest('1', 1))) === 'needs-page' && did.length === 0);
  page = () => ({ passed: false, other: true }); const words = { line: 'site.example wants to see you', close: 'Close', other: 'Read it elsewhere (2)' }; let r = await E.openPage('1', 'https://site.example/list', words);
  ok('its page is shown with the app’s words and dress', did.length === 1 && did[0][0] === 'page' && JSON.stringify(did[0][1]) === JSON.stringify({ url: 'https://site.example/list', ua: 'A/1', waits: true, sure: false, passes: ['cf_clearance'], words, dress: { words: { back: 'Back' }, look: { dark: true } } }), did);
  ok('another extension chosen there', r.other === true && r.passed === false, r); await E.closePage(); ok('taken away', did.at(-1)[0] === 'close');

  // What goes wrong at the start.
  await E.stop(); did.length = 0; start = () => 'noPack'; ok('a question alone fetches nothing', (await kind(E.sources())) === 'no-engine' && did.map((x) => x[0]).join() === 'start', did);
  start = () => ({ port: server.address().port, key: 'k' }); did.length = 0; await E.start(); ok('the pack, when the section is opened', did.map((x) => x[0]).join() === 'want,get,start' && did[0][1].join() === 'manga', did);
  await E.stop(); start = () => 'tooOften'; did.length = 0; ok('ended over and over: left alone', (await kind(E.sources())) === 'no-engine' && !did[0][1].again);
  start = () => ({ port: server.address().port, key: 'k' }); did.length = 0; await E.start(); ok('until its reader tries again', did.at(-1)[1].again === true, did); await E.stop(); await E.start(); ok('once', !('again' in did.at(-1)[1]));
  start = () => 'the web view is not here'; await E.stop(); ok('anything else is a crash', (await kind(E.sources())) === 'crashed'); start = () => ({ port: server.address().port, key: 'k' });
  did.length = 0; await E.wipe(); ok('all of it wiped', JSON.stringify(did) === JSON.stringify([['stop', { wipe: true }]]), did);

  // Nobody needs it: let go, for the phone's memory.
  const clock = Date.now; let later = 0; Date.now = () => clock() + later; const after = async (min) => { did.length = 0; for (let i = 0; i < min; i++) { later += 60_000; if (due && due.at <= Date.now()) { const { f } = due; due = null; f(); } } await new Promise((d) => setTimeout(d, 20)); return did.map((x) => x[0]).join(); };
  await E.sources(); ok('while the section is on the screen it stays', (await after(30)) === ''); const leave = (to) => { const e = new Event('hashchange'); e.oldURL = `http://localhost/${location.hash}`; location.hash = to; win.dispatchEvent(e); }; leave('#/'); ok('and for five minutes after', (await after(4)) === '');
  ok('then it is let go', (await after(2)) === 'stop', did); did.length = 0; ok('and started again by the next question', (await E.sources())[0].id === '1' && did.map((x) => x[0]).join() === 'start', did);
  // The app out of sight: no timer at all (the phone frees what it wants by itself); in sight again, what is due is done.
  const sight = (on) => { document.hidden = !on; document.dispatchEvent(new Event('visibilitychange')); }; due = null; sight(false); ok('out of sight nothing of it ticks', due === null && (await after(30)) === ''); sight(true); await new Promise((d) => setTimeout(d, 20)); ok('in sight again it is let go at once', did.length > 0 && did.every((x) => x[0] === 'stop') && due !== null, did);
  // Let go behind the app by its own service, while the section was on the screen: there again before anything is asked, and only then.
  location.hash = '#/manga/read/1'; await E.sources(); const wait = () => new Promise((d) => setTimeout(d, 60)), dead = http.createServer((q, r) => r.destroy()); await new Promise((d) => dead.listen(0, '127.0.0.1', d)); const alive = start;
  did.length = asked.length = 0; sight(false); later += 20_000; sight(true); await wait(); ok('back at once: nothing is asked', !asked.length && !did.length, [asked, did]);
  start = () => ({ port: dead.address().port, key: 'old' }); await E.stop(); await E.start(); start = () => ({ port: alive().port, key: 'new' }); did.length = asked.length = 0;
  sight(false); later += 60_000; ok('nothing of the page starts it behind the app', !did.length); sight(true); await wait(); ok('back after a minute: started again by the page itself', did.length > 0 && did.every((x) => x[0] === 'start') && asked.some((x) => x[0] === 'waiting'), [did, asked]);
  did.length = 0; ok('and the next question finds it', (await E.sources())[0].id === '1' && !did.length, did); location.hash = '#/'; sight(false); later += 60_000; asked.length = 0; sight(true); await wait(); ok('another section on the screen: not asked', !asked.length, asked); start = alive; dead.close(); Date.now = clock;

  // Gone in the middle of a question, and again: a fault of the engine, by its name.
  answers.popular = 'gone'; let n = 0; start = () => ({ port: server.address().port, key: `k${++n}` }); ok('it ends over a question, twice', (await kind(E.popular('1', 1))) === 'crashed'); delete answers.popular;

  // The downloads: one shape for both, here by the plugin.
  ok('an app without them', J.jobsNative() === null); let heard = null; const got = [];
  Object.assign(plugin, { mangaJobAdd: async (o) => { did.push(['add', o]); }, mangaJobPause: async () => {}, mangaJobResume: async () => {}, mangaJobRemove: async () => {}, mangaJobList: async () => ({ jobs: [{ id: 'a' }] }), addListener: (ev, f) => { heard = [ev, f]; return { remove: () => { heard = null; } }; } });
  const N = J.jobsNative(); const off = N.onMangaJob((e) => got.push(e)); await new Promise((d) => setTimeout(d, 5)); ok('what changes is heard as «mangaJob»', heard?.[0] === 'mangaJob' && (heard[1]({ jobs: [{ id: 'a' }] }), got.length === 1)); off(); ok('and no longer', heard === null);
  await N.mangaJobAdd({ options: { atOnce: 2 } }); ok('and what is asked goes on as it is', did.at(-1)[0] === 'add' && did.at(-1)[1].options.atOnce === 2 && (await N.mangaJobList()).jobs.length === 1);

  server.closeAllConnections(); server.close(); console.log(fails ? `mangaphone: ${fails} FAILED` : 'mangaphone: passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack ?? e)); process.exit(1); });
