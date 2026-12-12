// node tests/pcmenus.cjs [--shots <dir>] — the computer player's menus and indicators (src/player/pc/popover.ts,
// speedMenu.ts, hud.ts, audioMenu.ts):
//   · Space held 350 ms plays at 2× with the pill at the top, back on key-up; a short press plays or pauses on key-up;
//   · the volume and speed keys and the wheel over the picture show a card at the top for 1.2 s (no flash text);
//   · a click on the picture plays or pauses, a double click goes full screen;
//   · the speed button opens the speed and sleep menu beside it (no sheet): a speed chosen, the pin making it the
//     default, Customize adding and taking away a speed and minutes, a sleep timer set and cancelled, the button
//     showing the speed or the time left, the wheel over it ±0.25×; Escape and a press outside close it alone;
//   · the audio menu: six tracks with the search (in English and in a language's own script), none found, a track
//     chosen; the sound column's switches and the delay; RTL panel, LTR bars in Arabic;
//   · a phone keeps its sheets.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const VIDEO = process.env.KT_VIDEO || path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/video') ? VIDEO : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.mp4': 'video/mp4', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream';
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctxOf = async (lang, kind = 'pc', theme = 'dark', vp = { width: 1280, height: 800 }, tracks = 6) => {
    const ctx = await br.newContext(kind === 'pc' ? { viewport: vp, colorScheme: theme } : { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: theme });
    await ctx.addInitScript(([lang, kind, theme, tracks]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: theme, settingsLayout: 'list' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      if (kind === 'pc') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d' });
      else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({ addListener: async () => ({ remove() {} }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }) } };
      // (A file with six dubs, as the browser lists them.)
      if (tracks) { const langs = [['ja', 'Japanese', 'Original'], ['en', 'English', 'English 5.1'], ['ar', 'Arabic', ''], ['fr', 'French', ''], ['de', 'German', ''], ['es', 'Spanish', 'Latino']].slice(0, tracks);
        const list = langs.map(([language, , label], i) => ({ language, label, enabled: i === 0, id: String(i), kind: 'main' })); const tl = Object.assign(list.slice(), { length: list.length });
        Object.defineProperty(HTMLMediaElement.prototype, 'audioTracks', { configurable: true, get() { return tl; } }); window.__tracks = list; }
    }, [lang, kind, theme, tracks]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); return { ctx, p };
  };
  const open = async (p, ext = 'webm') => {
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(800);
    await p.evaluate(([port, ext]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/video.${ext}`, name: 'Clip.' + ext } })), [port, ext]);
    await p.waitForSelector('.kt-player video', { timeout: 15000 }); await p.waitForTimeout(1200);
    await p.evaluate(() => document.activeElement?.blur?.());
  };
  const wake = async (p) => { await p.mouse.move(300, 300); await p.mouse.move(310, 305); await p.waitForTimeout(150); };
  const st = (p) => p.evaluate(() => { const v = document.querySelector('.kt-player video'); return { rate: v.playbackRate, paused: v.paused, vol: Math.round(v.volume * 100) / 100, full: !!document.fullscreenElement }; });

  // ---- a computer, English
  { const { ctx, p } = await ctxOf('en'); await open(p);
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = true; v.loop = true; return v.play().catch(() => undefined); }); await p.waitForTimeout(300);
    // (Space held: 2×, the pill; let go: back. A short press: paused on key-up.)
    const s0 = await st(p); await p.keyboard.down('Space'); await p.waitForTimeout(450);
    const held = await st(p); const pill = await p.evaluate(() => { const e = document.querySelector('.pcx-hold'); return e?.classList.contains('on') ? e.textContent : ''; });
    await p.keyboard.up('Space'); await p.waitForTimeout(150); const after = await st(p);
    ok('Space held 350 ms: 2×, the pill «2× speed»; let go: 1× and still playing', !s0.paused && held.rate === 2 && /2×\s*speed/.test(pill) && after.rate === 1 && !after.paused, { s0, held, pill, after });
    await p.keyboard.down('Space'); await p.waitForTimeout(100); const mid = await st(p); await p.keyboard.up('Space'); await p.waitForTimeout(150); const tap = await st(p);
    ok('Space tapped: nothing on key-down, paused on key-up, the speed untouched', !mid.paused && tap.paused && tap.rate === 1, { mid, tap });
    // (The volume and speed cards.)
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = false; v.volume = 0.5; });
    await p.keyboard.press('Equal'); await p.waitForTimeout(120);
    const vc = await p.evaluate(() => ({ on: document.querySelector('.pcx-hud-vol')?.classList.contains('on'), val: document.querySelector('.pcx-hud-vol .pcx-hud-val')?.textContent, flash: document.querySelector('.kt-flash')?.classList.contains('on'), level: !document.querySelector('.kt-level')?.hidden, top: document.querySelector('.pcx-hud-vol')?.getBoundingClientRect().top }));
    ok('volume key: the card at the top with «55%», no flash, no side level', vc.on && vc.val === '55%' && !vc.flash && !vc.level && vc.top < 60, vc);
    await shot(p, 'hud-volume');
    await p.waitForTimeout(1250); ok('the card gone after 1.2 s', !(await p.evaluate(() => document.querySelector('.pcx-hud-vol').classList.contains('on'))));
    await p.keyboard.press('BracketRight'); await p.waitForTimeout(120);
    const sc = await p.evaluate(() => ({ on: document.querySelector('.pcx-hud-speed')?.classList.contains('on'), vol: document.querySelector('.pcx-hud-vol')?.classList.contains('on'), val: document.querySelector('.pcx-hud-speed .pcx-hud-val')?.textContent }));
    ok('speed key: the speed card «1.25×», the volume card hidden', sc.on && !sc.vol && sc.val === '1.25×', sc);
    await shot(p, 'hud-speed');
    await p.keyboard.press('Backspace'); await p.waitForTimeout(120); ok('1× named «Normal»', (await p.evaluate(() => document.querySelector('.pcx-hud-speed .pcx-hud-val').textContent)) === 'Normal');
    // (The wheel over the picture: ±5 %.)
    const box = await p.evaluate(() => { const r = document.querySelector('.kt-stage').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.mouse.move(box.x, box.y); const w0 = await st(p); await p.mouse.wheel(0, -100); await p.waitForTimeout(150); const w1 = await st(p); await p.mouse.wheel(0, 100); await p.mouse.wheel(0, 100); await p.waitForTimeout(150); const w2 = await st(p);
    ok('the wheel over the picture: +5 % up, −5 % down, the card shown', Math.abs(w1.vol - w0.vol - 0.05) < 0.011 && Math.abs(w1.vol - w2.vol - 0.1) < 0.011 && await p.evaluate(() => document.querySelector('.pcx-hud-vol').classList.contains('on')), { w0, w1, w2 });
    // (A click plays or pauses; two go full screen and back.)
    const c0 = await st(p); await p.mouse.click(box.x, box.y); await p.waitForTimeout(200); const c1 = await st(p);
    ok('a click on the picture plays or pauses at once', c0.paused !== c1.paused, { c0, c1 });
    await p.mouse.dblclick(box.x, box.y); await p.waitForTimeout(600); const f1 = await st(p);
    await p.mouse.dblclick(box.x, box.y); await p.waitForTimeout(600); const f2 = await st(p);
    ok('a double click: full screen, again: back', f1.full && !f2.full, { f1, f2 });
    // ---- the speed menu
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.pause(); }); await wake(p);
    const pop = () => p.evaluate(() => { const e = document.querySelector('.pcx-pop[data-pop="speed"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { rows: [...e.querySelectorAll('.pcx-pop-sec:first-child .pcx-pop-row')].map((x) => x.textContent), sleep: [...e.querySelectorAll('.pcx-pop-border .pcx-pop-row')].map((x) => x.textContent), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), w: Math.round(r.width), sheet: !!document.querySelector('body > .sheet') }; });
    await p.click('[data-ctl="speed"]'); await p.waitForTimeout(300); const m1 = await pop();
    ok('speed button: the menu beside it (no sheet), 400 px, the speeds 0.75–2 and Normal', !!m1 && !m1.sheet && m1.w === 400 && JSON.stringify(m1.rows) === JSON.stringify(['0.75×', 'Normal', '1.25×', '1.5×', '2×']) && m1.right === 56 && m1.bottom >= 150, m1);
    ok('sleep column: 30 min, 1 hr, the end of this episode and of the next', JSON.stringify(m1?.sleep) === JSON.stringify(['30 min', '1 hr', 'End of episode', 'End of next episode']), m1?.sleep);
    ok('the bars held while it is open', await p.evaluate(() => !document.querySelector('.kt-player').classList.contains('hide-ui')));
    await shot(p, 'speed-menu');
    await p.click('.pcx-pop-row >> text=1.5×'); await p.waitForTimeout(200);
    const b1 = await p.evaluate(() => { const b = document.querySelector('[data-ctl="speed"]'); return { text: b.textContent, lit: b.classList.contains('lit'), open: !!document.querySelector('.pcx-pop') }; });
    ok('1.5× chosen: the menu closed, the button «1.5×» lit', (await st(p)).rate === 1.5 && b1.text === '1.5×' && b1.lit && !b1.open, b1);
    await p.click('[data-ctl="speed"]'); await p.waitForTimeout(200);
    await p.evaluate(() => [...document.querySelectorAll('.pcx-pop-rowbox')].find((x) => x.textContent === '1.25×')?.querySelector('.pcx-pop-pin')?.click()); await p.waitForTimeout(150);
    ok('the pin: 1.25× every video\'s speed, its row pinned', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player') || localStorage.getItem('kt.player.prefs') || '{}').defaultSpeed === 1.25 || [...document.querySelectorAll('.pcx-pop-rowbox')].some((x) => x.textContent === '1.25×' && x.querySelector('.pcx-pop-pin.is'))));
    await p.click('.pcx-pop-foot-btn'); await p.waitForTimeout(150);
    await p.fill('.pcx-pop-sec:first-child .pcx-pop-input', '1.35'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    await p.fill('.pcx-pop-border .pcx-pop-input', '2'); await p.click('.pcx-pop-border .pcx-pop-seg button:nth-child(2)'); await p.click('.pcx-pop-border .pcx-pop-addbtn'); await p.waitForTimeout(150);
    await p.fill('.pcx-pop-sec:first-child .pcx-pop-input', '9'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    const m2 = await pop(); await shot(p, 'speed-menu-customize');
    ok('Customize: 1.35× and 2 hr added (9× refused), the added ones with a remove button', m2.rows.includes('1.35×') && !m2.rows.includes('9×') && m2.sleep.includes('2 hr') && await p.evaluate(() => document.querySelectorAll('.pcx-pop-x').length === 2), m2);
    await p.evaluate(() => [...document.querySelectorAll('.pcx-pop-rowbox')].find((x) => x.textContent === '1.35×')?.querySelector('.pcx-pop-x')?.click()); await p.waitForTimeout(150);
    ok('… and taken away', !(await pop()).rows.includes('1.35×'));
    await p.click('.pcx-pop-foot-btn'); await p.click('.pcx-pop-row >> text=30 min'); await p.waitForTimeout(1200);
    const b2 = await p.evaluate(() => document.querySelector('[data-ctl="speed"]').textContent);
    ok('30 min set: the button shows the time left', /^(29:5\d|30:00)$/.test(b2), b2);
    await p.click('[data-ctl="speed"]'); await p.waitForTimeout(200); const m3 = await pop(); await shot(p, 'sleep-on');
    ok('the timer\'s row shows the time left; «Cancel timer» there', m3.sleep.some((x) => /^30 min\s*(29:5\d|30:00)$/.test(x)) && m3.sleep.includes('Cancel timer'), m3.sleep);
    await p.click('.pcx-pop-danger'); await p.waitForTimeout(150);
    ok('Cancel timer: off, the button back to the speed', (await p.evaluate(() => document.querySelector('[data-ctl="speed"]').textContent)) === '1.5×');
    // (Escape closes the menu alone; a press outside closes it and plays nothing.)
    await p.click('[data-ctl="speed"]'); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    ok('Escape: the menu closed, the player still there', await p.evaluate(() => !document.querySelector('.pcx-pop') && !!document.querySelector('.kt-player')));
    await p.click('[data-ctl="speed"]'); await p.waitForTimeout(150); const o0 = await st(p); await p.mouse.click(box.x, box.y); await p.waitForTimeout(200); const o1 = await st(p);
    ok('a press outside: closed, the picture not played', await p.evaluate(() => !document.querySelector('.pcx-pop')) && o0.paused === o1.paused, { o0, o1 });
    // (The wheel over the button.)
    await wake(p); const sb = await p.$('[data-ctl="speed"]'); const bb = await sb.boundingBox(); await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await p.mouse.wheel(0, -100); await p.waitForTimeout(100); const r1 = (await st(p)).rate; await p.mouse.wheel(0, 100); await p.mouse.wheel(0, 100); await p.waitForTimeout(100); const r2 = (await st(p)).rate;
    ok('the wheel over the speed button: +0.25×, −0.25×, the volume untouched', r1 === 1.75 && r2 === 1.25, { r1, r2 });
    // (More → Sleep timer: the same menu.)
    await wake(p); await p.click('.pcx-top-r [data-icon="more"]'); await p.waitForSelector('.sheet .dest-row'); await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row')].find((x) => /Sleep timer/.test(x.textContent))?.click()); await p.waitForTimeout(400);
    ok('More → Sleep timer opens the menu, not a sheet', await p.evaluate(() => !!document.querySelector('.pcx-pop[data-pop="speed"]') && !document.querySelector('body > .sheet:not(.closing)')));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    // ---- the audio menu
    await wake(p); await p.click('.pcx-top-r [data-icon="music"]'); await p.waitForTimeout(300);
    const am = () => p.evaluate(() => { const e = document.querySelector('.pcx-pop[data-pop="audio"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { titles: [...e.querySelectorAll('.pcx-track-title')].map((x) => x.textContent), note: e.querySelector('.pcx-pop-note')?.textContent ?? '', count: e.querySelector('.pcx-pop-count')?.textContent, search: !!e.querySelector('.pcx-pop-search-in'), eq: e.querySelectorAll('.pcx-eq input').length, switches: e.querySelectorAll('[role="switch"]').length, checks: e.querySelectorAll('input[type="checkbox"]').length, top: Math.round(r.top), right: Math.round(innerWidth - r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), sheet: !!document.querySelector('body > .sheet') }; });
    const a1 = await am();
    ok('audio button: the menu under it (no sheet), six tracks, the search, the count', !!a1 && !a1.sheet && a1.titles.length === 6 && a1.search && a1.count === '6' && a1.right === 56 && a1.top > 40 && a1.bottom <= 800, a1);
    ok('the sound column: ten bands, switches (no check boxes)', a1?.eq === 10 && a1.switches === 3 && a1.checks === 0, a1);
    await shot(p, 'audio-menu');
    await p.fill('.pcx-pop-search-in', 'jap'); await p.waitForTimeout(100); const s1 = await am();
    await p.fill('.pcx-pop-search-in', 'العربية'); await p.waitForTimeout(100); const s2 = await am();
    await p.fill('.pcx-pop-search-in', 'zzz'); await p.waitForTimeout(100); const s3 = await am(); await shot(p, 'audio-menu-none');
    ok('search: «jap» → the Japanese track, «العربية» → Arabic, «zzz» → none said', JSON.stringify(s1.titles) === '["Original"]' && JSON.stringify(s2.titles) === '["Arabic"]' && !s3.titles.length && /No audio track/.test(s3.note) && s1.count === '1', { s1: s1.titles, s2: s2.titles, s3: s3.note });
    await p.click('.pcx-pop-clear'); await p.waitForTimeout(100);
    await p.click('.pcx-delay-step >> nth=1'); await p.waitForTimeout(100);
    ok('delay +0.1 s shown in the accent', await p.evaluate(() => document.querySelector('.pcx-delay-v').textContent === '+0.10s' && document.querySelector('.pcx-delay-v').classList.contains('on')));
    const eq0 = await p.evaluate(() => document.querySelector('.pcx-am-sound [role="switch"]').getAttribute('aria-checked')); await p.click('.pcx-am-sound [role="switch"] >> nth=0'); const eq1 = await p.evaluate(() => document.querySelector('.pcx-am-sound [role="switch"]').getAttribute('aria-checked'));
    ok('the equaliser switch turns', eq0 !== eq1, { eq0, eq1 });
    await p.click('.pcx-track >> text=English 5.1'); await p.waitForTimeout(150);
    ok('a track chosen: playing, the menu closed', await p.evaluate(() => window.__tracks[1].enabled && !window.__tracks[0].enabled && !document.querySelector('.pcx-pop')));
    ok('no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- Arabic: the panel reads right to left, the bars and cards left to right
  { const { ctx, p } = await ctxOf('ar'); await open(p); await wake(p);
    await p.click('[data-ctl="speed"]'); await p.waitForTimeout(300);
    const r = await p.evaluate(() => ({ pop: document.querySelector('.pcx-pop')?.getAttribute('dir'), bottom: document.querySelector('.kt-bottom')?.getAttribute('dir'), rows: [...document.querySelectorAll('.pcx-pop-sec:first-child .pcx-pop-row')].map((x) => x.textContent) }));
    ok('Arabic: the menu RTL, the bar LTR, Arabic words', r.pop === 'rtl' && r.bottom === 'ltr' && r.rows.includes('عادية'), r);
    await p.keyboard.press('Escape'); await p.keyboard.press('Equal'); await p.waitForTimeout(100);
    ok('Arabic: the card LTR', await p.evaluate(() => document.querySelector('.pcx-hud-vol').getAttribute('dir') === 'ltr'));
    ok('Arabic: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- a phone: its sheets as they were
  { const { ctx, p } = await ctxOf('en', 'phone', 'dark', null, 0); await open(p);
    ok('phone: no menus or cards of a computer', await p.evaluate(() => !document.querySelector('.pcx-hud, .pcx-hold, .pcx-pop, .pcx-speed')));
    await ctx.close(); }

  // ---- pictures for review (--shots): both sizes, both languages, both themes
  if (SHOTS) for (const [w, hh] of [[1280, 720], [1920, 1080]]) for (const lang of ['en', 'ar']) for (const theme of ['dark', 'light']) {
    const { ctx, p } = await ctxOf(lang, 'pc', theme, { width: w, height: hh }); await open(p, process.env.KT_VIDEO ? path.extname(VIDEO).slice(1) : 'webm');
    const tag = `${w}x${hh}-${lang}-${theme}`; await p.evaluate(() => document.querySelector('.kt-player video').pause());
    await wake(p); await p.click('[data-ctl="speed"]'); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `speed-${tag}.png`) });
    await p.click('.pcx-pop-row >> nth=6').catch(() => undefined); await p.waitForTimeout(300); await wake(p); await p.click('[data-ctl="speed"]'); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `sleep-${tag}.png`) });
    await p.keyboard.press('Escape'); await p.keyboard.press('Equal'); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `hud-volume-${tag}.png`) });
    await p.waitForTimeout(1300); await p.keyboard.press('BracketRight'); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `hud-speed-${tag}.png`) });
    await p.waitForTimeout(1300); await p.keyboard.down('Space'); await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `hold-${tag}.png`) }); await p.keyboard.up('Space');
    await p.evaluate(() => document.querySelector('.kt-player video').pause()); await wake(p); await p.click('.pcx-top-r [data-icon="music"]'); await p.waitForTimeout(400);
    if (await p.$('.pcx-pop-search-in')) { await p.fill('.pcx-pop-search-in', lang === 'ar' ? 'ال' : 'e'); await p.waitForTimeout(150); }
    await p.screenshot({ path: path.join(SHOTS, `audio-${tag}.png`) });
    await ctx.close();
  }
  async function shot(p, name) { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
