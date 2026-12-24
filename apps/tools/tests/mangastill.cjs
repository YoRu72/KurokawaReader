// While extensions are asked and nothing else happens, the page of a work stands still: every frame it has drawn costs a
// phone the whole screen, the blurred picture behind its head and all. Counted in the browser's own trace, on a phone with
// its movements on: nothing found yet, some found, the list of extensions open, the rest asked by the search. And nothing
// that moves for ever is on these pages. Real facts (tests/data/manga/work.json), made-up extensions that take their time.
// node tests/mangastill.cjs [en|ar]
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const { inject, caseOf } = require('./helpers/workFake.cjs'); const F = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'manga', 'work.json'), 'utf8')); const DIST = path.join(__dirname, '..', 'dist'), lang = process.argv[2] || 'en';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }; let fails = 0; const ok = (what, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + what + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const server = http.createServer((req, res) => { let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('no'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAYAAAA7KqwyAAAAEklEQVR42mP8z8DwnxEPYBxVSAoA0KkFE3ZgS1AAAAAASUVORK5CYII=', 'base64'), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (c, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await c()) return true; return false; }; const bj = F.works.bj.al, SPAN = 3000;
// (Two that have it answer at once; three hundred more take two seconds each. `none`: nobody has it.)
const slow = Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, name: `Shelf ${i}`, lang: 'en', works: [], delay: 2000 })), engine = (none) => ({ sources: [...(none ? [] : caseOf(F, 'bj').slice(0, 2)), ...slow] });
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const BASE = `http://127.0.0.1:${server.address().port}`, br = await chromium.launch(), work = `/manga/work/${encodeURIComponent(`al:${bj.id}`)}`;
  const open = async (at, eng, o = {}) => {
    const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, colorScheme: 'dark', hasTouch: true, isMobile: true }); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
      const q = r.request(), u = new URL(q.url()), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, json = (b, status = 200) => r.fulfill({ status, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(b) }); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      if (o.mute) return undefined; if (/anilistcdn|s4\.anilist/.test(u.href)) return r.fulfill({ status: 200, headers: { ...headers, 'content-type': 'image/png' }, body: PNG }); if (u.host === 'graphql.anilist.co') { const b = JSON.parse(q.postData()); return json({ data: /recommendations\(/.test(b.query) ? { Media: { recommendations: { nodes: [] } } } : { Page: { media: b.variables?.id === bj.id ? [bj] : [] } } }); } return json({ data: null }, 404);
    });
    const p = await ctx.newPage(); await p.addInitScript(([lng]) => { localStorage.setItem('kr.lang', lng); localStorage.setItem('kt.settings', JSON.stringify({ settingsLayout: 'list' })); for (const k of ['kt.update.lastCheck', 'kt.live.lastCheck']) localStorage.setItem(k, String(Date.now())); }, [lang]); await p.addInitScript(inject(eng)); await p.goto(`${BASE}/#${at}`); return p;
  };
  /** What the browser drew in three seconds: frames put on the screen, and pieces painted anew. */
  const drawn = async (p) => {
    const cdp = await p.context().newCDPSession(p), n = {}; cdp.on('Tracing.dataCollected', (d) => { for (const e of d.value) if (e.ph !== 'E' && e.ph !== 'e') n[e.name] = (n[e.name] ?? 0) + 1; }); await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['cc', 'viz', 'benchmark', 'devtools.timeline', 'disabled-by-default-devtools.timeline'], excludedCategories: ['*'] } }); await sleep(SPAN);
    const end = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await end; await cdp.detach(); if (process.env.KT_TRACE) console.log(JSON.stringify(Object.fromEntries(Object.entries(n).filter(([k]) => /Raster|Draw|Paint|Swap|Animate/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 30))));
    return { frames: n['Display::DrawAndSwap'] ?? 0, raster: n.RasterTask ?? 0 };
  };
  const moving = (p) => p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime === Infinity && a.effect.target?.checkVisibility()).map((a) => `${a.animationName} ${a.effect.target.className}`));
  // (`says`: where it stands how many were asked, or CALLS where the page says no number: else it only looks as if it stood still.)
  const still = async (name, p, says, o = {}) => {
    const at = () => p.evaluate((q) => (q === '#calls' ? String(window.__ktMangaEngine.calls.length) : document.querySelector(q)?.textContent ?? ''), says ?? 'x'), was = await at(); const d = await drawn(p), now = await at(), m = await moving(p); console.log(`     ${name}: ${d.frames} frames in three seconds, ${d.raster} pieces painted; «${was}» … «${now}»`);
    if (says) ok(`${name}: asking goes on`, was && (await until(async () => (await at()) !== was)), [was, now]); ok(`${name}: the page stands still`, d.frames <= (o.most ?? 12), d); same(`${name}: nothing moves for ever`, m, []);
  };
  const same = (what, x, y) => ok(what, JSON.stringify(x) === JSON.stringify(y), x);
  let p = await open(work, engine(false)); await p.waitForSelector('.mw-extcard small'); await sleep(3500); ok('they are asked behind the page, told by a small sign and no number', (await p.locator('.quiet-sign').isVisible()) && !/\d/.test(await p.locator('.mw-extcard small').innerText()), await p.locator('.mw-extcard small').innerText()); await still('some found', p, '#calls');
  await p.click('.mw-extcard'); await p.waitForSelector('.mw-ext-bar .ask-sign'); await sleep(1500); await still('the list of extensions', p, '.mw-ext-bar');
  // (That it counts at all: the sign as it was once, a dot that breathes.)
  await p.addStyleTag({ content: '@keyframes t-was { to { opacity: .3; } } .ask-sign { animation: t-was 1.2s ease-in-out infinite alternate; }' }); await sleep(300); const was = await drawn(p); ok('(a sign that breathes would have it all drawn again and again)', was.frames > 40 && (await moving(p)).length > 0, was); await p.context().close();
  p = await open(work, engine(true)); await p.waitForSelector('.mw-asking, .mw-row'); await sleep(3500); await still('none found yet', p, '#calls');
  // (The page is put away by the app itself, not made up as in tests/mangafewer.cjs.)
  const calls = () => p.evaluate(() => window.__ktMangaEngine.calls.length), go = (h) => p.evaluate((x) => { location.hash = x; }, h); await go('/downloads'); await p.waitForFunction(() => !document.querySelector('.mw-view')); await sleep(500); const left = await calls(); await sleep(4000); same('Manga is left while they are asked: nobody more', (await calls()) - left, 0); await p.goBack(); await p.waitForSelector('.mw-asking, .mw-row'); ok('… back again: it goes on', await until(async () => (await calls()) > left + 4), [await calls(), left]); await p.context().close();
  p = await open(work, engine(true), { mute: true }); await p.waitForSelector('.mw-bone'); await sleep(2500); await still('no catalogue has answered', p); await p.context().close();
  p = await open(`/manga/search?q=${encodeURIComponent('Nobody has this')}`, engine(true)); await p.waitForSelector('.mgs-said .ask-sign'); await sleep(3500); await still('a search, nothing found yet', p); await p.context().close();
  p = await open('/manga/person/Nobody%20Whoever', engine(true)); await p.waitForSelector('.mgs-person .kc-grid-skel'); await sleep(3500); await still('somebody’s page, nothing found yet', p); await p.context().close();
  await br.close(); server.close(); console.log(fails ? `\n${fails} failed` : '\nall ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
