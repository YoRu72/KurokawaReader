// The manga reader's bars on an Android phone (src/views/manga/reader.ts, shared/comic-ts/readBars.ts), over a made-up
// phone whose window changes as the real one's does (helpers/phoneBars.cjs): showing and hiding them changes neither the
// window nor where a page stands, by not one pixel in any frame, and the bars clear the phone's own from their first frame.
// First the shell's half alone (KtReadBars.java as Android 8 to 15: native/readbars.sh, where there is a javac).
// usage: node tests/readbars.cjs [en|ar]      needs: npm run build
const { serve, open, WORK } = require('./helpers/readerPage.cjs'); const { phoneBars, during, PHONE } = require('./helpers/phoneBars.cjs'); const lang = process.argv[2] === 'ar' ? 'ar' : 'en';
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 900)); if (!c) fails++; };
const SOURCES = [{ id: 'alpha', name: 'Paper Harbor', lang: 'en', works: [{ url: '/alpha/lantern', title: 'Lantern Street', author: 'Mira Halden', lists: { en: [[1, 3]] }, groups: { en: 'Harbor Scans' }, pages: { en: { 1: 8 } }, each: 6 }] }];
const SEL = { page: '.comic-stage :is(img, canvas)', top: '.mr-top', foot: '.mr-foot' };
const vars = (p) => p.evaluate(() => Object.fromEntries(['--sys-top', '--sys-bottom', '--sys-left', '--sys-right', '--sys-cut-top', '--sys-hid'].map((k) => [k, document.documentElement.style.getPropertyValue(k)])));
const tap = (p) => p.touchscreen.tap(p.viewportSize().width / 2, p.viewportSize().height / 2); const settle = (p, ms = 700) => p.waitForTimeout(ms);
const quiet = (r) => ({ resizes: r.resizes, roots: r.roots, moved: r.moved, aside: r.aside, first: r.first, last: r.last });

try { const { execFileSync } = require('node:child_process'); execFileSync('javac', ['-version'], { stdio: 'ignore' }); try { ok('the phone\'s half says when the system brought its bars back, on Android 8 to 15', /all passed/.test(execFileSync('sh', [require('node:path').join(__dirname, 'native', 'readbars.sh')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))); } catch (e) { ok('the phone\'s half says when the system brought its bars back, on Android 8 to 15', false, String(e.stdout || e.stderr || e)); } } catch { console.log('skip  the phone\'s half (no javac)'); }

(async () => {
  const { chromium } = require('playwright'); const S = await serve(), br = await chromium.launch(); S.size = () => [800, 2400];
  const start = async (prefs) => { const p = await open(br, S, { lang, sources: SOURCES, prefs, bars: phoneBars }); return p; };
  for (const [mode, name] of [[4, 'a long strip'], [1, 'one page a screen']]) {
    const p = await start({ mode }); await p.read(WORK(), 'n:1'); await p.shown(); await settle(p, 900);
    const v = await vars(p); ok(`${name}: the window lies under the phone's bars, their heights kept`, p.viewportSize().height === PHONE.h && v['--sys-top'] === '36px' && v['--sys-bottom'] === '48px' && v['--sys-cut-top'] === '30px', v);
    const asked = await p.asked(); ok('… asked for once, then hidden with the first page', asked.filter((a) => a[1].on === false).length === 0 && asked.at(-1)[1].show === false && asked.length <= 3 && asked.every((a) => a[0] === 'readBars'), asked);
    if (mode === 4) { await p.evaluate(() => window.__ktReader.viewer.scroll(1)); await settle(p); }
    for (const on of [true, false, true, false]) {
      const r = await during(p, SEL, () => tap(p)); ok(`${name}: the bars ${on ? 'come' : 'go'}, the window and the page stand still in every frame`, r.turned && r.first.away === !on && !r.resizes && !r.moved && !r.aside && !r.high, quiet(r));
      ok('… nothing of the root is changed for it', r.roots === 0, r.roots); if (on) ok('… and in their first frame the top bar clears the clock, the foot the phone\'s buttons', r.first.top === 36 && r.first.foot > 0 && r.first.foot <= PHONE.h - 48 && r.last.foot === r.first.foot, quiet(r));
    }
    const calls = await p.asked(); ok('… the phone is told once each time', JSON.stringify(calls.map((c) => c[1].show)) === '[true,false,true,false]', calls);
    if (mode === 4) {
      const low = () => p.evaluate(() => { const e = document.querySelector('.cm-pnum'); return e.hidden ? null : Math.round(innerHeight - e.getBoundingClientRect().bottom); });
      ok('the page\'s number stands at the very foot while the phone\'s bars are away', (await low()) === 10, await low()); await p.evaluate(() => { window.__phone.back = true; window.__phone.tell(); }); await settle(p); ok('… and above them when the system brought them back by itself', (await low()) === 58, await low()); await p.evaluate(() => { window.__phone.back = false; window.__phone.tell(); });
      await p.evaluate(() => { const P = window.__phone; P.over = true; P.tell(); }); ok('the player over the reader has the window to itself: no room is kept', (await vars(p))['--sys-top'] === '', await vars(p)); await p.evaluate(() => { const P = window.__phone; P.over = false; P.tell(); }); ok('… and the reader has it back when it closes', (await vars(p))['--sys-top'] === '36px', await vars(p));
      await p.evaluate(() => { const c = [...document.querySelectorAll('.comic-stage, .comic-stage *')].find((e) => e.scrollHeight > e.clientHeight + 400 && /auto|scroll/.test(getComputedStyle(e).overflowY)); window.__end = c; c.scrollTop = 1e7; }); await settle(p, 900); const last = []; for (let i = 0; i < 2; i++) last.push(await during(p, SEL, () => tap(p))); ok('at the very end of the chapter it stands still too', last.every((r) => r.turned && !r.resizes && !r.moved && !r.aside), last.map(quiet)); await p.evaluate(() => { window.__end.scrollTop = 600; }); await settle(p, 900); await p.asked();
      await p.turn({ w: 915, h: 412, top: 24, bottom: 0, left: 0, right: 48, cut: { top: 0, bottom: 0, left: 30, right: 0 } }); await settle(p); const t = await during(p, SEL, () => tap(p)); const side = await p.evaluate(() => [...document.querySelectorAll('.mr-top button, .mr-foot button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()).reduce((a, r) => [Math.min(a[0], r.left), Math.max(a[1], r.right)], [1e9, 0]));
      ok('the phone turned: the page still stands still, and the bars clear the camera and the buttons at the sides', !t.resizes && !t.moved && !t.aside && t.first.top === 24 && side[0] >= 30 && side[1] <= 915 - 48, { ...quiet(t), side }); await tap(p); await settle(p); await p.turn({ ...PHONE }); await settle(p); await p.asked();
      await p.evaluate(() => { const r = window.__ktReader.reader, at = r.at; r.close(); window.__mr.openReader(at); }); await p.shown(); await settle(p); const c = await p.asked(); ok('another chapter opened from the reader keeps the window', c.every((a) => a[1].on), c);
    }
    if (mode === 4) await p.keyboard.press('Escape'); else await p.evaluate(() => window.__ktReader.reader.close()); await settle(p, 900); const end = await p.asked(); ok('closed: the window is fitted between the bars again, nothing is kept', end.at(-1)?.[1].on === false && p.viewportSize().height === PHONE.h - 84 && (await vars(p))['--sys-top'] === '', { end, v: await vars(p), size: p.viewportSize() });
    ok('no errors', !p.errs.length, p.errs); await p.ctx.close();
  }
  {
    const p = await start({ mode: 4, cutout: false }); await p.read(WORK(), 'n:1'); await p.shown(); await settle(p, 900); const top = () => p.evaluate(() => document.querySelector('.comic-stage').getBoundingClientRect().top); const r = await during(p, SEL, () => tap(p)); ok('kept out of the camera\'s cutout, the pages begin below it and stay there', !r.resizes && !r.moved && (await top()) === 30, { ...quiet(r), top: await top() }); await p.asked();
    await p.evaluate(() => window.__mr.setReaderPrefs({ full: false })); await settle(p); const off = await p.asked(); ok('«full screen» switched off while reading: the window goes back between the bars', off.length === 1 && off[0][1].on === false && p.viewportSize().height === PHONE.h - 84, off); const s = await during(p, SEL, () => tap(p)); ok('… and nothing is asked of it any more', !s.resizes && !s.moved && !(await p.asked()).length, quiet(s)); await p.ctx.close();
  }
  await br.close(); S.close(); console.log(fails ? `${fails} FAILED` : 'readbars: all good'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
