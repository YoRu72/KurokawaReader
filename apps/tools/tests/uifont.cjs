// node tests/uifont.cjs en|ar — Settings › Appearance › «Interface font» (views/uiFontGrid.ts, theme/uiFont.ts), Harbor's
// custom-font tiles: the pairs as tiles; a tile to add a font of one's own inside the picker (TTF, OTF, WOFF, WOFF2 —
// the app's font add, player/fontAdd.ts: checked, bounded); a font added is a tile, chosen at once and applied to the
// interface; a file that is no font refused with a message; a font of one's own removed from its tile (with Undo): the
// interface back to the pair. Every tile a finger's size. Phone 360 and 412 px and a computer at 1280: nothing wider
// than the sheet. Only loopback: every other host refused (the pairs' web faces are not fetched).
// Screenshots (deviceScaleFactor 2) in SHOTS when given.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const DIST = path.join(__dirname, '..', 'dist'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en'; const SHOTS = process.env.SHOTS;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-uifont-')); const NOTFONT = path.join(TMP, 'Not-A-Font.ttf');
fs.writeFileSync(NOTFONT, Buffer.from('only words, no font in here '.repeat(40)));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const web = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
  web.listen(0, '127.0.0.1'); await new Promise((r) => web.once('listening', r)); const port = web.address().port;
  const br = await chromium.launch(); const errors = []; const outside = [];
  for (const [tag, o] of [['phone412', { width: 412, height: 900, isMobile: true, hasTouch: true }], ['phone360', { width: 360, height: 800, isMobile: true, hasTouch: true }], ['pc', { width: 1280, height: 860 }]]) {
    const ctx = await br.newContext({ viewport: { width: o.width, height: o.height }, isMobile: !!o.isMobile, hasTouch: !!o.hasTouch, deviceScaleFactor: SHOTS ? 2 : 1, locale: LANG, serviceWorkers: 'block', colorScheme: 'dark' });
    await ctx.route((u) => !/^http:\/\/127\.0\.0\.1[:/]/.test(u.href) && !/^(data|blob):/.test(u.href), (r) => { outside.push(r.request().url()); r.abort(); });
    await ctx.addInitScript((l) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], lang: l, uiMode: 'dark' })); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.themeMigrated', '1'); }, LANG);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    const settings = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings') || '{}'));
    const fontUi = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim());
    const open = async () => {
      await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
      await p.waitForSelector('[data-row="uifont"]', { state: 'attached' }); await p.evaluate(() => document.querySelector('[data-row="uifont"]').click());
      await p.waitForSelector('.sheet .kt-uif-grid .kt-uif-add'); await p.waitForTimeout(300);
    };
    const tiles = () => p.evaluate(() => { const sh = document.querySelector('.sheet .sheet-body') ?? document.querySelector('.sheet'); const sw = sh.getBoundingClientRect(); return [...document.querySelectorAll('.sheet .kt-uif-tile')].map((t) => { const b = t.getBoundingClientRect(); const del = t.querySelector('.kt-uif-del button'); const d = del?.getBoundingClientRect(); return { head: t.querySelector('.kt-uif-head')?.textContent.trim() ?? t.textContent.trim().slice(0, 30), on: t.getAttribute('aria-checked'), add: t.classList.contains('kt-uif-add'), w: b.width, h: b.height, inside: b.left >= sw.left - 1 && b.right <= sw.right + 1, del: d ? { w: d.width, h: d.height } : null }; }); });
    await p.goto(`http://127.0.0.1:${port}/#/settings/appearance`);
    await open();
    let T = await tiles();
    const accept = await p.evaluate(() => document.querySelector('.sheet input[type="file"]')?.accept ?? '');
    ok(`${tag}: the pairs as tiles (the app's own chosen) and a tile to add a font, inside the picker`, T.filter((t) => !t.add).length === 10 && T[0].on === 'true' && T.some((t) => t.add), T);
    ok(`${tag}: … it takes TTF, OTF, WOFF and WOFF2`, ['.ttf', '.otf', '.woff', '.woff2'].every((x) => accept.split(',').includes(x)), accept);
    ok(`${tag}: every tile a finger's size, none wider than the sheet`, T.every((t) => t.h >= 48 && t.w >= 48 && t.inside), T.filter((t) => !(t.h >= 48 && t.inside)));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `uifont-${tag}-${LANG}.png`) });
    /* A file that is no font: refused, said, nothing added. */
    await p.setInputFiles('.sheet input[type="file"]', NOTFONT);
    const said = await p.waitForFunction(() => [...document.querySelectorAll('.toast')].some((x) => x.offsetHeight && /font|خط/i.test(x.textContent)), null, { timeout: 6000 }).then(() => true, () => false);
    ok(`${tag}: a file that is no font: refused with a message, no tile for it`, said && !(await tiles()).some((t) => /Not-A-Font/.test(t.head)) && !(await settings()).uiFontOwn);
    /* A font added in the picker: a tile, chosen, the interface in it. */
    await p.setInputFiles('.sheet input[type="file"]', FONT);
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('kt.settings') || '{}').uiFontOwn, null, { timeout: 10000 }).catch(() => undefined);
    await p.waitForFunction(() => [...document.querySelectorAll('.sheet .kt-uif-tile')].some((t) => t.getAttribute('aria-checked') === 'true' && /Caladea/.test(t.textContent)), null, { timeout: 8000 }).catch(() => undefined);
    T = await tiles(); const own = T.find((t) => /Caladea/.test(t.head));
    ok(`${tag}: a font added inside the picker: its tile, chosen, the interface drawn in it`, (await settings()).uiFontOwn === 'Caladea' && own?.on === 'true' && /KT UI Own/.test(await fontUi()) && await p.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'KT UI Own' && f.status === 'loaded')), { own, s: await settings(), f: await fontUi() });
    ok(`${tag}: … with its remove, a finger's size`, !!own?.del && own.del.w >= 44 && own.del.h >= 44, own);
    if (SHOTS) { await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-uif-tile')].find((t) => /Caladea/.test(t.textContent))?.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `uifont-${tag}-added-${LANG}.png`) }); }
    /* Removed from its tile: the interface back to the pair, Undo offered; for good once the snackbar is over. */
    await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-uif-tile')].find((t) => /Caladea/.test(t.textContent))?.querySelector('.kt-uif-del button')?.click());
    await p.waitForFunction(() => ![...document.querySelectorAll('.sheet .kt-uif-tile')].some((t) => /Caladea/.test(t.textContent)), null, { timeout: 5000 }).catch(() => undefined);
    const undo = await p.evaluate(() => !!document.querySelector('.toast .toast-act'));
    ok(`${tag}: removed from its tile: gone, the interface back to the app's own pair, with Undo`, !(await tiles()).some((t) => /Caladea/.test(t.head)) && !(await settings()).uiFontOwn && !/KT UI Own/.test(await fontUi()) && undo);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
  await br.close(); web.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
