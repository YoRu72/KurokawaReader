// A video handed in by another app («Open with» Kurokawa Player) on the phone (the Android plugin faked as native
// KtHanded keeps it — takePlay —, «kt:handed» when it changes): a cold start with the video ready, or still coming
// (the engine starting), draws the player's own opening screen first — never Downloads or another page before it, no
// frame where the page shows through —, then the player; Back leads to the normal first page. A cold start with
// nothing handed in is the usual Downloads. A warm hand-over over another page, and over another video playing, shows
// the opening screen at once, then the new video, one player only. Back on the opening screen: the late video is not
// played and the caller told (playerDone); a hand-over given up closes the opening screen. The start's «still coming»
// answer arriving after its «kt:handed» already played the video: nothing opened over it, the video left playing.
// Java: tests/native/handed.sh.
// Run: node tests/handedplay.cjs
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const FX = path.join(__dirname, 'fixtures');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = p.startsWith('/fx/') ? path.join(FX, p.slice(4)) : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };

// The page's side of the phone: KtHanded as a stand-in (the same answers as the Java), and every frame noted — what
// covers the middle of the screen — from the very first one.
function init(o) {
  localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerEngine: 'web' }));
  const H = (window.__handed = { soon: null, play: null, id: 0, took: [], done: [] });
  if (o.soon !== undefined) { H.id = 1; H.soon = o.soon; } if (o.play) { H.id = 1; H.play = o.play; }
  window.__nativeSoon = (name) => { H.id++; H.soon = name; H.play = null; window.dispatchEvent(new CustomEvent('kt:handed')); };
  window.__nativeReady = (d) => { H.play = d; H.soon = null; window.dispatchEvent(new CustomEvent('kt:handed')); };
  window.__nativeGone = () => { H.soon = null; window.dispatchEvent(new CustomEvent('kt:handed')); };
  const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }), orientation: async () => ({}), systemBars: async () => {}, mpvAvailable: async () => ({ available: false }),
    takePlay: async () => {
      // (o.race: the start's answer — «still coming» — kept back while the video comes and its «kt:handed» plays it.)
      if (o.race && !H.took.length) { const r = { waiting: true, name: H.soon, id: H.id }; H.took.push(r); setTimeout(() => { H.play = o.race; H.soon = null; window.dispatchEvent(new CustomEvent('kt:handed')); }, 100); await new Promise((res) => setTimeout(res, 1500)); return r; }
      await new Promise((r) => setTimeout(r, 15)); let r = {}; if (H.play) { r = { play: H.play, id: H.id }; H.play = null; } else if (H.soon !== null) r = { waiting: true, name: H.soon, id: H.id }; H.took.push(r); return r; },
    playerDone: async (x) => { H.done.push(x); } };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App: { addListener: () => ({ remove() {} }) } }, PluginHeaders: [] };
  window.__frames = [];
  const note = () => { if (document.body) { const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2); const pv = top?.closest('.player-view'); window.__frames.push({ t: Math.round(performance.now()), view: !!document.querySelector('#app .view, #app [class*="-view"]'), dl: !!document.querySelector('.downloads-view'), player: pv ? (pv.classList.contains('kt-start') ? 'opening' : 'player') : null, page: !pv && !!document.querySelector('#app > *') }); } if (window.__frames.length < 600) requestAnimationFrame(note); };
  requestAnimationFrame(note);
}

// ---- the Java: announced at once, kept until taken, never pushed into a page that may not be listening
{ const A = path.join(__dirname, '..', 'native', 'android'); const main = fs.readFileSync(path.join(A, 'MainActivity.java'), 'utf8'); const plugin = fs.readFileSync(path.join(A, 'KtPlugin.java'), 'utf8');
  ok('MainActivity: a video handed in is announced (KtHanded.soon) before handMedia, kept (KtHanded.ready), the page told (kt:handed)', /KtHanded\.soon\([^\n]*\); tellHanded\(\); handMedia\(intent, d\)/.test(main) && /KtHanded\.ready\(o\.toString\(\)\); tellHanded\(\);/.test(main) && /KtHanded\.gone\(\)/.test(main) && /'kt:handed'/.test(main));
  ok('MainActivity: no kt:play pushed on a timer (lost when the page is not ready)', !/'kt:play'/.test(main));
  ok('KtPlugin.takePlay, KtHanded copied into the app', /@PluginMethod public void takePlay\(/.test(plugin) && /'KtHanded\.java'/.test(fs.readFileSync(path.join(A, 'overlay.mjs'), 'utf8'))); }

(async () => {
  const web = serve().listen(0); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`; const br = await chromium.launch();
  const VID = (name) => ({ url: `${BASE}/fx/clip-320x180.webm`, name, path: `/storage/emulated/0/Movies/${name}` });
  const open = async (o, hash = '#/') => {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(init, o); await p.goto(`${BASE}/${hash}`); return { ctx, p, errors };
  };
  const real = '.player-view.kt-player:not(.kt-start)';
  const frames = (p) => p.evaluate(() => window.__frames);
  /** The frames once anything is drawn: the page never shows before the player's screen covers it. */
  const firstDrawn = (fs) => fs.find((f) => f.player || f.page || f.view);
  const back = (p) => p.evaluate(() => window.dispatchEvent(new CustomEvent('kt:back')));

  // ---- 1. cold start, the video ready when the page asks
  { const { ctx, p, errors } = await open({ play: VID('Lantern Grove 01.webm') });
    await p.waitForSelector(real, { timeout: 15000 }); await p.waitForTimeout(400);
    const fs1 = await frames(p); const f = firstDrawn(fs1);
    ok('cold, ready: the first frame drawn is the player\'s screen', f?.player === 'opening' || f?.player === 'player', f);
    ok('cold, ready: no frame shows Downloads or another page before the player', !fs1.some((x) => x.page), fs1.filter((x) => x.page).slice(0, 3));
    ok('cold, ready: the player plays the handed-in video, its name shown', (await p.textContent(`${real} .kt-title`).catch(() => ''))?.includes('Lantern Grove 01'), await p.textContent(`${real} .kt-title`).catch(() => null));
    ok('cold, ready: one player, the opening screen gone', (await p.$$('.player-view')).length === 1);
    ok('cold, ready: asked for once at the start, taken', (await p.evaluate(() => window.__handed.took.filter((r) => r.play).length)) === 1);
    await back(p); await p.waitForSelector('.player-view', { state: 'detached', timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(300);
    ok('cold, ready: Back → the normal first page (Downloads, #/)', !(await p.$('.player-view')) && !!(await p.$('.downloads-view')) && /^#\/?$/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
    ok('cold, ready: no page errors', !errors.length, errors); await ctx.close(); }

  // ---- 2. cold start, the video still coming (the engine starting): the opening screen, then the player
  { const { ctx, p, errors } = await open({ soon: 'Lantern Grove 02.webm' });
    await p.waitForSelector('.player-view.kt-start', { timeout: 10000 });
    ok('cold, coming: the opening screen carries the name', (await p.textContent('.kt-start .kt-title'))?.includes('Lantern Grove 02'));
    await p.waitForTimeout(700);
    await p.evaluate((d) => window.__nativeReady(d), VID('Lantern Grove 02.webm'));
    await p.waitForSelector(real, { timeout: 15000 }); await p.waitForTimeout(400);
    const fs2 = await frames(p);
    ok('cold, coming: the first frame drawn is the opening screen', firstDrawn(fs2)?.player === 'opening', firstDrawn(fs2));
    ok('cold, coming: no frame shows a page before or between (opening → player)', !fs2.some((x) => x.page), fs2.filter((x) => x.page).slice(0, 3));
    ok('cold, coming: one player', (await p.$$('.player-view')).length === 1);
    await back(p); await p.waitForTimeout(500);
    ok('cold, coming: Back → Downloads', !(await p.$('.player-view')) && !!(await p.$('.downloads-view')));
    ok('cold, coming: no page errors', !errors.length, errors); await ctx.close(); }

  // ---- 3. cold start, nothing handed in: Downloads as ever
  { const { ctx, p, errors } = await open({});
    await p.waitForSelector('.downloads-view', { timeout: 10000 }); await p.waitForTimeout(500);
    ok('cold, nothing: Downloads, no player screen', !(await p.$('.player-view')) && !(await frames(p)).some((x) => x.player));
    ok('cold, nothing: no page errors', !errors.length, errors); await ctx.close(); }

  // ---- 4. warm: over another page (Settings), then over another video playing
  { const { ctx, p, errors } = await open({}, '#/settings');
    await p.waitForSelector('.settings-view', { timeout: 10000 }); await p.waitForTimeout(400);
    await p.evaluate(() => { window.__frames.length = 0; window.__nativeSoon('Lantern Grove 03.webm'); });
    await p.waitForSelector('.player-view.kt-start', { timeout: 3000 });
    await p.evaluate((d) => window.__nativeReady(d), VID('Lantern Grove 03.webm'));
    await p.waitForSelector(real, { timeout: 15000 }); await p.waitForTimeout(400);
    ok('warm over a page: the new video plays', (await p.textContent(`${real} .kt-title`))?.includes('Lantern Grove 03'));
    // (Over a video playing: the opening screen on top at once, then the new one in its place — one player.)
    await p.evaluate(() => window.__nativeSoon('Lantern Grove 04.webm'));
    await p.waitForSelector('.player-view.kt-start', { timeout: 3000 });
    ok('warm over a video: the opening screen on top at once', await p.evaluate(() => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.kt-start')));
    await p.evaluate((d) => window.__nativeReady(d), VID('Lantern Grove 04.webm'));
    await p.waitForFunction(() => [...document.querySelectorAll('.player-view.kt-player:not(.kt-start) .kt-title')].some((e) => e.textContent.includes('Lantern Grove 04')), null, { timeout: 15000 }); await p.waitForTimeout(800);
    ok('warm over a video: one player left, the new one', (await p.$$('.player-view')).length === 1 && (await p.textContent(`${real} .kt-title`))?.includes('Lantern Grove 04'), await p.$$eval('.player-view', (l) => l.map((e) => e.className + ' ' + (e.querySelector('.kt-title')?.textContent ?? ''))));
    await back(p); await p.waitForTimeout(500);
    ok('warm: Back → the page it was on (Settings)', !(await p.$('.player-view')) && /^#\/settings/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
    ok('warm: no page errors', !errors.length, errors); await ctx.close(); }

  // ---- 5. Back on the opening screen: what comes late is not played, the caller told; a hand-over given up
  { const { ctx, p, errors } = await open({});
    await p.waitForSelector('.downloads-view', { timeout: 10000 }); await p.waitForTimeout(300);
    await p.evaluate(() => window.__nativeSoon('Lantern Grove 05.webm')); await p.waitForSelector('.player-view.kt-start', { timeout: 3000 });
    await back(p); await p.waitForTimeout(200);
    ok('Back on the opening screen: closed, the caller told nothing was played', !(await p.$('.player-view')) && (await p.evaluate(() => window.__handed.done.length)) === 1);
    await p.evaluate((d) => window.__nativeReady(d), VID('Lantern Grove 05.webm')); await p.waitForTimeout(1200);
    ok('… the video arriving after it is not played', !(await p.$('.player-view')));
    ok('… and the caller told again then (the phone learns of the caller only with the video)', (await p.evaluate(() => window.__handed.done.length)) === 2);
    await p.evaluate(() => window.__nativeSoon('Lantern Grove 06.webm')); await p.waitForSelector('.player-view.kt-start', { timeout: 3000 });
    ok('a newer hand-over opens again', true);
    await p.evaluate(() => window.__nativeGone()); await p.waitForTimeout(400);
    ok('given up: the opening screen closed, none left black', !(await p.$('.player-view')));
    ok('Back / given up: no page errors', !errors.length, errors); await ctx.close(); }

  // ---- 6. cold start: the start's «still coming» answer arrives after the «kt:handed» that played the video
  { const { ctx, p, errors } = await open({ soon: 'Lantern Grove 07.webm', race: VID('Lantern Grove 07.webm') });
    await p.waitForSelector(real, { timeout: 15000 }); await p.waitForTimeout(2500);
    const views = await p.$$eval('.player-view', (l) => l.map((e) => (e.classList.contains('kt-start') ? 'opening' : 'player') + ' ' + (e.querySelector('.kt-title')?.textContent ?? '')));
    ok('late «still coming» after the video played: no opening screen over it, the video still playing', views.length === 1 && views[0].startsWith('player') && views[0].includes('Lantern Grove 07'), views);
    ok('late «still coming»: no page errors', !errors.length, errors); await ctx.close(); }

  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
