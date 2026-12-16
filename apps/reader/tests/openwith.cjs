// node tests/openwith.cjs [en|ar]: a file handed over by another app (Android «Open with» / share — src/native.ts
// launchUrl / handleUrl, main.ts), on an imitated Android phone (Capacitor's App and the Kurokawa plugin imitated as the
// shell gives them, the file read through readDocument):
//  1. a cold start with a file handed over: «Opening <name>…» from the first frame, the library never drawn before the
//     book, and the book open; Back leads to the library (the app put away, as for a book opened from another app);
//  2. the shell keeps the file until the page asks (KurokawaPlugin.takeOpened): asked late — the page slow to start —
//     it is still opened; asked again, nothing (opened once);
//  3. an older shell without takeOpened: the launch address (getLaunchUrl) opens it the same way;
//  4. a warm hand-over while another book is open: «Opening…» over it, never the library between, the new book open;
//  5. a file handed over that is not a book (a font): the screen goes, the app is usable;
//  6. a cold start with an address of the app's own (kurokawareader://open — words or a link shared, a sign-in's
//     return): the shell does not keep it (takeOpened answers nothing), the launch address is asked and it is followed;
//     a file the launch address still names after its copy was taken is not opened again.
// Fixtures are made up here. Screenshot (deviceScaleFactor 2) of the «Opening…» screen in KR_SHOTS when given.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const SHOTS = process.env.KR_SHOTS ? path.resolve(process.env.KR_SHOTS) : null;
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const txt = (tag) => Buffer.from(Array.from({ length: 40 }, (_, i) => `[${tag}-${i}] The ferryman rowed the empty boat across the grey lake and counted the lanterns on the far shore.`).join('\n\n')).toString('base64');
// The imitated shell. localStorage 't.docs' = { uri: { name, data } }; 't.pending' = the uri the shell keeps; 't.mode':
// 'keep' (takeOpened), 'old' (no takeOpened: getLaunchUrl), 'late' (takeOpened answers after 1.5 s).
const CAP = () => {
  window.__cap = {}; window.__trace = [];
  const docs = () => JSON.parse(localStorage.getItem('t.docs') || '{}');
  const mode = localStorage.getItem('t.mode') || 'keep';
  const launch = localStorage.getItem('t.pending');
  const take = () => { const u = localStorage.getItem('t.pending'); localStorage.removeItem('t.pending'); window.__taken = (window.__taken || 0) + 1; return u ? { url: u } : {}; };
  const Kurokawa = {
    setVolumeKeys: async () => undefined, setEdgeGuard: async () => ({ ok: true }), backAck: async () => undefined, repaint: async () => undefined, setImmersive: async () => undefined,
    docInfo: async ({ uri }) => { await new Promise((r) => setTimeout(r, 250)); const d = docs()[uri]; return d ? { name: d.name, size: atob(d.data).length, persistable: false } : null; },
    readDocument: async ({ uri }) => { await new Promise((r) => setTimeout(r, 150)); return { data: docs()[uri].data }; },
  };
  if (mode === 'keep') Kurokawa.takeOpened = async () => take();
  if (mode === 'late') Kurokawa.takeOpened = () => new Promise((r) => setTimeout(() => r(take()), 1500));
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
    App: { addListener: (ev, fn) => { window.__cap[ev] = fn; return Promise.resolve({ remove() {} }); }, getLaunchUrl: async () => (localStorage.getItem('t.launchUrl') ? { url: localStorage.getItem('t.launchUrl') } : mode === 'old' && launch ? { url: launch } : null), minimizeApp: async () => { window.__minimized = true; } },
    Kurokawa,
  } };
  // What is drawn, in order: the library, the «Opening…» screen, the book's text — each the first time it is seen.
  const seen = new Set(); let t0 = performance.now();
  window.__resetTrace = () => { seen.clear(); window.__trace.length = 0; t0 = performance.now(); };
  const look = () => {
    const mark = (k, on) => { if (on && !seen.has(k)) { seen.add(k); window.__trace.push([k, Math.round(performance.now() - t0)]); } };
    mark('library', !!document.querySelector('.library-view'));
    mark('opening', !!document.querySelector('.opening-file'));
    mark('book', !!document.querySelector('.reader-flow .kr-content p'));
  };
  new MutationObserver(look).observe(document, { childList: true, subtree: true });
};

const firstOf = (trace, k) => { const e = trace.find((x) => x[0] === k); return e ? e[1] : null; };
const shown = (p) => p.evaluate(() => { if (document.querySelector('.opening-file')) return 'opening'; const v = document.querySelector('.reader-view .reader-flow .kr-content p'); if (v && v.offsetParent) return 'book:' + (/\[(\w+)-/.exec(v.textContent) || [])[1]; return document.querySelector('.library-view') ? 'library' : '?'; });
const waitBook = (p, tag) => p.waitForFunction((tag) => { const v = document.querySelector('.reader-view .reader-flow .kr-content p'); return !document.querySelector('.opening-file') && v && v.textContent.includes(`[${tag}-`); }, tag, { timeout: 20000 });
const androidBack = async (p) => { await p.evaluate(() => window.__cap.backButton({ canGoBack: true })); await p.waitForTimeout(800); };

async function session(fn) {
  const br = await chromium.launch(); const errors = [];
  const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: LANG });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(CAP);
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  await p.evaluate((lang) => { localStorage.setItem('kr.lang', lang); localStorage.setItem('kr.update.lastCheck', String(Date.now())); localStorage.setItem('kr.visual', JSON.stringify({ readingMode: 'continuous', bookPage: 'never', doubleBackExit: false })); }, LANG);
  // (A cold start with a file handed over: the page loaded again with the shell keeping it.)
  const coldStart = async (uri, name, tag, mode = 'keep') => {
    await p.evaluate(([uri, name, data, mode]) => { const d = JSON.parse(localStorage.getItem('t.docs') || '{}'); d[uri] = { name, data }; localStorage.setItem('t.docs', JSON.stringify(d)); localStorage.setItem('t.pending', uri); localStorage.setItem('t.mode', mode); }, [uri, name, txt(tag), mode]);
    await p.goto(`http://127.0.0.1:${server.address().port}/`);
  };
  try { await fn(p, coldStart); } finally { ok('no page errors', errors.length === 0, errors); await br.close(); }
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  await session(async (p, coldStart) => {
    // 1. cold start
    await coldStart('content://media/doc/101', 'Ferry Notes.txt', 'A');
    await p.waitForSelector('.opening-file', { timeout: 5000 });
    const label = await p.waitForFunction(() => /Ferry Notes\.txt/.test(document.querySelector('.opening-file')?.textContent ?? ''), null, { timeout: 3000 }).then(() => p.evaluate(() => document.querySelector('.opening-file').textContent)).catch(() => '');
    ok('«Opening <name>…» shows with the file\'s name', label.includes('Ferry Notes.txt'), label);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `opening-${LANG}.png`) });
    await waitBook(p, 'A');
    let trace = await p.evaluate(() => window.__trace);
    ok('cold start: the «Opening…» screen first, the library never drawn before the book', firstOf(trace, 'opening') !== null && firstOf(trace, 'library') === null && firstOf(trace, 'book') !== null, trace);
    ok('cold start: the book is open', (await shown(p)) === 'book:A');
    await p.waitForTimeout(600);
    await androidBack(p);
    ok('Back from the book: the library (and the app put away, back to the app that handed the file over)', (await shown(p)) === 'library' && await p.evaluate(() => !!window.__minimized), await shown(p));

    // 2. asked late: still opened; asked again: nothing
    await coldStart('content://media/doc/102', 'Lake Diary.txt', 'B', 'late');
    await waitBook(p, 'B');
    ok('the shell kept the file until the page asked (late): the book is open', (await shown(p)) === 'book:B');
    ok('…and let it go once taken', await p.evaluate(() => localStorage.getItem('t.pending') === null));
    await p.evaluate(() => localStorage.setItem('t.mode', 'keep'));
    await p.goto(`http://127.0.0.1:${server.address().port}/#/`); await p.reload(); await p.waitForSelector('.library-view'); await p.waitForTimeout(800);
    trace = await p.evaluate(() => window.__trace);
    ok('the next start: nothing handed over — the library, no «Opening…»', firstOf(trace, 'opening') === null && (await shown(p)) === 'library', trace);

    // (A hand-over to the running app takes the shell's copy too: not opened again at the next start.)
    await p.evaluate(([uri, name, data]) => { const d = JSON.parse(localStorage.getItem('t.docs') || '{}'); d[uri] = { name, data }; localStorage.setItem('t.docs', JSON.stringify(d)); localStorage.setItem('t.pending', uri); window.__cap.appUrlOpen({ url: uri }); }, ['content://media/doc/106', 'Night Ferry.txt', txt('E')]);
    await waitBook(p, 'E');
    ok('warm (on the library): the book open, the shell\'s copy let go', (await shown(p)) === 'book:E' && await p.evaluate(() => localStorage.getItem('t.pending') === null));

    // 3. an older shell (no takeOpened): getLaunchUrl
    await coldStart('content://media/doc/103', 'Shore Lights.txt', 'C', 'old');
    await waitBook(p, 'C');
    trace = await p.evaluate(() => window.__trace);
    ok('an older shell (the launch address): the library never drawn before the book', firstOf(trace, 'library') === null && (await shown(p)) === 'book:C', trace);

    // 4. a warm hand-over while another book is open
    // (The shell of this start is the older one: the running app given a file — appUrlOpen — whatever the shell.)
    await p.evaluate(() => { window.__resetTrace(); });
    await p.evaluate(([uri, name, data]) => { const d = JSON.parse(localStorage.getItem('t.docs') || '{}'); d[uri] = { name, data }; localStorage.setItem('t.docs', JSON.stringify(d)); localStorage.setItem('t.pending', uri); window.__cap.appUrlOpen({ url: uri }); }, ['content://media/doc/104', 'Grey Water.txt', txt('D')]);
    await p.waitForSelector('.opening-file', { timeout: 3000 });
    await waitBook(p, 'D');
    trace = await p.evaluate(() => window.__trace);
    ok('warm: «Opening…» over the open book, never the library between, the new book open', firstOf(trace, 'opening') !== null && firstOf(trace, 'library') === null && (await shown(p)) === 'book:D', trace);

    // (The same file handed over again while its book is open — past the 4 s in which a repeat is ignored —: no new
    // view is made, and the «Opening…» screen does not stay over the book.)
    await p.waitForTimeout(4200);
    await p.evaluate(() => window.__cap.appUrlOpen({ url: 'content://media/doc/104' }));
    await p.waitForSelector('.opening-file', { timeout: 3000 }).catch(() => undefined);
    await p.waitForFunction(() => !document.querySelector('.opening-file'), null, { timeout: 4000 }).catch(() => undefined);
    ok('the same file again, its book open: the «Opening…» screen goes, the book stays', (await shown(p)) === 'book:D', await shown(p));

    // 5. not a book: a font
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('t.docs') || '{}'); d['content://media/doc/105'] = { name: 'Broken.ttf', data: btoa('not a font') }; localStorage.setItem('t.docs', JSON.stringify(d)); window.__cap.appUrlOpen({ url: 'content://media/doc/105' }); });
    await p.waitForFunction(() => !document.querySelector('.opening-file'), null, { timeout: 8000 }).catch(() => undefined);
    ok('not a book (a font that fails): the «Opening…» screen goes', await p.evaluate(() => !document.querySelector('.opening-file')));

    // 6. a cold start with the app's own address: asked from the launch address (the shell keeps only files)
    await p.evaluate(() => { localStorage.setItem('t.mode', 'keep'); localStorage.removeItem('t.pending'); localStorage.setItem('t.launchUrl', 'kurokawareader://open?to=%2Fsettings'); });
    await p.goto(`http://127.0.0.1:${server.address().port}/#/`); await p.reload();
    const followed = await p.waitForFunction(() => location.hash === '#/settings', null, { timeout: 6000 }).then(() => true).catch(() => false);
    ok('a cold start with kurokawareader://open (the shell keeping nothing): the launch address followed', followed, await p.evaluate(() => location.hash));
    await p.evaluate(() => localStorage.setItem('t.launchUrl', 'content://media/doc/101'));
    await p.goto(`http://127.0.0.1:${server.address().port}/#/`); await p.reload(); await p.waitForSelector('.library-view'); await p.waitForTimeout(1200);
    trace = await p.evaluate(() => window.__trace);
    ok('a file the launch address still names, its kept copy taken: not opened again', firstOf(trace, 'opening') === null && (await shown(p)) === 'library', trace);
    await p.evaluate(() => localStorage.removeItem('t.launchUrl'));
  });
  server.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
