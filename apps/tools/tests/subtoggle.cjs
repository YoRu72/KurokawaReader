// node tests/subtoggle.cjs — the owner's «T» (PC player): T turns subtitles off, remembering which were on (the first
// and the second), and on again with exactly those — PER VIDEO, kept with the video's saved state: reopened another day
// with subtitles off, T brings back the ones last used on THAT video; with nothing remembered, the track the app picks
// at open (the preferred language). By the physical key (an Arabic layout's «ف» works), never while typing in a field;
// the subtitle panel's rows follow (the one on and the second); a brief «Subtitles off» / «Subtitles: Arabic» is said (subtogglestate.cjs has the state model). The «?» list and Settings → Shortcuts list it; «Show the time» moved off T.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const SRT = { en: '1\n00:00:00,000 --> 00:00:30,000\nAn English line\n\n', ar: '1\n00:00:00,000 --> 00:00:30,000\nسطر عربي\n\n' };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

// (The clips are in the repository — tests/fixtures/clip-*.webm, kept by .gitignore's exception —: one missing is said as
// such, not as a player that draws nothing — the 0.27 Preflight failed this way while every local run passed.)
{ const miss = [path.join(__dirname, 'fixtures', 'clip-320x180.webm')].filter((f) => !fs.existsSync(f)); if (miss.length) { console.log('FAIL the test clips are missing (not in the checkout?): ' + miss.map((f) => path.basename(f)).join(', ')); process.exit(1); } }
(async () => {
  const K = await load('player/keyTable.ts'); const d = Object.fromEntries(K.KEY_ACTIONS.map((a) => [a.id, a.keys]));
  ok('the table: «Turn subtitles on/off» on T (rebindable), «Show the time» moved to a free key', (d.toggleSubs ?? [])[0] === 'KeyT' && !K.KEY_ACTIONS.find((a) => a.id === 'toggleSubs')?.fixed && !(d.showTime ?? []).includes('KeyT') && (d.showTime ?? []).length > 0, { toggleSubs: d.toggleSubs, showTime: d.showTime });
  const all = K.KEY_ACTIONS.flatMap((a) => a.keys); ok('no key bound twice', all.length === new Set(all).size, all.filter((k, i) => all.indexOf(k) !== i));
  for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) ok(`${l}: the action named`, /\bscToggleSubs:/.test(fs.readFileSync(path.join(SRC, 'i18n', `${l}.ts`), 'utf8')));
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const m = /^\/(en|ar)\.srt$/.exec(p);
    if (m) { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end(SRT[m[1]]); return; }
    const f = p === '/clip.webm' ? path.join(__dirname, 'fixtures', 'clip-320x180.webm') : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  await ctx.addInitScript(() => { if (location.protocol !== 'http:') return; if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['ar', 'en'], lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const open = async (name = 'Show 04.webm') => {
    await p.goto('about:blank');   // (one player at a time: the page left, as a reopen another day)
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(700);
    await p.evaluate(([port, name]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/clip.webm?${encodeURIComponent(name)}`, name, subs: [`http://127.0.0.1:${port}/ar.srt`, `http://127.0.0.1:${port}/en.srt`] } })), [port, name]);
    await p.waitForSelector('.kt-player', { timeout: 15000 }); await p.waitForTimeout(1800);
  };
  // (What is on: the subtitle panel's rows — pc/subPanel.ts: the one on and the second —, and the lines drawn.)
  const closePanel = async () => { if (await p.$('.pcx-pop')) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); } await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove())); };
  const panel = async () => { await closePanel(); await p.mouse.move(640, 300); await p.mouse.move(660, 320); await p.evaluate(() => document.querySelector('[data-ctl="subs-menu"]')?.click()); await p.waitForSelector('.pcx-subpanel .pcx-sp-row', { timeout: 5000 }).catch(() => undefined); await p.evaluate(() => document.querySelector('.pcx-sp-all')?.click()); await p.waitForTimeout(200); };
  const onNow = async () => { await panel();
    const r = await p.evaluate(() => ({ on: [...document.querySelectorAll('.pcx-subpanel .pcx-sp-row')].filter((x) => x.classList.contains('sel') || x.classList.contains('sec')).map((x) => x.dataset.slot).sort(), text: [...document.querySelectorAll('.kt-subs .kt-cue')].map((x) => x.textContent).join(' | ') }));
    await closePanel(); return r; };
  const pressT = async (key = 't') => { await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press(key === 't' ? 'KeyT' : key); await p.waitForTimeout(500); };
  await open();
  let r = await onNow(); ok('opened: the preferred language (Arabic) on', r.on.length === 1 && /ar\.srt/.test(r.on[0]), r);
  // (The second ticked as well: both on.)
  await panel(); await p.evaluate(() => [...document.querySelectorAll('.pcx-subpanel .pcx-sp-row')].find((x) => !x.classList.contains('sel'))?.querySelector('.pcx-sp-sec').click()); await p.waitForTimeout(300);
  const both = (await onNow()).on; ok('two ticked', both.length === 2, both);
  await pressT(); r = await onNow();
  ok('T: every subtitle off, nothing drawn', r.on.length === 0 && !r.text, r);
  ok('T: a brief «Subtitles off» said (the flash, nothing in the menu)', /Subtitles off/.test(await p.evaluate(() => document.querySelector('.kt-hpill.kt-say')?.textContent ?? '')) && !/Subtitles off/.test(await p.evaluate(() => document.querySelector('.pcx-subpanel')?.textContent ?? '')));
  await pressT(); r = await onNow();
  ok('T again: exactly those two back (first and second)', JSON.stringify(r.on) === JSON.stringify(both), { now: r.on, was: both });
  await pressT(); r = await onNow(); ok('T: off again', r.on.length === 0, r);
  // (Another day: the player opened again with subtitles off — T brings back the ones last used on this video.)
  await p.evaluate(() => document.querySelector('.kt-top [data-icon="back"], .kt-top button')?.click()); await p.reload(); await open(); r = await onNow();
  ok('reopened: still off (remembered for this video)', r.on.length === 0, r);
  await pressT(); r = await onNow();
  ok('reopened, T: the two last used on THIS video back', JSON.stringify(r.on) === JSON.stringify(both), { now: r.on, was: both });
  // (While typing in a field, T is a letter.)
  await p.evaluate(() => { const i = document.createElement('input'); i.id = 'typing'; document.querySelector('.kt-player').append(i); i.focus(); }); await p.keyboard.press('KeyT'); await p.waitForTimeout(400);
  const typed = await p.evaluate(() => document.getElementById('typing').value); await p.evaluate(() => document.getElementById('typing').remove()); r = await onNow();
  ok('typing in a field: T types, subtitles untouched', typed === 't' && r.on.length === 2, { typed, on: r.on });
  // (Another video, nothing remembered: T after turning off by hand brings the preferred language.)
  await open('Other 05.webm'); await onNow(); await panel(); await p.waitForFunction(() => !!document.querySelector('.pcx-subpanel .pcx-sp-row.sel'), null, { timeout: 8000 }).catch(() => undefined); await p.evaluate(() => document.querySelector('.pcx-subpanel .pcx-sp-row.sel .pcx-sp-pick')?.click()); await p.waitForTimeout(300); await closePanel();
  await p.evaluate(() => { const k = 'kt.player.memory'; for (const s of Object.keys(localStorage)) if (s.startsWith(k)) { const m = JSON.parse(localStorage.getItem(s)); for (const v of Object.values(m)) { delete v.subsOn; } localStorage.setItem(s, JSON.stringify(m)); } });
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove())); await pressT(); r = await onNow(); ok('nothing remembered: T brings the preferred-language track', r.on.length === 1 && /ar\.srt/.test(r.on[0]), r);
  // (The «?» list names it with its key.)
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove())); await p.keyboard.press('Shift+Slash'); await p.waitForTimeout(500);
  const help = await p.evaluate(() => document.querySelector('.sheet')?.textContent ?? ''); ok('the «?» list: «Turn subtitles on or off» with T', /TTurn subtitles on or off|Turn subtitles on or offT/.test(help.replace(/\s+/g, '')) || /T\s*Turn subtitles on or off/.test(help), help.slice(help.indexOf('Subtitles') - 20, help.indexOf('Subtitles') + 400));
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
