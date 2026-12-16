// node tests/fontpicker.cjs [--shots <dir>] — PLY2 F2–F3 on the page's path (a plain subtitle drawn by the page): the
// subtitle font picker's rows grow with their note (the default's «Comes with the app» never overlaps the row below;
// every row ≥ 48 px); a font added and chosen keeps the subtitle on screen and shows it in the new face within 1 s; a
// font that cannot be loaded keeps the old face, with a toast; Amiri (an old choice of it) never offered. (The phone's mpv path: tests/mpvsubfont.cjs.)
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const DIST = path.join(__dirname, '..', 'dist'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf');
const LANG = process.argv.includes('ar') ? 'ar' : 'en';
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 200000).unref();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fontpick-')); const VID = path.join(__dirname, 'fixtures', 'clip-320x180.webm'); const BROKEN = path.join(TMP, 'Broken-Face.ttf');
fs.writeFileSync(BROKEN, Buffer.from('this is not a font file at all, only words'.repeat(20)));

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p === '/sub.srt') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('1\n00:00:00,000 --> 00:00:30,000\nA plain line\n\n'); return; }
    const f = p === '/v.webm' ? VID : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, colorScheme: 'dark' });
  await ctx.addInitScript((LANG) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: LANG, uiMode: 'dark' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.player', JSON.stringify({ subFont: 'Amiri' })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }, LANG);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(800);
  await p.evaluate((port) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/v.webm`, name: 'Clip.webm', subs: [`http://127.0.0.1:${port}/sub.srt`] } })), port);
  await p.waitForFunction(() => !!document.querySelector('.kt-subs .kt-cue'), null, { timeout: 15000 }).catch(() => undefined);
  const openPicker = async () => {
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
    await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle|ترجم/i.test(x.getAttribute('aria-label') || ''))?.click());
    await p.waitForSelector('.sheet .kt-subtab[data-tab="type"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="type"]').click());   /* (PLY2b: the font is in the subtitle SETTINGS, behind the gear) */
    await p.waitForSelector('.sheet [data-row="subfont"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet [data-row="subfont"]').click());
    await p.waitForSelector('.sub-font-row', { timeout: 5000 }); await p.waitForTimeout(300);
  };
  const cue = () => p.evaluate(() => { const c = document.querySelector('.kt-subs .kt-cue'); return c ? { text: c.textContent, font: getComputedStyle(c).fontFamily } : null; });
  // (The Text tab's «Default subtitle font» button: a finger's target, never under its hint — at 412 and 360 px wide.)
  for (const w of [412, 360]) {
    await p.setViewportSize({ width: w, height: 915 }); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
    await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle|ترجم/i.test(x.getAttribute('aria-label') || ''))?.click());
    await p.waitForSelector('.sheet .kt-subtab[data-tab="type"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="type"]').click());
    await p.waitForSelector('.sheet [data-row="subfont"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet [data-row="subfont"]').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
    const fb = await p.evaluate(() => { const b = document.querySelector('.sheet [data-row="subfont"]'); const r = b.getBoundingClientRect(); const hr = b.closest('.row').querySelector('small').getBoundingClientRect(); const pts = []; for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.2, 0.5, 0.8]) { const e = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy); pts.push(!!e && (e === b || b.contains(e))); } return { h: r.height, w: r.width, overlap: !(hr.right <= r.left || hr.left >= r.right || hr.bottom <= r.top || hr.top >= r.bottom), hit: pts.every(Boolean) }; });
    ok(`${w} px: «Default subtitle font» is a ≥ 48 px target, apart from its hint, every point of it its own`, fb.h >= 48 && fb.w >= 48 && !fb.overlap && fb.hit, fb);
  }
  await p.setViewportSize({ width: 412, height: 915 });
  await openPicker();
  // (The owner's rule: Amiri never offered — here an old choice of it; the same goes for the added fonts and the fonts folder.)
  const amiri = async () => p.evaluate(() => [...document.querySelectorAll('.sub-font-row')].filter((r) => /amiri/i.test(`${r.dataset.font} ${r.textContent}`)).length);
  ok('Amiri, the old choice, is not offered in the picker', (await amiri()) === 0, await p.evaluate(() => [...document.querySelectorAll('.sub-font-row')].map((r) => r.dataset.font)));
  await p.fill('.sheet input[type="search"]', 'ami'); await p.waitForTimeout(300); ok('… nor found by searching «ami»', (await amiri()) === 0); await p.fill('.sheet input[type="search"]', ''); await p.waitForTimeout(300);
  const geo = await p.evaluate(() => [...document.querySelectorAll('.sub-font-row')].map((r) => { const b = r.getBoundingClientRect(); const kids = [...r.querySelectorAll('*')].filter((k) => k.getClientRects().length && k.textContent.trim()).map((k) => k.getBoundingClientRect()); return { top: b.top, bottom: b.bottom, h: b.height, inside: kids.every((k) => k.top >= b.top - 1 && k.bottom <= b.bottom + 1) }; }));
  ok('every font row holds its name and note (nothing spills out)', geo.length && geo.every((g) => g.inside), geo);
  ok('rows never overlap, each ≥ 48 px', geo.every((g, i) => g.h >= 48 && (i === 0 || g.top >= geo[i - 1].bottom - 1)), geo);
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `fontpicker-rows-${LANG}.png`) }); }
  // (G1: Harbor's «Inter» among the ready-made fonts, the app's own Inter: chosen, the subtitle drawn in it; then the default again.)
  const interRow = await p.evaluate(() => { const r = document.querySelector('.sub-font-row[data-font="Inter"]'); return r ? { h: r.getBoundingClientRect().height, text: r.textContent, face: getComputedStyle(r.querySelector('.sub-font-sample')).fontFamily } : null; });
  ok('«Inter» is a ready-made font of its own, shown in its face', !!interRow && interRow.h >= 48 && /^"?Inter/.test(interRow.face), interRow);
  await p.evaluate(() => document.querySelector('.sub-font-row[data-font="Inter"]').click()); await p.waitForTimeout(600);
  const ci = await cue(); ok('… chosen: the subtitle drawn in Inter (nothing fetched for it)', !!ci && /^"?Inter/.test(ci.font) && !(await p.evaluate(() => [...document.querySelectorAll('link[data-sub-face]')].some((l) => /Inter/.test(l.href)))), ci);
  await openPicker(); await p.evaluate(() => document.querySelector('.sub-font-row[data-font="default"]').click()); await p.waitForTimeout(400); await openPicker();
  const before = await cue();
  // (A font added from the picker, then chosen.)
  await p.setInputFiles('.sheet input[type="file"]', FONT); await p.waitForTimeout(1000);
  let c1 = await cue(); ok('a font added and chosen: the subtitle still there, in the new face within 1 s', !!c1 && c1.text === 'A plain line' && /^"?Caladea/.test(c1.font), { before, c1 });
  // (A file that is no font: refused when added — fontAdd.ts, its «not a font» toast — or, kept from before, refused when picked; the face does not change.)
  await openPicker(); await p.setInputFiles('.sheet input[type="file"]', BROKEN); await p.waitForTimeout(800);
  const rows = await p.evaluate(() => [...document.querySelectorAll('.sub-font-row')].map((r) => r.textContent));
  const broken = rows.find((x) => /Broken/.test(x)); if (broken) { await p.evaluate(() => [...document.querySelectorAll('.sub-font-row')].find((r) => /Broken/.test(r.textContent))?.click()); await p.waitForTimeout(1000); }
  const c2 = await cue(); const toastTxt = await p.evaluate(() => [...document.querySelectorAll('.toast, [role="status"], [role="alert"]')].map((x) => x.textContent).join(' | '));
  ok('a font that cannot be loaded: the old face kept, the subtitle still there', !!c2 && c2.text === 'A plain line' && /^"?Caladea/.test(c2.font), { c2, rows });
  ok('… and a toast says so', (LANG === 'ar' ? /تعذّر تحميل هذا الخط|ليس هذا ملفَّ خطّ/ : /could not be loaded|not a font file/).test(toastTxt) && (broken ? true : !/Broken/.test(rows.join(' '))), toastTxt);
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
