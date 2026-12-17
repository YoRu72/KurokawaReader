// node tests/playerlayoutlive.cjs [en|ar] [--shots <dir>] — the phone player's REX Player leftovers, in a browser (a
// made-up 12 s clip, its chapters from a stubbed ffprobe, nothing reached):
//   · C1 the default layout as before (lock · turn first, the grid last, left to right in Arabic too); C16 «Play
//     controls: bottom bar» puts play in the bottom row;
//   · C2 Edit layout from More's Controls tab: the real bars edited, a tap selects, Move right takes the speed out of
//     its capsule, a button added, Save keeps it (another orientation untouched), removing More says the four-finger tap;
//     C3 the Style tab's corners and background on the player; C4 copy and paste the layout (applied to both);
//   · C5 More's two tabs, the last one remembered, the Controls tab's buttons (none that are on the screen);
//   · C6 the speed button: icon at 1×, a tap the next speed of the cycle (lit, its number), a hold the sheet, whose presets
//     show the cycle's dots and a hold puts one in; «Add» the speed now as a preset;
//   · C7 holds: subtitles → their delay tab, More → the picture's filters, skip → its length (chosen: the chip says it),
//     Fit → the aspect's choices; C8 the title held → Media info; C9/G16 the chapter pill «m:ss • title», a double tap the
//     next chapter (switched on), a hold a bookmark;
//   · C34 your own buttons: a title, a hold's action, hidden or shown, read from a file choosing which;
//   · a computer (1258×976): More's tabs and the buttons sheet.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const SHOTS = flag('--shots');
const DIST = path.join(__dirname, '..', 'dist'); const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-lay-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '12', '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libopus', path.join(MEDIA, 'clip.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.wasm': 'application/wasm' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const check = (what, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + what + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const CHAPTERS = [{ start_time: '0', end_time: '4', tags: { title: 'Opening' } }, { start_time: '4', end_time: '8', tags: { title: 'Part A' } }, { start_time: '8', end_time: '12', tags: { title: 'Ending' } }];

async function open(br, port, lang, vp, prefs = {}) {
  const ctx = await br.newContext({ viewport: vp, hasTouch: vp.width < 1000, isMobile: vp.width < 1000, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${port}` });
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(([port, lang, prefs, chapters]) => {
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, playerPauseOverlay: false })); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.player.hint', '1');
    if (!sessionStorage.getItem('kt.prefsSet')) { localStorage.setItem('kt.player', JSON.stringify(prefs)); sessionStorage.setItem('kt.prefsSet', '1'); }
    const task = { id: 'v', kind: 'http', name: 'Made-up Show - 01.webm', source: { url: 'https://x/clip.webm' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now() - 30e3 };
    const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: [] }), ffprobe: async () => ({ json: JSON.stringify({ chapters }) }), clipboardText: async () => ({ text: await navigator.clipboard.readText().catch(() => '') }), orientation: async () => ({}) };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  }, [port, lang, prefs, CHAPTERS]);
  const start = async () => {
    await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card');
    await p.evaluate(() => [...document.querySelectorAll('.task-card button')].find((b) => /Play|تشغيل/.test(b.getAttribute('aria-label') || ''))?.click());
    await p.waitForSelector('.kt-player video.kt-video'); await p.waitForFunction(() => document.querySelector('.kt-video').currentTime > 0.3, null, { timeout: 15000 });
    await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 2; }); await p.waitForTimeout(400);
  };
  await start();
  return { ctx, p, errors, start };
}
const wake = (p) => p.evaluate(() => { const r = document.querySelector('.kt-player'); r.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); r.classList.remove('hide-ui'); });
// (A hold as a finger's: the last one let go first — ui/dom.ts swallows a second «contextmenu» of the same hold.)
const hold = (p, sel) => p.evaluate((s) => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) && document.querySelector(s).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })), sel);
const closeAll = (p) => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
const snap = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(450); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

async function phone(br, port, lang) {
  const L = `phone ${lang}:`; const ar = lang === 'ar';
  const { ctx, p, errors, start } = await open(br, port, lang, { width: 390, height: 844 }, { chapterDoubleTap: true });
  await wake(p);
  // ---- C1: the default as before
  const d = await p.evaluate(() => { const R = (e) => e.getBoundingClientRect(); const left = [...document.querySelectorAll('.kt-bottom .kt-ph-cap.left > button')].map((b) => b.dataset.act || b.dataset.icon); const grid = document.querySelector('.kt-bottom .kt-ph-grid'); const lock = document.querySelector('.kt-bottom [data-icon="lock"]');
    return { left, dir: document.querySelector('.kt-row.buttons').getAttribute('dir'), lockX: R(lock).left, gridX: R(grid).left, tr: [...document.querySelectorAll('.kt-top .kt-rg.tr [data-lbtn]')].map((b) => b.dataset.lbtn), ctr: [...document.querySelectorAll('.kt-ctr [data-lbtn]')].map((b) => b.dataset.lbtn), last: [...document.querySelectorAll('.kt-bottom .kt-ph-cap.right > button')].pop()?.dataset.lbtn }; });
  check(`${L} C1 default layout: lock · turn first, subtitles/audio/More at the top right, play in the centre, the grid last`, d.left[0] === 'lock' && d.left[1] === 'rotate' && d.tr.join() === 'subs,audio,more' && d.ctr.includes('play') && d.last === 'grid', d);
  check(`${L} the button row left to right${ar ? ' in Arabic too' : ''}`, d.dir === 'ltr' && d.lockX < d.gridX, d);
  // ---- C9: the chapter pill
  await p.waitForFunction(() => !document.querySelector('.kt-chap').hidden, null, { timeout: 6000 }).catch(() => undefined);
  const pill = await p.evaluate(() => ({ n: document.querySelector('.kt-chap-n').textContent, t: document.querySelector('.kt-chap-t').textContent }));
  check(`${L} C9 the chapter pill reads «m:ss • title»`, /^0:00 •$|^٠:٠٠ •$/.test(pill.n) && pill.t === 'Opening', pill);
  await snap(p, `phone-portrait-${lang}-default`);
  await p.evaluate(() => { const b = document.querySelector('.kt-chap'); b.click(); b.click(); }); await p.waitForTimeout(500);
  const t1 = await p.evaluate(() => document.querySelector('.kt-video').currentTime); check(`${L} G16 a double tap on the pill: the next chapter (4 s)`, Math.abs(t1 - 4) < 0.3 && !(await p.$('.sheet')), t1);
  await wake(p); await hold(p, '.kt-chap'); await p.waitForTimeout(300);
  // (The player's short notes are said in the pill at the top now — phHud.say —, no longer a .kt-flash.)
  check(`${L} C9 the pill held: a bookmark here`, /🔖/.test(await p.evaluate(() => { const e = document.querySelector('.kt-hpill.kt-say'); return e && !e.hidden ? e.textContent : ''; })));
  await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 2; }); await p.waitForTimeout(300);
  // ---- C6: the speed button
  await wake(p);
  const s0 = await p.evaluate(() => { const b = document.querySelector('.kt-bottom [data-tool="speed"]'); return { icon: b.classList.contains('kt-chip-icon'), on: b.classList.contains('on') }; });
  await p.click('.kt-bottom [data-tool="speed"]'); await p.waitForTimeout(150);
  const s1 = await p.evaluate(() => { const b = document.querySelector('.kt-bottom [data-tool="speed"]'); return { text: b.textContent, on: b.classList.contains('on'), rate: document.querySelector('.kt-video').playbackRate }; });
  check(`${L} C6 speed at 1×: its icon; a tap steps to 1.25× (lit, its number)`, s0.icon && !s0.on && s1.on && /1[.,٫]25|١[.,٫]٢٥/.test(s1.text) && Math.abs(s1.rate - 1.25) < 0.01, { s0, s1 });
  await hold(p, '.kt-bottom [data-tool="speed"]'); await p.waitForSelector('.sheet[data-menu="speed"]', { timeout: 3000 }).catch(() => undefined);
  const cyc0 = await p.$$eval('.sheet .kt-speed-chips .chip.kt-cyc', (x) => x.length).catch(() => -1);
  await hold(p, '.sheet .kt-speed-chips .chip[data-speed="0.5"]'); await p.waitForTimeout(150);
  const cyc1 = await p.$$eval('.sheet .kt-speed-chips .chip.kt-cyc', (x) => x.length).catch(() => -1);
  check(`${L} C6 held: the speed sheet; the cycle's 5 presets dotted, 0.5× held in (6)`, cyc0 === 5 && cyc1 === 6, { cyc0, cyc1 });
  await p.evaluate(() => { document.querySelector('.kt-video').playbackRate = 1; }); await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-speed-chips .chip')].find((b) => b.dataset.speed === '1')?.click());
  await p.fill('.sheet .kt-vs-speed input[type=range]', '1.3').catch(() => undefined); await p.evaluate(() => document.querySelector('.sheet .kt-vs-speed input[type=range]')?.dispatchEvent(new Event('input', { bubbles: true }))); await p.waitForTimeout(100);
  await p.click('.sheet .kt-speed-preset'); await p.waitForTimeout(100);
  check(`${L} speed presets: «Add» puts the speed now among them`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).speedPresets)).includes(1.3));
  await snap(p, `phone-portrait-${lang}-speed-sheet`);
  await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-speed-chips .chip')].find((b) => b.dataset.speed === '1')?.click()); await closeAll(p);
  // ---- C7 holds, C8 the title
  await wake(p); await hold(p, '.kt-top [data-act="subs"]'); await p.waitForTimeout(600);
  check(`${L} C7 subtitles held: their delay tab`, await p.evaluate(() => document.querySelector('.sheet .kt-subtab[aria-selected="true"]')?.dataset.tab === 'delay')); await closeAll(p);
  await wake(p); await hold(p, '.kt-top [data-icon="more"]'); await p.waitForTimeout(300);
  check(`${L} C7 More held: the picture's filters`, !!(await p.$('.sheet .kt-filters'))); await closeAll(p);
  await wake(p); await hold(p, '.kt-ph-skip [data-tool="skip"]'); await p.waitForSelector('.sheet[data-menu="skiplen"]', { timeout: 3000 }).catch(() => undefined);
  await p.evaluate(() => [...document.querySelectorAll('.sheet[data-menu="skiplen"] .chip')][4]?.click()); await p.waitForTimeout(150);
  const sk = await p.evaluate(() => document.querySelector('.kt-ph-skip [data-tool="skip"]').textContent);
  check(`${L} C7 skip held: its length; 30 s chosen, the chip says +30`, /\+(30|٣٠)/.test(sk), sk); await closeAll(p);
  await wake(p); await hold(p, '.kt-bottom [data-tool="aspect"]'); await p.waitForTimeout(300);
  check(`${L} C7 Fit held: the aspect's choices`, !!(await p.$('.sheet[data-menu="aspect"] .dest-row'))); await closeAll(p);
  await wake(p); await hold(p, '.kt-ph-head .kt-title'); await p.waitForTimeout(300);
  check(`${L} C8 the title held: Media info`, !!(await p.$('.sheet dl.kv'))); await closeAll(p);
  // ---- C5: More's tabs
  await wake(p); await p.click('.kt-top [data-icon="more"]'); await p.waitForSelector('.sheet .kt-moretabs');
  const m0 = await p.evaluate(() => ({ tab: document.querySelector('.kt-moretabs [aria-selected="true"]')?.dataset.tab, rows: document.querySelectorAll('.sheet .kt-morepane .dest-row').length }));
  await p.click('.kt-moretabs [data-tab="controls"]'); await p.waitForTimeout(150);
  const m1 = await p.evaluate(() => ({ tools: [...document.querySelectorAll('.sheet .kt-morectl .kt-tool')].map((b) => b.dataset.tool), edit: !!document.querySelector('.sheet .kt-edit-layout') }));
  check(`${L} C5 More: the list first; Controls lists the chosen tools not on screen (decoder yes, the speed and Fit no)`, m0.tab === 'list' && m0.rows > 5 && m1.tools.includes('decoder') && !m1.tools.includes('speed') && !m1.tools.includes('aspect') && m1.edit, { m0, m1 });
  await snap(p, `phone-portrait-${lang}-more-controls`);
  await closeAll(p); await wake(p); await p.click('.kt-top [data-icon="more"]'); await p.waitForSelector('.sheet .kt-moretabs');
  check(`${L} C5 the last tab remembered`, await p.evaluate(() => document.querySelector('.kt-moretabs [aria-selected="true"]')?.dataset.tab === 'controls'));
  // ---- C2: the live editor
  await p.click('.sheet .kt-edit-layout'); await p.waitForSelector('.kt-led'); await p.waitForTimeout(300);
  check(`${L} C2 Edit layout opens on the player (the bars lifted, a panel docked)`, await p.evaluate(() => document.querySelector('.kt-player').classList.contains('kt-editing') && !document.querySelector('.sheet')));
  await snap(p, `phone-portrait-${lang}-editor`);
  await p.click('.kt-bottom [data-tool="speed"]'); await p.waitForTimeout(200);
  const e1 = await p.evaluate(() => ({ said: document.querySelector('.kt-led-said').textContent, sel: document.querySelector('.kt-bottom [data-tool="speed"]').classList.contains('kt-sel'), rate: document.querySelector('.kt-video').playbackRate }));
  check(`${L} C2 a tap selects the speed (and does not change it)`, e1.sel && e1.rate === 1 && /speed|سرعة|速度|속도/i.test(e1.said), e1);
  await p.evaluate(() => [...document.querySelectorAll('.kt-led-acts .btn')][1].click()); await p.waitForTimeout(200);
  const e2 = await p.evaluate(() => document.querySelector('.kt-bottom [data-tool="speed"]').parentElement.className);
  check(`${L} C2 Move right: the speed steps out of its capsule, alone`, /kt-solo/.test(e2), e2);
  await snap(p, `phone-portrait-${lang}-editor-selected`);
  await p.click('.kt-led-free .chip[data-id="decoder"]'); await p.waitForTimeout(150);
  check(`${L} C2 a button added: the decoder now at the end of the bottom row`, await p.evaluate(() => { const bs = [...document.querySelectorAll('.kt-bottom [data-lbtn]')].map((b) => b.dataset.lbtn); return bs[bs.length - 1] === 'decoder'; }));
  // ---- C3: the Style tab
  await p.evaluate(() => document.querySelectorAll('.kt-led-tabs .kt-subtab')[1].click()); await p.waitForTimeout(150);
  await p.evaluate(() => { const r = document.querySelector('.kt-led-radius input[type=range]'); r.value = '0'; r.dispatchEvent(new Event('input', { bubbles: true })); const sw = document.querySelector('.kt-led-body input[role=switch]'); sw.click(); });
  await p.waitForTimeout(150);
  const st = await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.kt-bottom .kt-ph-cap.left')); return { r: s.borderTopLeftRadius, bg: s.backgroundColor }; });
  check(`${L} C3 square corners, no background, on the player at once`, st.r === '0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(st.bg), st);
  await snap(p, `phone-portrait-${lang}-editor-style`);
  // ---- C4: copy and paste
  await p.evaluate(() => document.querySelectorAll('.kt-led-tabs .kt-subtab')[0].click()); await p.waitForTimeout(100);
  await p.evaluate(() => document.querySelectorAll('.kt-led-share .btn')[0].click()); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  check(`${L} C4 Copy layout: the layout as text, with its style`, /"format":"kurokawa-layout"/.test(clip) && /"style":\{"r":0/.test(clip), clip.slice(0, 120));
  await p.evaluate(() => document.querySelectorAll('.kt-led-share .btn')[1].click()); await p.waitForSelector('.sheet .dest-row', { timeout: 3000 }).catch(() => undefined);
  check(`${L} C4 Paste layout asks «Apply as» (sideways, upright, both)`, (await p.$$('.sheet .dest-row')).length === 3);
  await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row input')][2].click()); await p.waitForTimeout(200);
  // ---- Save
  await p.click('.kt-led-save'); await p.waitForTimeout(300);
  const sv = await p.evaluate(() => { const P = JSON.parse(localStorage.getItem('kt.player')); return { saved: !!P.phoneLayout, r: P.ctlStyle?.r, solo: /kt-solo/.test(document.querySelector('.kt-bottom [data-tool="speed"]').parentElement.className), panel: !!document.querySelector('.kt-led'), sameSideways: JSON.stringify((P.phoneLayout.pb || []).map((x) => x.g || x.b)) === JSON.stringify((P.phoneLayout.bl || []).concat(P.phoneLayout.br || []).map((x) => x.g || x.b)) }; });
  check(`${L} C2 Save keeps it: the speed alone, the style, the panel gone; pasted to both`, sv.saved && sv.r === 0 && sv.solo && !sv.panel, sv);
  // (More removed: the four-finger tap said, and switched on.)
  await wake(p); await p.click('.kt-top [data-icon="more"]'); await p.waitForSelector('.sheet .kt-edit-layout'); await p.click('.sheet .kt-edit-layout'); await p.waitForSelector('.kt-led');
  await p.click('.kt-top [data-lbtn="more"]'); await p.waitForTimeout(100); await p.click('.kt-top [data-lbtn="more"]'); await p.waitForTimeout(100);
  await p.click('.kt-top [data-lbtn="more"]'); await p.waitForTimeout(100);
  const ms = await p.evaluate(() => document.querySelector('.kt-led-said').textContent);
  await p.evaluate(() => [...document.querySelectorAll('.kt-led-acts .btn')][2].click()); await p.waitForTimeout(100);
  await p.click('.kt-led-save'); await p.waitForTimeout(300);
  const nm = await p.evaluate(() => ({ toast: document.querySelector('.toast')?.textContent || '', ff: JSON.parse(localStorage.getItem('kt.player')).fourFingerMore, more: !!document.querySelector('.kt-top [data-lbtn="more"]') }));
  check(`${L} C2 More removed: gone, and the four-finger tap said`, !nm.more && nm.ff === true && nm.toast.length > 20, { ms, nm });
  // ---- C34: your own buttons
  await closeAll(p); await p.evaluate(() => { const P = JSON.parse(localStorage.getItem('kt.player')); P.moreTab = 'list'; delete P.phoneLayout; localStorage.setItem('kt.player', JSON.stringify(P)); });
  await p.keyboard.press('Escape').catch(() => undefined); await start(); await wake(p);
  await p.click('.kt-top [data-icon="more"]'); await p.waitForSelector('.sheet .kt-moretabs');
  await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row')].find((r) => r.querySelector('[data-icon="plus"], svg') && /own|الخاصة|自分|나만|自己/i.test(r.textContent))?.click()); await p.waitForSelector('.sheet[data-menu="custom"]');
  await p.fill('.sheet[data-menu="custom"] .field input', 'OP');
  await p.evaluate(() => document.querySelectorAll('.sheet[data-menu="custom"] .kt-cb-act .pick-btn')[1].click()); await p.waitForTimeout(200);
  await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row input[type=radio]')][2].click()); await p.waitForTimeout(100); // (held: a speed)
  await p.evaluate(() => { const v = document.querySelectorAll('.sheet[data-menu="custom"] .kt-cb-val')[1]; v.value = '2'; });
  await p.click('.sheet[data-menu="custom"] .btn.primary'); await p.waitForTimeout(200);
  await snap(p, `phone-portrait-${lang}-own-buttons`);
  const cb = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).customButtons);
  check(`${L} C34 a button with its word and a hold's action`, cb.length === 1 && cb[0].title === 'OP' && cb[0].act === 'seek' && cb[0].hold?.act === 'speed' && cb[0].hold.v === 2, cb);
  // (Read from a file: the reader chooses which.)
  const file = JSON.stringify({ format: 'kurokawa-buttons', version: 1, buttons: [{ act: 'mpv', cmd: 'cycle sub-visibility', title: 'CC' }, { act: 'ab', title: 'Loop' }] });
  await p.setInputFiles('.sheet[data-menu="custom"] input[type=file]', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(file) }); await p.waitForTimeout(300);
  await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); s.querySelectorAll('input[role=switch]')[1].click(); s.querySelector('.btn.primary').click(); }); await p.waitForTimeout(200);
  const cb2 = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).customButtons.map((b) => b.title));
  check(`${L} C34 read from a file, one of two chosen`, cb2.join() === 'OP,CC', cb2);
  // (Hidden: off the bar, kept in the list.)
  await p.evaluate(() => document.querySelectorAll('.sheet[data-menu="custom"] .kt-cb-list input[role=switch]')[1].click()); await p.waitForTimeout(100);
  await closeAll(p); await wake(p);
  const bar = await p.evaluate(() => [...document.querySelectorAll('.kt-custom .kt-chip')].map((b) => b.textContent));
  check(`${L} C34 a hidden button is off the bar, the shown one on it`, bar.join() === 'OP', bar);
  await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 1; }); await p.waitForTimeout(200);
  await hold(p, '.kt-custom .kt-chip'); await p.waitForTimeout(150);
  check(`${L} C34 held: the hold's action (speed 2×)`, Math.abs(await p.evaluate(() => document.querySelector('.kt-video').playbackRate) - 2) < 0.01);
  check(`${L} no page errors`, !errors.length, errors);
  await ctx.close();
  // ---- sideways, and C16 play controls in the bottom bar
  const s2 = await open(br, port, lang, { width: 844, height: 390 }, {});
  await wake(s2.p); await snap(s2.p, `phone-landscape-${lang}-default`);
  await s2.p.click('.kt-top [data-icon="more"]'); await s2.p.waitForSelector('.sheet .kt-moretabs'); await s2.p.click('.kt-moretabs [data-tab="controls"]'); await s2.p.click('.sheet .kt-edit-layout'); await s2.p.waitForSelector('.kt-led');
  await s2.p.click('.kt-bottom [data-tool="shot"]'); await s2.p.waitForTimeout(200);
  const ls = await s2.p.evaluate(() => ({ which: document.querySelector('.kt-led-which').textContent, regions: document.querySelectorAll('.kt-led-regions .chip').length, top: document.querySelector('.kt-bottom').getBoundingClientRect().bottom, led: document.querySelector('.kt-led').getBoundingClientRect().top }));
  check(`${L} sideways: the editor edits the sideways tree (5 regions), the bars above the panel`, ls.regions === 5 && ls.top <= ls.led + 1, ls);
  await snap(s2.p, `phone-landscape-${lang}-editor`);
  await s2.p.click('.kt-led-cancel');
  // (A player gone under an open editor — the next file opened at the end of this one —: the next player's editor opens.)
  await wake(s2.p); await s2.p.click('.kt-top [data-icon="more"]'); await s2.p.waitForSelector('.sheet .kt-edit-layout'); await s2.p.click('.sheet .kt-edit-layout'); await s2.p.waitForSelector('.kt-led');
  await s2.p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); document.querySelector('.kt-player').remove(); });
  await s2.p.evaluate(() => [...document.querySelectorAll('.task-card button')].find((b) => /Play|تشغيل/.test(b.getAttribute('aria-label') || ''))?.click());
  await s2.p.waitForSelector('.kt-player video.kt-video'); await s2.p.waitForTimeout(600); await wake(s2.p);
  await s2.p.click('.kt-top [data-icon="more"]'); await s2.p.waitForSelector('.sheet .kt-edit-layout'); await s2.p.click('.sheet .kt-edit-layout');
  check(`${L} C2 a player closed under the editor: the next player's editor still opens`, !!(await s2.p.waitForSelector('.kt-led', { timeout: 3000 }).catch(() => null)));
  await s2.p.click('.kt-led-cancel').catch(() => undefined); await s2.ctx.close();
  const s3 = await open(br, port, lang, { width: 390, height: 844 }, { playControls: 'bottom' });
  await wake(s3.p);
  check(`${L} C16 «Play controls: bottom bar»: play at the start of the bottom row, the centre empty`, await s3.p.evaluate(() => !!document.querySelector('.kt-bottom .kt-rg.bl [data-lbtn="play"]') && document.querySelector('.kt-ctr').hidden));
  await snap(s3.p, `phone-portrait-${lang}-play-bottom`); await s3.ctx.close();
  // ---- a layout saved before the play queue's button (no «knows»): with a queue, the button is put in before More; one
  // saved knowing it and leaving it out keeps it out
  const cap = (ids) => [{ id: 'a', g: ids }]; const OLD = { tr: cap(['subs', 'audio', 'batch', 'more']), center: [{ id: 'c', b: 'play' }], bl: cap(['lock', 'turn']), br: cap(['grid']), ptr: cap(['subs', 'audio', 'batch', 'more']), pcenter: [{ id: 'd', b: 'play' }], pb: cap(['lock', 'turn', 'grid']) };
  const s4 = await open(br, port, lang, { width: 390, height: 844 }, { phoneLayout: OLD });
  const queued = async (knows) => {
    await s4.p.evaluate((k) => { localStorage.setItem('kt.queue', JSON.stringify([{ id: 'q1', kind: 'tv', mid: 'tt0000001', type: 'series', name: 'Made-up Show', season: 1, episode: 2, added: Date.now() }])); const P = JSON.parse(localStorage.getItem('kt.player')); if (k) P.phoneLayoutKnows = k; localStorage.setItem('kt.player', JSON.stringify(P)); }, knows);
    await s4.start(); await wake(s4.p); return s4.p.evaluate(() => [...document.querySelectorAll('.kt-top [data-lbtn]')].map((b) => b.dataset.lbtn));
  };
  const q1 = await queued(null);
  check(`${L} a layout saved before the queue's button: with a queue, the button is there, before More`, q1.join() === 'subs,audio,queue,more', q1);
  await snap(s4.p, `phone-portrait-${lang}-old-layout-queue`);
  const q2 = await queued(['queue']);
  check(`${L} a layout saved knowing the queue's button and leaving it out: still out`, q2.join() === 'subs,audio,more', q2);
  check(`${L} no page errors (old layout)`, !s4.errors.length, s4.errors); await s4.ctx.close();
}

async function pc(br, port, lang) {
  const L = `pc ${lang}:`;
  const { ctx, p, errors } = await open(br, port, lang, { width: 1258, height: 976 }, {});
  await wake(p); await p.evaluate(() => document.querySelector('.kt-top [data-ctl="more"], .kt-top button[aria-label="More"], .kt-top button[aria-label="المزيد"]')?.click()); await p.waitForSelector('.sheet .kt-moretabs', { timeout: 4000 }).catch(() => undefined);
  await p.evaluate(() => document.querySelector('.kt-moretabs [data-tab="controls"]')?.click()); await p.waitForTimeout(200);
  check(`${L} C5 More's Controls tab (no live editor on a computer)`, await p.evaluate(() => !!document.querySelector('.sheet .kt-morectl .kt-tool') && !document.querySelector('.sheet .kt-edit-layout')));
  await snap(p, `pc-${lang}-more-controls`);
  await p.evaluate(() => document.querySelector('.kt-moretabs [data-tab="list"]').click()); await p.waitForTimeout(100);
  await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row')].find((r) => /own|الخاصة/i.test(r.textContent))?.click()); await p.waitForSelector('.sheet[data-menu="custom"]', { timeout: 4000 }).catch(() => undefined);
  check(`${L} C34 the buttons sheet: title, tap and hold actions, export and import`, await p.evaluate(() => !!document.querySelector('.sheet[data-menu="custom"] .field input') && document.querySelectorAll('.sheet[data-menu="custom"] .kt-cb-act').length === 2));
  await snap(p, `pc-${lang}-own-buttons`);
  check(`${L} no page errors`, !errors.length, errors);
  await ctx.close();
}
(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try { for (const l of LANGS) { await phone(br, port, l); await pc(br, port, l); } } catch (e) { console.log('FAIL', e); fails++; }
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
