// The owner's four UI faults of Tools 0.26 (UIHUNT2), on a stubbed phone 412 (the in-app mpv) and a computer 1280, en + ar:
//   1 slider-fill  the Subtitles → Style sliders («Size», «Position»): the fill ends at the thumb's centre (± 2 px) at first
//                  paint, at min / 30 % / max after a programmatic set and after a pointer drag (read from the pixels);
//   2 stacked      the player's Subtitles sheet never stands on top of another view's sheet (the Anime «Filters»): a sheet
//                  of the player opened while a page sheet is open replaces it, and closing the player takes its sheets;
//   3 overflow     every button of the Subtitles sheet (a computer's subtitle panel) keeps its icon and label inside its
//                  own box («Subtitles on this phone»);
//   4 stray        the «Delay (s)» stepper shows one value (no second «0» after the «+»);
//   5 scroll-cut   the sheet's scrolled text is not cut hard under the header (a divider or fade shows once it scrolls).
// Shots only with --shots <dir> (prefix with --tag before|after).
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process');
const A = require('./uiaudit.cjs');
const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); const TAG = flag('--tag') || 'shot'; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 170000).unref();

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-uiowner-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-t', '20', '-c:v', 'libvpx', '-b:v', '60k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped'); return; }
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': A.mime(f) }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  // (args: phone | long | pc — one variant; en | ar — one language; none: all, as one long run)
  const VAR = [['phone', false], ['phone', true], ['pc', false]].filter(([k, l]) => !['phone', 'long', 'pc'].some((a) => argv.includes(a)) || argv.includes(l ? 'long' : k));
  const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar'];
  for (const [kind, long] of VAR) for (const lang of LANGS) {
    const tag = `${kind}${long ? ' long' : ''} ${lang}`;
    const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' } : { viewport: { width: 412, height: 915 }, colorScheme: 'dark', hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await A.stubShell(ctx, { pc: kind === 'pc', lang, base: BASE }); if (long) await A.longStrings(ctx, lang);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${BASE}/#/anime?tab=search`); await p.waitForSelector('.view', { timeout: 15000 }); await sleep(1200);
    const play = async () => { for (let i = 0; i < 5; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Lantern Grove 01', path: '/videos/Lantern Grove 01.webm' } })), `${BASE}/media/clip.webm`); if (await p.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false)) return true; } return false; };
    // (A computer: the subtitle panel — pc/subPanel.ts — in place of the sheet; the same faults looked for in it.)
    const SC = kind === 'pc' ? '.pcx-subpanel' : '.sheet';
    const subsSheet = async () => { await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-top [data-icon="subtitles"]')?.click(); }); await p.waitForSelector(kind === 'pc' ? '.pcx-subpanel' : '.sheet .kt-delay-box', { timeout: 6000 }).catch(() => undefined); await sleep(400); };
    const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `owner-${TAG}-${name}-${kind === 'pc' ? 'pc1280' : 'phone412'}${long ? '-long' : ''}-${lang}.png`) }); };

    // 2 stacked: Filters open, then the player (a notification's «play», a download finishing), then its Subtitles
    await p.evaluate(() => document.querySelector('.anime-filter-btn')?.click()); await p.waitForSelector('.sheet.anime-filters', { timeout: 6000 }).catch(() => undefined); await sleep(400);
    ok(`${tag}: the Filters sheet opens`, await p.evaluate(() => !!document.querySelector('.sheet.anime-filters')));
    ok(`${tag}: the player opens`, await play()); await sleep(kind === 'pc' ? 1500 : 800);
    if (kind === 'phone') await p.evaluate(() => { const e = window.__emit; e && e('mpv', { prop: 'duration', value: 20 }); e && e('mpv', { event: 'loaded' }); });
    const stackAfterPlay = await A.stacked(p); ok(`${tag}: opening the player leaves no page sheet open under it`, !stackAfterPlay.length, stackAfterPlay);
    await subsSheet(); const st = await A.stacked(p); ok(`${tag}: the Subtitles sheet stands alone (no Filters under it)`, !st.length, st);
    await shot('subsheet-top');
    // 3 overflow, 4 stray, 5 scroll-cut — the whole sheet, scrolled to the buttons
    const sheetSel = '.sheet:last-of-type';
    await p.evaluate(() => document.querySelector('.sheet .kt-pack, .sheet .row-actions.wrap')?.scrollIntoView({ block: 'center' })); await sleep(250);
    const ov = await A.run(p, { pc: kind === 'pc', rtl: lang === 'ar', kinds: ['overflow-label', 'stray-text', 'scroll-cut', 'misaligned-grid', 'row-misaligned'], scope: SC });
    ok(`${tag}: no label leaves its button in the Subtitles sheet`, !ov.filter((f) => f.kind === 'overflow-label').length, ov.filter((f) => f.kind === 'overflow-label'));
    ok(`${tag}: no stray value in the delay stepper`, !ov.filter((f) => f.kind === 'stray-text').length, ov.filter((f) => f.kind === 'stray-text'));
    ok(`${tag}: the scrolled sheet is not cut hard under its header`, !ov.filter((f) => f.kind === 'scroll-cut').length, ov.filter((f) => f.kind === 'scroll-cut'));
    ok(`${tag}: the sheet's buttons are one grid (one start edge, one column width)`, !ov.filter((f) => f.kind === 'misaligned-grid').length, ov.filter((f) => f.kind === 'misaligned-grid'));
    await shot('subsheet-buttons');
    // the Style rows: name at the start, control at the end, centred
    await p.evaluate(() => [...document.querySelectorAll('.sheet h4')].find((x) => /Style|النمط|الأسلوب|المظهر/.test(x.textContent))?.scrollIntoView({ block: 'start' })); await sleep(250);
    const rw = await A.run(p, { pc: kind === 'pc', rtl: lang === 'ar', kinds: ['row-misaligned', 'scroll-cut'], scope: SC });
    ok(`${tag}: the Style rows are list rows (control at the end, centred)`, !rw.filter((f) => f.kind === 'row-misaligned').length, rw.filter((f) => f.kind === 'row-misaligned'));
    ok(`${tag}: the sheet fades at its bottom edge while more is below`, !rw.filter((f) => f.kind === 'scroll-cut').length, rw.filter((f) => f.kind === 'scroll-cut'));
    await shot('subsheet-style');
    await p.evaluate(() => document.querySelector('.sheet .kt-delay-box')?.scrollIntoView({ block: 'center' })); await sleep(250); await shot('subsheet-delay');
    if (long) { ok(`${tag}: no page errors`, !errs.length, errs.slice(0, 3)); await ctx.close(); continue; }
    // 1 slider-fill
    const sl = await A.sliders(p, { scope: SC, rtl: lang === 'ar', drag: true, shot: SHOTS ? (n) => shot('sliders-' + n) : null });
    ok(`${tag}: every slider's fill ends at its thumb (first paint, min, 30 %, max, drag)`, !sl.length, sl);
    // closing the player takes its sheets
    await p.evaluate(() => document.querySelector('.kt-player')?.classList.remove('hide-ui')); await p.keyboard.press('Escape'); await sleep(300);
    await p.evaluate(() => { document.querySelector('.kt-top [data-icon="subtitles"]')?.click(); }); await sleep(900);
    await p.evaluate(() => { document.querySelector('.kt-top [data-icon="back"], .kt-top .pcx-back')?.click(); }); await sleep(900);
    const left = await p.evaluate(() => ({ player: !!document.querySelector('.kt-player'), sheets: [...document.querySelectorAll('.sheet')].map((s) => s.getAttribute('aria-label')) }));
    ok(`${tag}: closing the player leaves none of its sheets over the page`, !left.player && !left.sheets.length, left); await shot('after-close');
    await p.evaluate(() => document.querySelector('.anime-filter-btn')?.click()); await sleep(700); const st2 = await A.stacked(p);
    ok(`${tag}: then Filters opens alone`, !st2.length, st2); await shot('filters-after-close');
    ok(`${tag}: no page errors`, !errs.length, errs.slice(0, 3));
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
