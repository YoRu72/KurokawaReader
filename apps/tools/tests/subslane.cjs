// node tests/subslane.cjs — the subtitles lane in the PC player (A, B, C, D), on a small clip with generated subtitles
// (the clip is served without ranges, so it stays at 0 s: every line spans the start):
//  D  the open's pick: the reader's first language (Arabic), within it the styled ASS over the plain SRT, though the
//     source flags the English SRT default; the panel's rows mark Default / Forced / HI;
//  A  the style reaches what is showing at once: a plain track's size and colour (CSS), a styled track's dialogue
//     (resized by the panel's size stepper; «Override with my style» — the appearance bar's advanced menu, a role=switch —
//     restyles the dialogue, never the sign);
//  B  T: «Subtitles off», then back with the same tracks and the delay set while watching, «Subtitles: Arabic»;
//  C  the controls showing lift a bottom plain line above them; an ASS dialogue only with override on; a sign never.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
{ const miss = [path.join(__dirname, 'fixtures', 'clip-320x180.webm'), path.join(DIST, 'index.html')].filter((f) => !fs.existsSync(f)); if (miss.length) { console.log('FAIL missing (build first?): ' + miss.join(', ')); process.exit(1); } }
const jassubHere = fs.existsSync(path.join(DIST, 'assets', 'jassub', 'jassub-worker.wasm'));
const cue = (a, b, s) => `${a}\n00:00:00,000 --> 00:00:30,000\n${s}\n`;
const SUBS = {
  'Show 04.en.srt': cue(1, 0, 'An English line') + '\n2\n00:00:31,000 --> 00:00:40,000\nLater\n',
  'Show 04.ar.srt': cue(1, 0, 'سطر عربي عادي') + '\n2\n00:00:31,000 --> 00:00:40,000\nبعد\n',
  'Show 04.en.sdh.srt': cue(1, 0, '[DOOR CREAKS]\nJOHN: Hello') + '\n2\n00:00:31,000 --> 00:00:40,000\nLater\n',
  'Show 04.ar.ass': ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1920', 'PlayResY: 1080', '', '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Liberation Sans,64,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,60,60,40,1',
    'Style: Signs,Liberation Sans,80,&H0000FFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,4,0,5,10,10,10,1',
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    'Dialogue: 0,0:00:00.00,0:00:30.00,Default,,0,0,0,,Dialogue line here', 'Dialogue: 0,0:00:30.00,0:00:40.00,Default,,0,0,0,,Later',
    'Dialogue: 1,0:00:00.00,0:00:30.00,Signs,,0,0,0,,{\\pos(320,540)}SIGN'].join('\n'),
};
(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p.startsWith('/subs/')) { const n = p.slice(6); if (SUBS[n] === undefined) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end(SUBS[n]); return; }
    const f = p === '/clip.webm' ? path.join(__dirname, 'fixtures', 'clip-320x180.webm') : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.wasm': 'application/wasm', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'dark' });
  // (Offline: a font the sign names, fetched from the web mid-test, would rightly redraw the sign in it.)
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  await ctx.addInitScript(() => { if (location.protocol !== 'http:') return; if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['ar', 'en'], lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const sleep = (ms) => p.waitForTimeout(ms);
  // («Use my style» turned on or off opens the styled track again with the reader's font or the file's own (S10): the
  // renderer is back, styled, once the player says again what the dialogue clears — data-ass-clear, gone meanwhile.)
  const assBack = async (want = () => true) => { for (let i = 0; i < 60; i++) { const v = await p.evaluate(() => document.querySelector('.kt-player').dataset.assClear); if (v !== undefined && want(v)) { await sleep(400); return v; } await sleep(200); } return 'none'; };
  const open = async (subs) => {
    await p.goto('about:blank'); await p.goto(`http://127.0.0.1:${port}/#/`); await sleep(700);
    await p.evaluate(([port, subs]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/clip.webm?Show%2004.webm`, name: 'Show 04.webm', subs: subs.map((n) => `http://127.0.0.1:${port}/subs/${encodeURIComponent(n)}`) } })), [port, subs]);
    await p.waitForSelector('.kt-player', { timeout: 15000 }); await sleep(2500);
    await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); document.querySelectorAll('.kt-hint').forEach((x) => x.remove()); }); await sleep(800);
  };
  // (A computer's subtitles: the panel beside the button and the appearance bar — pc/subPanel.ts, pc/subStyleBar.ts.)
  const closeSheets = async () => { for (let i = 0; i < 3 && (await p.$('.pcx-pop, .pcx-sb-wrap')); i++) { await p.keyboard.press('Escape'); await sleep(150); } await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove())); };
  const showUi = async () => { await p.mouse.move(640, 300); await sleep(50); await p.mouse.move(660, 320); await sleep(500); };
  const hideUi = async () => { await p.evaluate(() => document.querySelector('.kt-player').classList.add('hide-ui')); await sleep(700); };
  const menu = async () => { await closeSheets(); await showUi(); await p.evaluate(() => document.querySelector('[data-ctl="subs-menu"]')?.click()); await p.waitForSelector('.pcx-subpanel .pcx-sp-row', { timeout: 8000 }).catch(() => undefined);
    await p.evaluate(() => document.querySelector('.pcx-sp-all')?.click()); await sleep(150);
    return p.evaluate(() => [...document.querySelectorAll('.pcx-subpanel .pcx-sp-row')].map((x) => ({ slot: x.dataset.slot, on: x.classList.contains('sel'), marks: [...x.querySelectorAll('.pcx-sp-tag')].map((m) => m.textContent) }))); };
  /** The panel's size stepper stepped to `v` (5 % a click). */
  const sizeTo = async (v) => { await menu(); for (let i = 0; i < 60; i++) { const cur = await p.evaluate(() => Number(document.querySelector('.pcx-sp-size .pcx-sp-v').textContent.replace(/[^0-9]/g, ''))); if (cur === v) break; await p.evaluate((up) => document.querySelectorAll('.pcx-sp-size .pcx-sp-step')[up ? 1 : 0].click(), cur < v); } await closeSheets(); };
  /** The appearance bar's advanced menu, open. */
  const advanced = async () => { await menu(); await p.evaluate(() => document.querySelector('.pcx-sp-tools .pcx-pop-close').click()); await p.waitForSelector('.pcx-sb', { timeout: 4000 }); await p.evaluate(() => document.querySelector('.pcx-sb-adv').click()); await p.waitForSelector('.pcx-sb-override', { timeout: 4000 }); };
  const cueBox = () => p.evaluate(() => { const c = document.querySelector('.kt-subs:not(.top) .kt-cue'); if (!c) return null; const r = c.getBoundingClientRect(); const s = getComputedStyle(c); return { text: c.textContent, size: parseFloat(s.fontSize), color: s.color, bottom: r.bottom }; });
  const barTop = () => p.evaluate(() => { const h = parseFloat(document.querySelector('.kt-player').style.getPropertyValue('--kt-bottom-h')) || 0; return innerHeight - h; });
  let shotN = 0; const region = async (y0, y1, w = 1280) => { const b = await p.screenshot({ clip: { x: 0, y: y0, width: w, height: y1 - y0 } }); if (process.env.KT_SHOTS) fs.writeFileSync(path.join(process.env.KT_SHOTS, `subslane-${String(++shotN).padStart(2, '0')}.png`), b); return b; };
  /** Only the track whose slot matches `re` on (the others unticked first). */
  const only = async (re) => { await menu(); await p.evaluate((src) => { const re = new RegExp(src); for (const x of document.querySelectorAll('.pcx-subpanel .pcx-sp-row')) if (re.test(x.dataset.slot) && !x.classList.contains('sel')) { x.querySelector('.pcx-sp-pick').click(); break; } }, re.source); await sleep(700); await closeSheets(); };
  const pressT = async () => { await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press('KeyT'); await sleep(350); return p.evaluate(() => document.querySelector('.kt-hpill.kt-say')?.textContent ?? ''); };

  // ---- D and the marks
  await open(['Show 04.en.srt', 'Show 04.ar.srt', 'Show 04.ar.ass', 'Show 04.en.sdh.srt']);
  let rows = await menu();
  const on = rows.filter((r) => r.on).map((r) => r.slot);
  ok('D: Arabic first: the Arabic ASS on (styled over the Arabic SRT), though the English SRT is the source\'s default', on.length === 1 && /ar\.ass/.test(on[0]), rows);
  ok('marks: the source\'s default (the English SRT) and the SDH file marked', rows.find((r) => /en\.srt/.test(r.slot))?.marks.includes('Default') && rows.find((r) => /sdh/.test(r.slot))?.marks.includes('HI/SDH'), rows);
  // ---- A on ASS (the renderer drawing the page: built with jassub)
  if (!jassubHere) console.log('     (jassub not in dist: the ASS checks are skipped — npm install)');
  else {
    await closeSheets(); await hideUi();
    const assOn = await p.evaluate(() => !document.querySelector('.kt-ass').hidden); ok('A: the styled renderer draws the ASS', assOn);
    const vr = await p.evaluate(() => { const st = document.querySelector('.kt-player').style; return { t: parseFloat(st.getPropertyValue('--vr-t')), h: parseFloat(st.getPropertyValue('--vr-h')) }; });
    const signY = [Math.round(vr.t + vr.h * 0.4), Math.round(vr.t + vr.h * 0.6)]; const dlgY = [Math.round(vr.t + vr.h * 0.78), Math.round(vr.t + vr.h * 0.99)];
    // (The sign at the left, halfway down: nothing of the player's own is drawn there.)
    const sign = () => region(signY[0], signY[1], 560);
    const sign0 = await sign(), dlg0 = await region(...dlgY);
    await sizeTo(180); await hideUi(); await sleep(600);
    const sign1 = await sign(), dlg1 = await region(...dlgY);
    ok('A: the size setting resizes the ASS dialogue at once (no reopen)', !dlg1.equals(dlg0)); ok('A: …and never the sign', sign1.equals(sign0));
    await advanced(); const sw = await p.evaluate(() => { const i = document.querySelector('.pcx-sb-override'); return i && { role: i.getAttribute('role'), aria: i.getAttribute('aria-checked') }; });
    ok('A: «Override with my style» is a switch (role=switch), off at first', sw && sw.role === 'switch' && sw.aria === 'false', sw);
    await p.evaluate(() => document.querySelector('.pcx-sb-override').click()); await closeSheets(); await hideUi(); await assBack(); await sleep(600);
    const sign2 = await sign(), dlg2 = await region(...dlgY);
    ok('A: override on restyles the dialogue live', !dlg2.equals(dlg1)); ok('A: override leaves the sign alone', sign2.equals(sign0));
    // C on ASS (0.27.1): the controls showing move nothing — the dialogue (override on) and the sign stay where they are
    // (The bar draws over the dialogue's band while it shows: compared once it hid again, and what the renderer was told meanwhile.)
    await showUi(); await sleep(600); const clearOn = await p.evaluate(() => document.querySelector('.kt-player').dataset.assClear); const sign3 = await sign(); await hideUi(); await sleep(600); const dlg3 = await region(...dlgY);
    ok('C: controls showing leave the ASS dialogue where it is (override on: nothing cleared, the same after)', clearOn === '0' && dlg3.equals(dlg2), clearOn); ok('C: …the sign never moves', sign3.equals(sign0));
    await advanced(); await p.evaluate(() => document.querySelector('.pcx-sb-override').click()); await closeSheets(); await sizeTo(100); await assBack();
    await hideUi(); await showUi(); await sleep(300); const clearOff = await p.evaluate(() => document.querySelector('.kt-player').dataset.assClear);
    ok('C: nothing cleared for the controls, override on or off', clearOn === '0' && clearOff === '0', { clearOn, clearOff });
  }
  // ---- B: T with the delay set while watching
  await closeSheets(); await p.evaluate(() => document.activeElement?.blur?.()); for (let i = 0; i < 15; i++) await p.keyboard.press('KeyZ'); await sleep(200);
  const before = (await menu()).filter((r) => r.on).map((r) => r.slot); await closeSheets();
  let fl = await pressT(); let now = (await menu()).filter((r) => r.on); await closeSheets();
  ok('B: T: off, «Subtitles off» said', now.length === 0 && /Subtitles off/.test(fl), { fl, now });
  fl = await pressT(); now = (await menu()).filter((r) => r.on).map((r) => r.slot);
  const delay = await p.evaluate(() => document.querySelector('.pcx-sp-delay .pcx-sp-v')?.textContent.replace(/\s*s$/, '').replace('−', '-')); await closeSheets();
  ok('B: T again: exactly the same track back, «Subtitles: Arabic» said', JSON.stringify(now) === JSON.stringify(before) && /Subtitles: Arabic/.test(fl), { fl, now, before });
  ok('B: …with the delay set while watching (−1.50), not the open\'s', delay === '-1.50', delay);
  // ---- A and C on a plain track: the Arabic SRT chosen in the menu
  await only(/ar\.srt/);
  await hideUi(); const c0 = await cueBox(); await showUi(); const c1 = await cueBox(); const bar = await barTop();
  ok('C: a bottom plain line stays at its place while the controls show (0.27.1: no lift)', c0 && c1 && Math.abs(c1.bottom - c0.bottom) < 0.5, { c0, c1, bar });
  await advanced(); await p.keyboard.press('Escape'); await p.evaluate(() => { const c = document.querySelector('.pcx-sb-any'); c.value = '#7fd4ff'; c.dispatchEvent(new Event('input', { bubbles: true })); }); await closeSheets(); await sizeTo(140); await sleep(300); await hideUi();
  const c2 = await cueBox(); ok('A: a plain line takes the new size and colour at once', c2 && c2.size > c0.size * 1.25 && c2.color === 'rgb(127, 212, 255)', { c0, c2 });
  // ---- S3 drawn: the SDH file with «Hide sound descriptions»
  await only(/sdh/);
  await menu(); await p.evaluate(() => document.querySelector('.pcx-sp-sdh .pcx-switch').click()); await sleep(300); await closeSheets();
  const sdh = await p.evaluate(() => document.querySelector('.kt-subs:not(.top)')?.innerText.trim());
  ok('S3: «Hide sound descriptions» takes [DOOR CREAKS] and «JOHN:» away at once', sdh === 'Hello', sdh);
  // ---- Harbor's look (S13, S15, S18) on a plain line: the dot while a subtitle is on, the soft shadow, the outline
  // ring, the text opacity and the box in its colour, padded in ems, the lines 1.2 tall
  await only(/ar\.srt/); await hideUi();
  const look = () => p.evaluate(() => { const c = document.querySelector('.kt-subs:not(.top) .kt-cue'); const s = c && getComputedStyle(c); const b = document.querySelector('.kt-player button[data-icon="subtitles"]'); const d = b && getComputedStyle(b, '::after');
    return s && { shadows: s.textShadow === 'none' ? 0 : s.textShadow.split(/,(?![^(]*\))/).length, shadow: s.textShadow, bg: s.backgroundColor, op: Number(s.opacity), lh: Math.round(parseFloat(s.lineHeight) / parseFloat(s.fontSize) * 100) / 100, pad: Math.round(parseFloat(s.paddingTop) / parseFloat(s.fontSize) * 100) / 100, dot: d && d.content !== 'none' ? d.backgroundColor : null, held: b && getComputedStyle(b).position === 'relative' }; });
  let lk = await look();
  ok('S13: the subtitles button has a green dot (on the button itself) while a subtitle is on', lk && lk.dot === 'rgb(52, 211, 153)' && lk.held, lk);
  ok('S18: «Shadow»: Harbor\'s three soft layers (0 1px 2px, 0 2px 6px, 0 0 18px), lines 1.2 em tall', lk && lk.shadows === 3 && /18px/.test(lk.shadow) && lk.lh === 1.2, lk);
  const adv = async (fn) => { await advanced(); await p.evaluate(fn); await sleep(150); await closeSheets(); await hideUi(); };
  await adv(() => [...document.querySelectorAll('.pcx-sb-edge button')].find((b) => /Outline/.test(b.textContent)).click());
  lk = await look(); ok('S18: «Outline»: a ring of hard shadows round the letters (2 px: 12 of them), no stroke over them', lk && lk.shadows === 12 && /0px 2px 0px/.test(lk.shadow), lk);
  for (let i = 0; i < 3; i++) await adv(() => document.querySelector('.pcx-sb-opacity button').click());
  lk = await look(); ok('S15: «Text opacity» stepped down three times: the line at 70 %', lk && Math.abs(lk.op - 0.7) < 0.01, lk);
  await adv(() => { [...document.querySelectorAll('.pcx-sb-edge button')].find((b) => /Box/.test(b.textContent)).click(); const c = document.querySelector('.pcx-sb-boxcol'); c.value = '#1a237e'; c.dispatchEvent(new Event('input', { bubbles: true })); });
  lk = await look(); ok('S15/S18: «Box» in the colour chosen at its opacity (60 %), padded .18 em', lk && lk.bg === 'rgba(26, 35, 126, 0.6)' && lk.pad === 0.18, lk);
  await pressT(); lk = await p.evaluate(() => { const b = document.querySelector('.kt-player button[data-icon="subtitles"]'); return getComputedStyle(b, '::after').content; });
  ok('S13: subtitles off: no dot', lk === 'none', lk); await pressT();
  // ---- S17: the browser's floating window: the line on screen copied into a text track while it is open, let go after
  const pipT = async (ev) => { await p.evaluate((ev) => document.querySelector('.kt-video').dispatchEvent(new Event(ev)), ev); await sleep(700);
    return p.evaluate(() => { const v = document.querySelector('.kt-video'); const tr = [...v.textTracks].find((x) => x.label === 'kt-pip'); return tr ? { mode: tr.mode, cues: [...(tr.cues ?? [])].map((c) => c.text) } : null; }); };
  let pt = await pipT('enterpictureinpicture'); ok('S17: in picture-in-picture the line on screen is a showing text track of the video', pt && pt.mode === 'showing' && pt.cues.length === 1 && /سطر عربي/.test(pt.cues[0]), pt);
  pt = await pipT('leavepictureinpicture'); ok('S17: …let go when the window closes', pt && pt.mode === 'disabled' && pt.cues.length === 0, pt);
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
