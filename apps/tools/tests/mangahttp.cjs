// node tests/mangahttp.cjs — the page's side of the manga engine (src/manga/httpEngine.ts) without a shell: what it asks
// of a made-up server and makes of the answers, the pack fetched first, an engine that has ended, a site's page and the
// sites that wait. Then the real program, when it has been built here (core/kt-manga :engine-desktop:installDist): with no
// repositories, so that nothing is asked of anybody.
const http = require('http'); const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process'); const esbuild = require('esbuild');
const ROOT = path.join(__dirname, '..'); let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 120000).unref();
const fake = { name: 'fake', setup(b) {
  b.onResolve({ filter: /\/packs$/ }, (a) => (a.importer.endsWith('httpEngine.ts') ? { path: 'packs', namespace: 'fake' } : undefined)); b.onResolve({ filter: /\/pageBar$/ }, () => ({ path: 'bar', namespace: 'fake' })); b.onResolve({ filter: /player\/prefs$/ }, () => ({ path: 'phone', namespace: 'fake' })); b.onLoad({ filter: /^phone$/, namespace: 'fake' }, () => ({ contents: 'export const isPhone = () => false;' })); b.onResolve({ filter: /\/nameFeed$/ }, () => ({ path: 'feed', namespace: 'fake' })); b.onLoad({ filter: /^feed$/, namespace: 'fake' }, () => ({ contents: 'export const hearEngine = () => undefined;' }));
  b.onLoad({ filter: /^packs$/, namespace: 'fake' }, () => ({ contents: 'export const packsToFetch = (n) => globalThis.__packs.want(n); export const fetchPacks = (l, p) => globalThis.__packs.get(l, p);' }));
  b.onLoad({ filter: /^bar$/, namespace: 'fake' }, () => ({ contents: 'export const pageBar = (site, words, leave) => { globalThis.__bar = { site, words, leave, open: true }; return { bottom: () => 100, chose: () => globalThis.__bar.said ?? {}, close() { globalThis.__bar.open = false; } }; };' }));
} };
const load = async (f) => { const out = await esbuild.build({ entryPoints: [path.join(ROOT, f)], bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [fake], define: { __APP_VERSION__: '"0.28.3"' }, logLevel: 'error', loader: { '.woff2': 'empty', '.ttf': 'empty' } }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const kind = async (p) => { try { await p; return 'answered'; } catch (e) { return e.kind ?? e.name; } };

(async () => {
  const win = new EventTarget(); let told = 0; win.addEventListener('mangaWaiting', () => told++);
  const kept = new Map(); const localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); }, key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
  Object.assign(globalThis, { window: win, devicePixelRatio: 1.5, localStorage, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), document: Object.assign(new EventTarget(), { documentElement: { classList: { contains: () => false }, lang: 'en', dir: 'ltr' } }) });
  const asked = []; const answers = {}; const KEY = 'the-key';
  const server = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }).on('end', () => {
    const at = q.url.slice(1); if (q.headers['x-key'] !== KEY) { r.writeHead(403); return r.end('{}'); }
    const body = JSON.parse(b || '{}'); asked.push([at, body]); const a = answers[at]; const v = typeof a === 'function' ? a(body) : a ?? { ok: true };
    if (v.hang) return; r.writeHead(v.error ? 500 : 200, { 'content-type': 'application/json' }); r.end(JSON.stringify(v));
  }); });
  const listen = () => new Promise((d) => server.listen(0, '127.0.0.1', d)); await listen();

  const M = await load('src/manga/httpEngine.ts'); const did = []; let door = () => ({ port: server.address().port, key: KEY }); let page = async () => ({ passed: true });
  const desk = { mangaStart: async (o) => { did.push(['start', o]); const d = door(); if (typeof d === 'string') throw new Error(d); return d; }, mangaStop: async () => { did.push(['stop']); }, mangaPage: async (o) => { did.push(['page', o]); return page(o); }, mangaPageClose: async () => { did.push(['close']); } };
  globalThis.__packs = { want: async () => { did.push(['want']); return [{ n: 'manga' }]; }, get: async (l, p) => { did.push(['get']); p(0, 5, 10); p(0, 10, 10); } };
  const E = M.httpEngine(M.deskShell(desk));

  const parts = []; await E.start((x) => parts.push(x));
  ok('the pack first, then the program, which is told as whom the browser goes', did.map((x) => x[0]).join() === 'want,get,start' && parts.join() === '0.5,1' && did[2][1].ua === navigator.userAgent && did[2][1].version === '0.28.3' && did[2][1].code === 2803, [did, parts]);
  await E.start(); ok('started once', did.length === 3);
  answers.sources = [{ id: '1' }]; ok('its sources', (await E.sources())[0].id === '1');
  await E.search('9007199254740993', 'one', 2, [{ kind: 'text', name: 'a', state: 'b' }]); await E.pages('1', '/c/1'); await E.setPref('1', 'k', ['a']); await E.setRepo('own1', { on: false }); await E.addRepo('https://a.example/index.pb', 'ff');
  ok('what is asked', JSON.stringify(asked.filter((x) => x[0] !== 'health').slice(1)) === JSON.stringify([['search', { sourceId: '9007199254740993', q: 'one', page: 2, filters: [{ kind: 'text', name: 'a', state: 'b' }] }], ['pages', { sourceId: '1', chapterUrl: '/c/1' }], ['setPref', { sourceId: '1', key: 'k', value: ['a'] }], ['setRepo', { id: 'own1', on: false }], ['addRepo', { url: 'https://a.example/index.pb', key: 'ff' }]]), asked);

  // What goes wrong.
  answers.lookRepo = { error: { kind: 'untrusted', message: 'signed by another', detail: { repo: 'key-changed' } } };
  try { await E.lookRepo('https://a.example/'); ok('a fault is thrown', false); } catch (e) { ok('a fault with its kind and what is wrong with the repository', e.name === 'EngineError' && e.kind === 'untrusted' && e.detail.repo === 'key-changed' && e.message === 'signed by another', e); }
  answers.popular = { hang: true }; const c = new AbortController(); const p = kind(E.popular('1', 1, c.signal)); setTimeout(() => c.abort(), 100); ok('a question that nobody waits for is left', (await p) === 'AbortError');
  ok('nor asked at all when it was left before', (await kind(E.popular('1', 1, AbortSignal.abort()))) === 'AbortError');

  // A site that wants to see its reader.
  const no = { error: { kind: 'needs-page', message: 'the site asks', detail: { url: 'https://www.site.example/list', ua: 'W/1' } } }; answers.latest = no; answers.site = (b) => ({ url: b.url || 'https://www.site.example/list', ua: 'W/1', waits: true });
  ok('the site asks for its reader', (await kind(E.latest('1', 1))) === 'needs-page' && told === 1); await kind(E.latest('1', 2)); await kind(E.latest('2', 1)); ok('said once, not for every question and source', told === 1, told);
  ok('nothing opens by itself', !did.some((x) => x[0] === 'page'));
  const words = { line: 'site.example wants to see you', note: '', close: 'Close', other: 'Read it elsewhere (2)' }; did.length = 0; page = async () => { globalThis.__bar.said = { other: true }; return { passed: false }; };
  let r = await E.openPage('1', 'https://www.site.example/list', words);
  ok('its page is shown as the browser that was refused, below what the app says', JSON.stringify(did) === JSON.stringify([['page', { url: 'https://www.site.example/list', ua: 'W/1', waits: true, line: words.line, top: 150 }]]) && __bar.site === 'site.example' && __bar.words.other === words.other, did);
  ok('another extension chosen there: not passed, and the bar is gone', r.other === true && r.passed === false && !__bar.open && told === 1, r);
  page = async () => ({ passed: true, on: ['.site.example'] }); r = await E.openPage('1', ''); ok('let through: said, with how far the pass reaches', r.passed && r.on[0] === '.site.example' && told === 2, [r, told]);
  await kind(E.latest('1', 1)); ok('it asks again: said again', told === 3); answers.latest = { items: [], more: false }; await E.latest('1', 1); ok('it answers again without a page: said too', told === 4, told);
  answers.latest = no; await kind(E.latest('1', 1)); await E.forgetSite('site.example'); ok('forgotten', told === 6 && asked.at(-1)[0] === 'forgetSite' && asked.at(-1)[1].host === 'site.example', told);
  // A check that looks like any other page from outside: the window is told how to know that the reader is through.
  const guard = { kind: 'made-up', who: 'self', asks: 'work' }; answers.site = () => ({ url: 'https://www.site.example/list', ua: 'W/1', waits: true, sure: false, passes: ['made-pass'], check: guard }); page = async () => ({ passed: true, on: ['.site.example'] }); did.length = 0; await E.openPage('1', '');
  ok('the window hears that a page alone says nothing, and which cookie does', did[0][1].sure === false && did[0][1].passes[0] === 'made-pass', did);
  answers.latest = { error: { ...no.error, detail: { ...no.error.detail, check: guard } } }; const saw = await E.latest('1', 1).catch((e) => e); ok('which check it is comes with the refusal', saw.detail.check.asks === 'work' && saw.detail.check.who === 'self', saw.detail);
  answers.stopped = [{ host: 'site.example', why: 'country', sourceIds: ['1'] }]; ok('sites with nothing to pass are asked for apart', (await E.stopped())[0].why === 'country'); answers.latest = no;
  page = async () => { throw new Error('no window'); }; await kind(E.openPage('1', '')); ok('a page that cannot be shown leaves no bar behind', !__bar.open); await E.closePage(); ok('the page is taken away', did.at(-1)[0] === 'close');

  // For adults or not: told at the start, and when it changes.
  M.tellAdult(true); await new Promise((d) => setTimeout(d, 50)); ok('the switch for adults is told', asked.at(-1)[0] === 'options' && asked.at(-1)[1].adult === true, asked.at(-1)); M.tellAdult(true);

  // It ended by itself: started again, once, and the question is asked there.
  const old = server.address().port; const dead = await new Promise((d) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => d(n)); }); });
  let starts = 0; const E2 = M.httpEngine(M.deskShell({ ...desk, mangaStart: async (o) => { starts++; ok(`start ${starts} knows about adults`, o.adult === true); return { port: starts === 1 ? dead : old, key: KEY }; } })); ok('an engine that has ended is started again', (await E2.sources())[0].id === '1' && starts === 2, starts);
  const E3 = M.httpEngine(M.deskShell({ ...desk, mangaStart: async () => ({ port: dead, key: KEY }) })); ok('one that cannot be reached is said to have crashed', (await kind(E3.sources())) === 'crashed');
  const E4 = M.httpEngine(M.deskShell({ ...desk, mangaStart: async () => { throw new Error('noPack'); } })); globalThis.__packs.want = async () => { throw new Error('HTTP 404'); };
  ok('a question alone fetches nothing', (await kind(E4.sources())) === 'no-engine'); ok('no pack and no way to it', (await kind(E4.start())) === 'network');
  globalThis.__packs.want = async () => { throw new Error('cancelled'); }; ok('the reader stopped the download', (await kind(E4.start())) === 'AbortError');
  globalThis.__packs.want = async () => []; let falls = true; const tries = []; const E5 = M.httpEngine(M.deskShell({ ...desk, mangaStart: async (o) => { tries.push(!!o.again); if (falls && !o.again) throw new Error('tooOften'); return { port: old, key: KEY }; } }));
  ok('ended over and over: left alone', (await kind(E5.sources())) === 'no-engine' && (await kind(E5.sources())) === 'no-engine' && tries.join() === 'false,false', tries); falls = false; await E5.start(); await E5.stop(); await E5.start(); ok('until its reader tries again, once', tries.slice(2).join() === 'true,false', tries);
  await E.stop(); ok('ended', did.at(-1)[0] === 'stop');

  // Put in its place only where a shell has it, and never over another one.
  const H = await load('src/manga/engineHere.ts'); H.putEngine(); ok('no shell, no engine', globalThis.__ktMangaEngine === undefined);
  const tick = () => new Promise((d) => setTimeout(d, 20));
  globalThis.kurokawaTools = { ...desk, os: 'linux', packStatus: async () => ({ manga: { version: null } }) }; H.putEngine(); await tick(); ok('a computer its pack is not made for: no engine', globalThis.__ktMangaEngine === undefined);
  globalThis.kurokawaTools.packStatus = async () => ({ manga: { version: '21-a' } }); H.putEngine(); await tick(); ok('unless the pack was put there', !!globalThis.__ktMangaEngine); delete globalThis.__ktMangaEngine;
  globalThis.kurokawaTools = { ...desk, os: 'windows' }; H.putEngine(); const put = globalThis.__ktMangaEngine; ok('put in its place, and answers', (await put.sources())[0].id === '1' && (await kind(put.lookRepo('x'))) === 'untrusted'); H.putEngine(); ok('never over another one', globalThis.__ktMangaEngine === put);
  did.length = 0; await put.stop(); await put.sources(); const adults = did.filter((x) => x[0] === 'start').map((x) => x[1].adult); ok('it begins knowing whether the reader sees what is for adults', adults.length === 1 && adults[0] === false, adults);

  // The real program.
  const lib = path.join(ROOT, 'core/kt-manga/engine-desktop/build/install/engine-desktop/lib'); const java = process.env.JAVA_HOME_21_X64 ? path.join(process.env.JAVA_HOME_21_X64, 'bin/java') : 'java';
  if (!fs.existsSync(lib)) console.log('SKIP the real program: not built here');
  else {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'kt-manga-')); const env = { ...process.env }; for (const k of ['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS']) delete env[k];
    const child = spawn(java, ['-Djava.awt.headless=true', '-cp', path.join(lib, '*'), 'app.kurokawa.manga.desk.MainKt'], { env, stdio: ['pipe', 'pipe', 'ignore'] }); const over = new Promise((d) => child.on('exit', d));
    child.stdin.write(JSON.stringify({ data: path.join(dir, 'd'), cache: path.join(dir, 'c'), ua: 'W/1', version: '0.28.0', code: 2800, repos: [] }) + '\n');
    const line = await new Promise((d) => { let s = ''; child.stdout.on('data', (x) => { s += x; if (s.includes('\n')) d(s); }); child.on('exit', () => d('')); });
    const R = M.httpEngine(M.deskShell({ ...desk, mangaStart: async () => JSON.parse(line) }));
    ok('the real program: nothing here yet', (await R.sources()).length === 0 && (await R.repos()).length === 0 && (await R.waiting()).length === 0);
    ok('the real program: a source that is not there', (await kind(R.popular('5', 1))) === 'gone'); ok('the real program: no secure address, no look', (await kind(R.lookRepo('http://site.example/index.pb'))) !== 'answered');
    const { port, key } = JSON.parse(line); const raw = (at, path, body) => fetch(`http://127.0.0.1:${at}/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-key': key }, ...(body && { body: JSON.stringify(body) }) }).then(async (r) => ({ status: r.status, said: await r.json() }));
    const h = (await raw(port, 'health')).said; ok('the real program: three ports for questions, the first is the one it began with', h.ok === true && h.ports.length === 3 && h.ports[0] === port && new Set([...h.ports, h.covers, h.pages]).size === 5, h);
    ok('the real program: all three answer', (await Promise.all(h.ports.map((n) => raw(n, 'sources')))).every((r) => r.status === 200 && r.said.length === 0));
    ok('the real program: nothing to fetch ahead', JSON.stringify((await raw(port, 'ahead', { ids: ['5'] })).said) === '{"ready":0,"left":0,"failed":0}'); ok('the real program: what is not there cannot be chosen', (await raw(port, 'pin', { pkg: 'a.b.c', id: 'own1' })).said.error.kind === 'gone');
    const no = (await raw(port, 'popular', { sourceId: '5' })).said.error; ok('the real program: whose trouble, and what was asked', no.detail.about === 'package' && no.detail.ask === 'list', no);
    child.stdin.end(); ok('the real program ends with the app', (await over) === 0); fs.rmSync(dir, { recursive: true, force: true });
  }
  server.closeAllConnections(); server.close();
  console.log(fails ? `mangahttp: ${fails} FAILED` : 'mangahttp: passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack ?? e)); process.exit(1); });
