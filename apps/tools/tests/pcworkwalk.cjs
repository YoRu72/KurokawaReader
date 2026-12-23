// node tests/pcworkwalk.cjs [en|ar] — the computer's own things in a browser (made-up data, nothing reached; the rules
// alone are in pcwork.cjs):
//   · Ctrl+K opens the command box over any page: places first, a download, a setting and an action by a few letters,
//     ↑ ↓ and Enter, what was used comes back first; Esc and Ctrl+K again close it;
//   · the browser opened from the box, a manga of the library found (one for adults not, with them hidden);
//   · «?» lists the page's keys and the app's;
//   · a video dragged over the window: Play and Capture to drop on, the one under the pointer lit; a drag begun in the
//     page does nothing; a drop on Play plays it;
//   · a right click on a place of the sidebar: its pages, off the menu and back with Undo;
//   · the player: a right click on the picture opens More at the pointer; Mini player: the picture itself small in the
//     corner and playing on, the app browsed and its keys working, a click on it brings the player back; with «Back
//     keeps it playing in the corner» Escape does the same; its × ends it.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const VIDEO = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const LANGS = process.argv.includes('en') ? ['en'] : process.argv.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TASKS = [['a', 'glass-harbour-s01e01.mkv', 'downloading'], ['b', 'orbit.mp4', 'paused']].map(([id, name, state]) => ({ id, kind: 'http', name, source: { url: `https://files.example/${id}` }, dir: '/d', state, done: 4e8, total: 1e9, downSpeed: 0, upSpeed: 0, files: [], addedAt: Date.now(), engine: 'native' }));

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/video') ? VIDEO : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m) { const a = +m[1], b = m[2] ? +m[2] : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const lang of LANGS) {
    const ctx = await br.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) || /^(data|blob):/.test(r.request().url()) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(({ lang, tasks }) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); const w = (key, name, x) => ({ w: { key, ids: {}, titles: [{ text: name, kind: 'main', lang: 'en' }], authors: [], format: 'manga', synopses: [], sourceRefs: [], ...x }, at: 1, cat: [] }); localStorage.setItem('kt.manga.lib', JSON.stringify({ v: 1, cats: [], e: { 'md:one': w('md:one', 'Moss Lantern', { adult: false, rating: 'safe' }), 'md:two': w('md:two', 'Moss Lantern After Dark', { adult: true, rating: 'explicit' }) } })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'manga', 'player', 'files', 'video'], playerWith: 'app', lang, uiMode: 'dark', playerPauseOverlay: false })); }
      const b = { platform: 'desktop', available: true, os: 'linux', list: async () => tasks, onTasks: (cb) => { cb(tasks); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d', browse: async (o) => { window.__browse = (window.__browse ?? 0) + 1; } };
      window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
    }, { lang, tasks: TASKS });
    const p = await ctx.newPage(); p.setDefaultTimeout(12000); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); const T = lang;
    const hash = () => p.evaluate(() => location.hash); const blur = () => p.evaluate(() => document.activeElement?.blur?.());
    const type = async (s) => { await p.keyboard.press('Control+KeyA'); await p.keyboard.type(s); await wait(300); };
    // (The app's keys load after the first page: a press before that goes nowhere, so the first one is tried again.)
    const boxOpen = async () => { for (let i = 0; i < 4; i++) { await p.keyboard.press('Control+KeyK'); if (await p.waitForSelector('.cmd-box .cmd-row', { timeout: 5000 }).catch(() => null)) break; } await wait(400); };
    const rows = () => p.evaluate(() => [...document.querySelectorAll('.cmd-box .cmd-row')].map((r) => r.dataset.id));
    await p.goto(`${base}/#/`); await p.waitForSelector('.task-card'); await wait(500); await blur();
    // ---- the command box
    await boxOpen();
    ok(`${T}: Ctrl+K: the box, the places first, the field ready`, (await rows())[0].startsWith('place:') && await p.evaluate(() => document.activeElement.matches('.cmd-in')), await rows());
    await type('orbit'); ok(`${T}: a download by its name`, (await rows())[0] === 'dl:b', await rows());
    await type(lang === 'ar' ? 'إضافة تنزيل' : 'add a down'); ok(`${T}: an action by its name`, (await rows()).includes('act:add'), await rows());
    await type(lang === 'ar' ? 'مجلد' : 'folder'); await p.waitForFunction(() => [...document.querySelectorAll('.cmd-row')].some((r) => r.dataset.id.startsWith('set:')), null, { timeout: 8000 }).catch(() => undefined);
    ok(`${T}: a setting by a word of its name`, (await rows()).some((x) => x.startsWith('set:')), await rows());
    await type('orbit'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Enter'); await wait(600);
    ok(`${T}: Enter opens it, the box gone`, /b/.test(await hash()) && /task/.test(await hash()) && !(await p.$('.cmd-box:not(.closing)')), await hash());
    await p.evaluate(() => { location.hash = '#/tv'; }); await wait(700); await blur(); await p.keyboard.press('Control+KeyK'); await p.waitForSelector('.cmd-box .cmd-row'); await wait(300);
    ok(`${T}: next time what was used is first`, (await rows())[0] === 'dl:b', await rows());
    await p.keyboard.press('Control+KeyK'); await wait(400); const again = !!(await p.$('.cmd-box:not(.closing)')); await p.keyboard.press('Control+KeyK'); await p.waitForSelector('.cmd-box .cmd-row'); await p.keyboard.press('Escape'); await wait(400);
    ok(`${T}: Ctrl+K again and Esc close it`, !again && !(await p.$('.cmd-box:not(.closing)')));
    // (A section locked by parental controls: not named, nor looked in.)
    await p.evaluate(() => { localStorage.setItem('kt.parental', JSON.stringify({ p1: { pin: { salt: 'x', hash: 'y', iter: 1 }, tabs: ['tv', 'downloads'] } })); });
    await blur(); await p.keyboard.press('Control+KeyK'); await p.waitForSelector('.cmd-box .cmd-row'); await wait(400); const locked = await rows(); await type('orbit'); const locked2 = await rows(); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.evaluate(() => localStorage.removeItem('kt.parental')); await wait(300);
    ok(`${T}: a locked section is not named, its downloads neither`, !locked.some((x) => /^place:(tv|downloads)/.test(x)) && locked.includes('place:anime') && !locked2.some((x) => /^dl:|^find:tv/.test(x)), { locked, locked2 });
    // (The app's own browser opens over the page; the manga of the library, those for adults only while they are shown.)
    await blur(); const h0 = await hash(); await p.keyboard.press('Control+KeyK'); await p.waitForSelector('.cmd-box [data-id="place:browser"]'); await p.click('.cmd-box [data-id="place:browser"]'); await wait(700);
    ok(`${T}: Browser opens the browser, the page stays`, await p.evaluate(() => window.__browse === 1) && (await hash()) === h0, [h0, await hash()]);
    await blur(); await p.keyboard.press('Control+KeyK'); await p.waitForSelector('.cmd-box .cmd-row'); await wait(900); await type('moss lantern'); const mg = await rows(); await p.click('.cmd-box .cmd-head'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await wait(300);
    ok(`${T}: a manga of the library by its name, one for adults not, and Manga's own search; the field keeps the keys`, mg.includes('title:manga:md:one') && !mg.includes('title:manga:md:two') && mg.includes('find:manga') && !(await p.$('.cmd-box:not(.closing)')), mg);
    // ---- «?»
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.task-card'); await wait(400); await blur(); await p.keyboard.press('Shift+Slash'); await p.waitForSelector('.key-hints .kh-row');
    const kh = await p.evaluate(() => [...document.querySelectorAll('.key-hints .kh-col')].map((c) => c.querySelectorAll('.kh-row').length)); ok(`${T}: «?»: this page's keys and the app's`, kh.length === 2 && kh[0] >= 8 && kh[1] >= 8, kh);
    await p.keyboard.press('Escape'); await wait(400);
    // ---- a drag over the window
    const drag = (t, x, y, own) => p.evaluate(async ([t, x, y, own, base]) => {
      if (own) document.body.dispatchEvent(new DragEvent('dragstart', { bubbles: true }));
      window.__dt ??= await (async () => { const d = new DataTransfer(); d.items.add(new File([await (await fetch(`${base}/video.webm`)).blob()], 'Echo Valley.webm', { type: 'video/webm' })); return d; })();
      document.body.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: window.__dt, clientX: x, clientY: y }));
      if (own) document.body.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    }, [t, x, y, own, base]);
    await drag('dragenter', 700, 400, true); await wait(500); ok(`${T}: a drag begun in the page offers nothing`, !(await p.$('.drop-veil')));
    await drag('dragenter', 700, 400); await p.waitForSelector('.drop-veil .drop-area');
    const areas = await p.evaluate(() => [...document.querySelectorAll('.drop-area')].map((a) => { const r = a.getBoundingClientRect(); return { a: a.dataset.area, x: r.left + r.width / 2, y: r.top + r.height / 2 }; }));
    ok(`${T}: a video: Play and Capture`, areas.map((x) => x.a).join() === 'play,capture', areas);
    await drag('dragover', areas[1].x, areas[1].y); await wait(100); const lit = await p.evaluate(() => document.querySelector('.drop-area.on')?.dataset.area); ok(`${T}: the area under the pointer is lit`, lit === 'capture', lit);
    await drag('dragover', areas[0].x, areas[0].y); await drag('drop', areas[0].x, areas[0].y);
    ok(`${T}: dropped on Play: it plays`, !!(await p.waitForSelector('.kt-player:not(.kt-start) video').catch(() => null)) && !(await p.$('.drop-veil'))); await wait(900);
    // ---- the player: the picture's right click, the corner
    const wake = async () => { await p.mouse.move(600, 380); await p.mouse.move(640, 390); await wait(150); };
    const playing = () => p.evaluate(() => { const v = document.querySelector('.kt-player video'); if (!v) return null; v.loop = true; return { paused: v.paused, t: v.currentTime }; });
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = true; v.loop = true; return v.play().catch(() => undefined); });
    await wake(); await p.mouse.click(620, 380, { button: 'right' }); await p.waitForSelector('.sheet.as-menu[data-menu="more"]'); await wait(250);
    const at = await p.evaluate(() => { const r = document.querySelector('.sheet[data-menu="more"]').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: innerHeight }; });
    ok(`${T}: a right click on the picture: More at the pointer, all on the screen`, (Math.abs(at.l - 620) < 4 || Math.abs(at.r - 620) < 4) && at.t >= 0 && at.b <= at.h, at);
    await p.click('.sheet[data-menu="more"] [data-act="grid"]'); await p.waitForSelector('.sheet[data-menu="tools"] [data-tool="mini"]'); await p.click('.sheet[data-menu="tools"] [data-tool="mini"]'); await p.waitForSelector('.kt-minibar.corner'); await wait(500);
    const box = () => p.evaluate(() => { const r = document.querySelector('.kt-player').getBoundingClientRect(), b = document.querySelector('.kt-minibar')?.getBoundingClientRect(), v = document.querySelector('.kt-player video').getBoundingClientRect(); return { w: Math.round(r.width), left: r.left, right: r.right, bottom: r.bottom, bar: b && [b.left, b.top, b.width, b.bottom].map(Math.round), vw: Math.round(v.width), iw: innerWidth, ih: innerHeight }; });
    const c = await box(); const m0 = await playing(); await p.evaluate(() => { location.hash = '#/tv'; }); await wait(900); const m1 = await playing();
    ok(`${T}: Mini player: the picture in the corner at the reading's end, its bar under it`, c.w >= 300 && c.w <= 420 && (T === 'ar' ? c.left < 40 : c.iw - c.right < 40) && Math.abs(c.bottom - c.bar[1]) <= 1 && c.bar[2] === c.w && c.bar[3] < c.ih && c.vw > 200, c);
    ok(`${T}: it plays on while the app is browsed`, !m0.paused && !m1.paused && m1.t !== m0.t && /tv/.test(await hash()) && await p.evaluate(() => { const v = document.querySelector('.view'); return !!v && getComputedStyle(v).visibility !== 'hidden' && v.getBoundingClientRect().width > 600; }), { m0, m1 });
    await blur(); await p.keyboard.press('Control+KeyK'); ok(`${T}: the app's keys work meanwhile`, !!(await p.waitForSelector('.cmd-box .cmd-row').catch(() => null))); await p.keyboard.press('Escape'); await wait(400);
    await p.mouse.click((c.left + c.right) / 2, c.bottom - 90); await wait(500);
    ok(`${T}: a click on the picture brings the player back`, await p.evaluate(() => { const r = document.querySelector('.kt-player').getBoundingClientRect(); return !document.querySelector('.kt-minibar') && r.width >= innerWidth - 1 && !document.documentElement.classList.contains('kt-corner-on'); }) && !(await playing()).paused);
    // (The way back set to the corner — read as the app opens, so it is opened again; its × ends the video.)
    await p.evaluate(() => localStorage.setItem('kt.player', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.player') || '{}'), backMini: true }))); await p.evaluate(() => { document.querySelector('.kt-player').dispatchEvent(new CustomEvent('kt-close')); }); await wait(500); await p.reload(); await p.waitForSelector('.nav-rail'); await wait(1200);
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Clip.webm' } })), `${base}/video.webm`); await p.waitForSelector('.kt-player:not(.kt-start) video'); await wait(1000); await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = true; v.loop = true; return v.play().catch(() => undefined); }); await blur();
    await p.keyboard.press('Escape'); ok(`${T}: with the setting on, Escape leaves it in the corner`, !!(await p.waitForSelector('.kt-minibar.corner', { timeout: 4000 }).catch(() => null)));
    await p.click('.kt-minibar [data-icon="close"]'); await wait(500); ok(`${T}: its × ends the video`, !(await p.$('.kt-player')) && !(await p.$('.kt-minibar')));
    // ---- the sidebar's places
    await p.click('.nav-rail [data-dest="files"]', { button: 'right' }); await p.waitForSelector('.sheet.as-menu .dest-row'); await wait(200);
    await p.click('.sheet.as-menu [data-act="eyeOff"]'); await wait(500); const gone = !(await p.$('.nav-rail [data-dest="files"]')); await p.click('.toast button'); await wait(500);
    ok(`${T}: right click on a place: off the menu, Undo puts it back`, gone && !!(await p.$('.nav-rail [data-dest="files"]')), gone);
    ok(`${T}: no page errors`, !errs.length, errs); await ctx.close();
  }
  await br.close(); web.close(); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
