// node tests/playerstrip.cjs [phone|pc] [en|ar] [--theme dark|light] [--shots <dir>] — the player's floating strips (PL1):
//   · the «Save frame» sheet keeps its size, «Floating controls» in the place of «Make a clip from here», its title on one line;
//   · the frame strip: back · camera · forward · subtitles · close, equal targets (48 px phone / 40 px PC), left to
//     right in every language (as the seek bar); the camera saves with the sheet's choices and ticks the strip (no toast); its subtitles button and the
//     sheet's switch are one setting, both ways; with no subtitle it is disabled and says why;
//   · the saved picture with subtitles ON differs from OFF only where the subtitle is, and its letters are the
//     default Uthman face (the ink's width matches Uthman's, not the fallback's);
//   · the A/B strip (the bar's A/B): A · × · B · subtitles · scissors; B before A refused; the scissors only with both;
//     the clip sheet opened with «Burn subtitles» on when the strip's clip subtitles are on, and the sheet's
//     choice written back;
//   · both strips at once never overlap; a strip dragged stays there (per orientation) inside the screen;
//   · the bar's one «Frame navigation and A/B» button: the first tap (nothing chosen yet) and a hold open the chooser
//     (Frame navigation · A/B · Both), the choice kept and opened by the next tap, a tap while open closes; «Both»: the
//     frame pad and the A/B strip, one pair at the bottom right in every language (the pad with no A/B of its own),
//     laid out again after a turn or a resize; a tap toggles exactly the kept choice (a strip opened by its key stays);
//     «Separate A/B button» puts the A/B chip back beside it; the clip sheet's «A/B trimming» shows the A/B strip; B's
//     handle dragged on the seek bar moves B, the handles kept inside the video with A before B; the first-run hint
//     never over the floats nor under them;
//   · the phone's last button turns the screen (a computer's: full screen); in Arabic the seek bar and transport stay
//     left to right (a computer: the whole control bar and top bar).
const G = require('./gapcheck.cjs'); // (the sizewalk's touch rule: controls 8 px apart)
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const FORMS = argv.includes('pc') ? ['pc'] : argv.includes('phone') ? ['phone'] : ['phone', 'pc']; const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar'];
const THEME = flag('--theme') || 'dark'; const SHOTS = flag('--shots');
const DIST = path.join(__dirname, '..', 'dist'); const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-strip-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x204060:size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '12', '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libopus', path.join(MEDIA, 'clip.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
const LINE = 'بسم الله الرحمن الرحيم';
fs.writeFileSync(path.join(MEDIA, 'clip.srt'), `1\n00:00:00,000 --> 00:00:11,500\n${LINE}\n`);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.srt': 'text/plain', '.wasm': 'application/wasm' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const check = (what, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + what + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(450); await p.screenshot({ path: path.join(SHOTS, `PL1-${name}.png`) }); } };

async function run(br, port, form, lang, look) {
  const L = `${form} ${lang}:`; const pc = form === 'pc';
  const ctx = await br.newContext({ viewport: pc ? { width: 1280, height: 800 } : { width: Number(process.env.KT_W) || 412, height: 915 }, hasTouch: !pc, isMobile: !pc, deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(([port, lang, theme, look]) => {
    if (look) localStorage.setItem('kt.player', JSON.stringify(look));
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', uiMode: theme, lang })); localStorage.setItem('kt.firstrun', '1');
    const task = { id: 'v', kind: 'http', name: 'clip.webm', source: { url: 'https://x/clip.webm' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now() - 30e3 };
    const api = { orientation: async (o) => { (window.__turns ||= []).push(o.to); return {}; }, addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }), localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: ['/sdcard/Download/clip.srt'] }), httpRequest: async (o) => { const r = await fetch(o.url); return { status: r.status, headers: {}, body: await r.text() }; } };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  }, [port, lang, THEME, look]);
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card');
  await p.evaluate(() => [...document.querySelectorAll('.task-card button')].find((b) => /Play|تشغيل/.test(b.getAttribute('aria-label') || ''))?.click());
  await p.waitForSelector('.kt-player video.kt-video'); await p.waitForFunction(() => document.querySelector('.kt-video').currentTime > 0.3, null, { timeout: 15000 });
  await p.waitForFunction(() => !!document.querySelector('.kt-cue'), null, { timeout: 8000 }).catch(() => undefined);
  await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 2; });
  const wake = () => p.evaluate(() => document.querySelector('.kt-player').dispatchEvent(new PointerEvent('pointermove', { bubbles: true })));
  const tool = async (id) => { // (A tool the bar had no room for — 8 px between the bar's buttons — is taken from the Tools grid.)
    const direct = await p.evaluate((id) => { const b = document.querySelector(`.kt-player button[data-tool="${id}"]`); if (b) { b.click(); return true; } return false; }, id); if (direct) return true;
    await p.evaluate(() => document.querySelector('.kt-player button[data-icon="grid"]')?.click()); await p.waitForSelector('.kt-tool-grid', { timeout: 2000 }).catch(() => undefined);
    return p.evaluate((id) => { const b = document.querySelector(`.kt-tool-grid button[data-tool="${id}"]`); if (b) { b.click(); return true; } return false; }, id); };
  // (GAP: the sizewalk's own touch rule over what is on screen, and every strip button 8 px inside its strip's edge.)
  const gaps = async (name) => { const f = await G.check(p, { pc, rtl: lang === 'ar', scope: '.kt-fstrip, .kt-shotpad' }); const edge = await p.evaluate(() => [...document.querySelectorAll('.kt-fstrip')].flatMap((st) => { const R = st.getBoundingClientRect(); return [...st.querySelectorAll('.kt-fs-btn')].filter((b) => b.getBoundingClientRect().width).map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.left - R.left, R.right - r.right, r.top - R.top, R.bottom - r.bottom); }); })); for (const x of f) console.log(`GAP ${L} ${name} | ${x}`); check(`${L} ${name}: no controls touching, strip buttons 8 px inside their strip`, !f.length && edge.every((e) => e >= 8 - 0.01), { f, edge: edge.filter((e) => e < 8) }); };
  if (look) { await lookCheck(p, L, wake, tool, look.subBackground === 'shadow'); check(`${L} no page errors`, !errors.length, errors); await ctx.close(); return; }
  // ---- the sheet
  await wake(); await tool('shot'); await p.waitForSelector('.kt-shotpad', { timeout: 4000 });
  const sheet = await p.evaluate(() => { const acts = [...document.querySelectorAll('.kt-shotpad .kt-fp-acts .btn')]; const ti = document.querySelector('.kt-shotpad .kt-fp-title'); return { acts: acts.map((b) => [b.textContent.trim(), Math.round(b.getBoundingClientRect().width)]), titleH: ti.getBoundingClientRect().height, touching: acts.some((b) => { const r = b.getBoundingClientRect(); return [...b.children].some((c) => { const q = c.getBoundingClientRect(); return q.right > r.right + 1 || q.left < r.left - 1; }); }) }; });
  check(`${L} «Floating controls» in the clip button's place, equal widths, nothing spilling`, sheet.acts.length === 2 && Math.abs(sheet.acts[0][1] - sheet.acts[1][1]) <= 1 && !sheet.acts.some(([x]) => /clip from here|مقطع من هنا/i.test(x)) && !sheet.touching, sheet);
  check(`${L} the title on one line`, sheet.titleH < 26, sheet.titleH);
  await gaps('Save frame sheet');
  await shot(p, `sheet-${form}-${lang}`);
  // ---- the frame strip
  await p.click('.kt-shotpad [data-act="float"]'); await p.waitForSelector('.kt-fstrip[data-strip="frames"]');
  const fs1 = await p.evaluate(() => { const s = document.querySelector('.kt-fstrip[data-strip="frames"]'); const bs = [...s.querySelectorAll('.kt-fs-btn')]; return { ids: bs.map((b) => b.dataset.id), x: bs.map((b) => Math.round(b.getBoundingClientRect().left)), w: bs.map((b) => Math.round(b.getBoundingClientRect().width)), h: bs.map((b) => Math.round(b.getBoundingClientRect().height)), sheet: !!document.querySelector('.kt-shotpad') }; });
  await gaps('frame strip alone');
  const want = pc ? 40 : 48; const inOrder = fs1.x.every((x, i) => i === 0 || x > fs1.x[i - 1]);
  check(`${L} frame strip: back · camera · forward · subtitles · close, equal ${want} px, left to right in every language`, fs1.ids.join() === 'back,shot,fwd,subs,close' && fs1.w.every((w) => w === want) && fs1.h.every((x) => x === want) && inOrder && !fs1.sheet, fs1);
  const t0 = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
  await p.click('.kt-fstrip[data-strip="frames"] [data-id="fwd"]'); await p.waitForTimeout(350);
  check(`${L} a frame on from the strip`, await p.evaluate((t0) => { const d = document.querySelector('.kt-video').currentTime - t0; return d > 0 && d < 0.2; }, t0));
  // (The subtitles button and the sheet's switch: one setting, both ways.)
  const pressed = () => p.evaluate(() => document.querySelector('.kt-fstrip[data-strip="frames"] [data-id="subs"]').getAttribute('aria-pressed'));
  const before = await pressed(); await p.click('.kt-fstrip[data-strip="frames"] [data-id="subs"]');
  const after = await pressed(); const pref = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player') || '{}').frameSubs);
  check(`${L} the strip's subtitles button toggles (aria-pressed), its name says the state`, before !== after && await p.evaluate(() => /subtitles|ترجمة/i.test(document.querySelector('.kt-fstrip[data-strip="frames"] [data-id="subs"]').title)), { before, after, pref });
  if (after !== 'true') await p.click('.kt-fstrip[data-strip="frames"] [data-id="subs"]');
  await shot(p, `strip-subs-on-${form}-${lang}`);
  // (Saved with subtitles ON, then OFF: the pictures differ only in the subtitle's place; the letters are Uthman's.)
  const save = async () => { const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('.kt-fstrip[data-strip="frames"] [data-id="shot"]')]); const f = path.join(MEDIA, `${Date.now()}.png`); await dl.saveAs(f); return fs.readFileSync(f).toString('base64'); };
  const on = await save(); const ticked = await p.evaluate(() => !!document.querySelector('.kt-fstrip [data-id="shot"].ticked') && !document.querySelector('.toast'));
  check(`${L} saved: a tick on the strip, no toast over the picture`, ticked);
  await p.click('.kt-fstrip[data-strip="frames"] [data-id="subs"]'); await shot(p, `strip-subs-off-${form}-${lang}`);
  const off = await save();
  const px = await p.evaluate(async ([on, off, line]) => {
    const img = async (b64) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); const c = new OffscreenCanvas(bm.width, bm.height); const g = c.getContext('2d'); g.drawImage(bm, 0, 0); return { w: bm.width, h: bm.height, d: g.getImageData(0, 0, bm.width, bm.height).data }; };
    const A = await img(on), B = await img(off); let top = A.h, minX = A.w, maxX = 0, n = 0;
    for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { const i = (y * A.w + x) * 4; if (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]) > 60) { n++; if (y < top) top = y; if (x < minX) minX = x; if (x > maxX) maxX = x; } }
    // (The same line drawn as the player draws it, in the default face and in the fallback: whose width matches?)
    // (At the page's size: its em 5.8 % of the picture on screen, 15–84 px there, scaled to the saved frame; weight 600.)
    const P = JSON.parse(localStorage.getItem('kt.player') || '{}'); const k = (P.subSize ?? 100) / 100; const vh = parseFloat(getComputedStyle(document.querySelector('.kt-player')).getPropertyValue('--vr-h')) || 0;
    const size = vh > 0 ? Math.min(84, Math.max(15, vh * 0.058 * k)) * (A.h / vh) : A.h * 0.058 * k;
    const ink = (font) => { const c = new OffscreenCanvas(A.w, size * 3); const g = c.getContext('2d'); g.font = `600 ${size}px ${font}`; g.direction = 'rtl'; return g.measureText(line).width; };
    await document.fonts.load(`600 ${size}px "KFGQPC Uthman Taha Naskh"`, line);
    return { w: A.w, h: A.h, n, top, inkW: maxX - minX, uth: ink('"KFGQPC Uthman Taha Naskh"'), fb: ink('sans-serif') };
  }, [on, off, LINE]);
  check(`${L} saved at the video's own size`, px.w === 640 && px.h === 360, px);
  check(`${L} ON differs from OFF only where the subtitle is (the lower part)`, px.n > 200 && px.top > px.h * 0.55, px);
  const near = (a, b) => Math.abs(a - b) / b;
  check(`${L} the subtitle's letters are the default Uthman face, not the fallback`, near(px.inkW, px.uth) < 0.12 && near(px.inkW, px.uth) < near(px.inkW, px.fb), px);
  // (No subtitle: the button disabled, with its reason; a picture still saved — without.)
  await p.keyboard.press('KeyV'); await p.waitForTimeout(200);
  await p.evaluate(() => window.dispatchEvent(new Event('kt-subsprefs')));
  const dis = await p.evaluate(() => { const b = document.querySelector('.kt-fstrip[data-strip="frames"] [data-id="subs"]'); return { d: b.disabled, t: b.title }; });
  check(`${L} no subtitle shown: the subtitles button disabled, saying why`, dis.d && /No subtitle|لا ترجمة/.test(dis.t), dis);
  await p.keyboard.press('KeyV'); await p.waitForTimeout(200); await p.evaluate(() => window.dispatchEvent(new Event('kt-subsprefs')));
  // ---- the A/B strip, beside the frame strip
  // (A phone: the bar's one button, nothing chosen yet — its first tap asks: A/B.)
  await wake(); if (!(await p.$('.kt-fstrip[data-strip="ab"]'))) { await tool('frames'); await p.waitForSelector('.sheet .kt-fab-modes'); check(`${L} the first tap on Frame navigation and A/B (nothing chosen yet) opens the chooser: Frame navigation · A/B · Both`, (await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-fab-modes [data-mode]')].map((b) => b.dataset.mode).join())) === 'frames,ab,both'); await shot(p, `fab-chooser-${form}-${lang}`); await p.click('.sheet .kt-fab-modes [data-mode="ab"]'); }
  await p.waitForSelector('.kt-fstrip[data-strip="ab"]', { timeout: 3000 });
  const ab = await p.evaluate(() => { const s = document.querySelector('.kt-fstrip[data-strip="ab"]'); const bs = [...s.querySelectorAll('.kt-fs-btn')]; const f = document.querySelector('.kt-fstrip[data-strip="frames"]').getBoundingClientRect(), a = s.getBoundingClientRect(); return { ids: bs.map((b) => b.dataset.id), x: bs.map((b) => Math.round(b.getBoundingClientRect().left)), cut: bs.find((b) => b.dataset.id === 'cut').disabled, overlap: a.left < f.right && a.right > f.left && a.top < f.bottom && a.bottom > f.top }; });
  check(`${L} A/B strip: A · × · B · subtitles · scissors, A left of B in every language, the scissors off`, ab.ids.join() === 'a,clear,b,subs,cut' && ab.x[0] < ab.x[2] && ab.cut, ab);
  check(`${L} both strips at once never overlap`, !ab.overlap, ab);
  await gaps('both strips at once');
  await p.click('.kt-fstrip[data-strip="ab"] [data-id="b"]'); await p.waitForTimeout(100);
  check(`${L} B before A refused (the button shakes, nothing set)`, await p.evaluate(() => document.querySelector('.kt-fstrip[data-strip="ab"] [data-id="b"]').classList.contains('shake') && document.querySelector('.kt-fstrip[data-strip="ab"] [data-id="cut"]').disabled));
  await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 3; }); await p.waitForTimeout(200); await p.click('.kt-fstrip[data-strip="ab"] [data-id="a"]');
  await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 6; }); await p.waitForTimeout(200); await p.click('.kt-fstrip[data-strip="ab"] [data-id="b"]');
  const abs = await p.evaluate(() => { const s = document.querySelector('.kt-fstrip[data-strip="ab"]'); return { cut: s.querySelector('[data-id="cut"]').disabled, a: s.querySelector('[data-id="a"] .kt-fs-sub').textContent, marks: !document.querySelector('.kt-mark.a').hidden && !document.querySelector('.kt-mark.b').hidden }; });
  check(`${L} A then B: the times shown, the range on the seek bar, the scissors on`, !abs.cut && /0:03/.test(abs.a) && abs.marks, abs);
  // (Clip subtitles ON on the strip → the clip sheet opens with «Burnt into the picture»; the sheet's choice written back.)
  if ((await p.getAttribute('.kt-fstrip[data-strip="ab"] [data-id="subs"]', 'aria-pressed')) !== 'true') await p.click('.kt-fstrip[data-strip="ab"] [data-id="subs"]');
  await shot(p, `ab-strip-${form}-${lang}`);
  await p.click('.kt-fstrip[data-strip="ab"] [data-id="cut"]'); await p.waitForSelector('.sheet .cut-burn input', { timeout: 4000 });
  const burnt = await p.evaluate(() => document.querySelector('.sheet .cut-burn input').checked);
  // (CUT1) «Burn subtitles» a row of its own on the sheet: a full-width row at least 48 px tall on a phone, 40 on a computer, its hint saying the clip is re-encoded; no controls touching.
  await p.waitForTimeout(300); const brow = await p.evaluate(() => { const r = document.querySelector('.sheet .cut-burn').getBoundingClientRect(); const sh = document.querySelector('.sheet').getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width), sw: Math.round(sh.width), hint: document.querySelector('.sheet .cut-burn small')?.textContent ?? '' }; });
  check(`${L} «Burn subtitles» row: ≥ ${pc ? 40 : 48} px tall, the sheet's width, says it is drawn into the picture`, brow.h >= (pc ? 40 : 48) && brow.w >= brow.sw - 64 && brow.hint.length > 5, brow);
  { const f = await G.check(p, { pc, rtl: lang === 'ar', scope: '.sheet' }); check(`${L} the clip sheet: no controls touching`, !f.length, f); }
  if (SHOTS) { await p.waitForTimeout(450); await p.screenshot({ path: path.join(SHOTS, `cut1-sheet-${form}-${lang}${process.env.KT_W ? '-' + process.env.KT_W : ''}.png`) }); }
  check(`${L} the scissors open the clip sheet with «Burn subtitles» on (the strip's choice)`, burnt === true, burnt);
  await p.click('.sheet .cut-burn input'); await p.waitForTimeout(200);
  await p.click('.sheet .sheet-head button'); await p.waitForSelector('.sheet', { state: 'detached' }); // (By its own button: the player shows its strips again when it is told that the sheet has gone — ui/over.ts.)
  check(`${L} the sheet's «Burn subtitles» off turns the strip's clip subtitles off`, (await p.getAttribute('.kt-fstrip[data-strip="ab"] [data-id="subs"]', 'aria-pressed')) === 'false');
  // ---- dragged: stays, inside the screen; per orientation
  const box0 = await p.evaluate(() => { const r = document.querySelector('.kt-fstrip[data-strip="frames"]').getBoundingClientRect(); return { x: r.left + 4, y: r.top + r.height / 2 }; });
  await p.evaluate(() => { const s = document.querySelector('.kt-fstrip[data-strip="frames"]'); const r = s.getBoundingClientRect(); const o = { bubbles: true, pointerId: 7, clientX: r.left + 3, clientY: r.top + r.height / 2 }; s.dispatchEvent(new PointerEvent('pointerdown', o)); window.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: 30, clientY: 300 })); window.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: -400, clientY: 200 })); window.dispatchEvent(new PointerEvent('pointerup', o)); });
  const moved = await p.evaluate(() => { const r = document.querySelector('.kt-fstrip[data-strip="frames"]').getBoundingClientRect(); return { l: r.left, t: r.top, kept: Object.keys(localStorage).filter((k) => k.startsWith('kt.player.strip.frames.')) }; });
  check(`${L} dragged: kept inside the screen, its place remembered for this orientation`, moved.l >= 8 && moved.l < box0.x && moved.kept.length === 1, moved);
  await p.click('.kt-fstrip[data-strip="frames"] [data-id="close"]'); await p.waitForTimeout(200); await gaps('A/B strip alone'); await wake(); await tool('shot'); await p.waitForSelector('.kt-shotpad'); await p.click('.kt-shotpad [data-act="float"]'); await p.waitForSelector('.kt-fstrip[data-strip="frames"]'); await p.waitForTimeout(100);
  const again = await p.evaluate(() => Math.round(document.querySelector('.kt-fstrip[data-strip="frames"]').getBoundingClientRect().left));
  check(`${L} shown again where it was left`, Math.abs(again - moved.l) <= 2, { again, was: moved.l });
  if (!pc) { await p.setViewportSize({ width: 915, height: 412 }); await p.waitForTimeout(500); const ls = await p.evaluate(() => { const r = document.querySelector('.kt-fstrip[data-strip="frames"]').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && r.left >= 0 && r.top >= 0; }); check(`${L} landscape: inside the screen`, ls); await gaps('both strips, landscape'); await shot(p, `strip-landscape-${lang}`); await p.setViewportSize({ width: 412, height: 915 }); await p.waitForTimeout(300); }
  else await shot(p, `strip-pc-${lang}`);
  if (!pc) await shot(p, `strip-portrait-${lang}`);
  // ---- the merged button: «Both» (the pad and the A/B strip, apart), a tap closes, the choice kept; A/B trimming; B dragged
  await p.evaluate(() => document.querySelectorAll('.kt-fstrip [data-id="close"]').forEach((b) => b.click())); await p.waitForTimeout(150);
  if (await p.$('.kt-fstrip[data-strip="ab"]')) { await wake(); await tool('frames'); await p.waitForTimeout(200); } // (a tap while the A/B strip is open closes it)
  await p.evaluate(() => { localStorage.removeItem('kt.player.strip.ab.p'); localStorage.removeItem('kt.player.strip.ab.l'); });
  await wake(); await p.evaluate(() => document.querySelector('.kt-player .kt-bottom button[data-tool="frames"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 })));
  await p.waitForSelector('.sheet .kt-fab-modes'); await p.click('.sheet .kt-fab-modes [data-mode="both"]'); await p.waitForTimeout(400);
  const both = await p.evaluate(() => { const pad = document.querySelector('.kt-framepad:not(.kt-shotpad)'), st = document.querySelector('.kt-fstrip[data-strip="ab"]'); if (!pad || !st) return { pad: !!pad, st: !!st }; const a = pad.getBoundingClientRect(), b = st.getBoundingClientRect(); return { pad: true, st: true, overlap: a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top, inside: b.top >= 0 && b.bottom <= innerHeight, kept: JSON.parse(localStorage.getItem('kt.player') || '{}').fabMode }; });
  check(`${L} «Both» held-chosen: the frame pad and the A/B strip, not on each other, the choice kept`, both.pad && both.st && !both.overlap && both.inside && both.kept === 'both', both);
  // (One A/B: the pad has none of its own. The pair at the bottom right in every language — the pad on the strip, right
  // edges aligned, 8 px apart —, between the top bar and the bottom controls, clear of the corner stack; again after a
  // turn of the screen or a resize, never off the screen.)
  const pair = () => p.evaluate(() => { const R = (e) => e.getBoundingClientRect(); const pad = document.querySelector('.kt-framepad:not(.kt-shotpad)'), st = document.querySelector('.kt-fstrip[data-strip="ab"]'); if (!pad || !st) return null; const a = R(pad), b = R(st), root = R(document.querySelector('.kt-player')); const topY = Math.max(...[...document.querySelectorAll('.kt-top > *')].map((x) => R(x).bottom)); const botY = R(document.querySelector('.kt-bottom')).top;
    const stack = [...document.querySelectorAll('.kt-pillstack > *')].map(R).filter((q) => q.height); const hit = (q) => [a, b].some((x) => x.left < q.right && x.right > q.left && x.top < q.bottom && x.bottom > q.top);
    return { abRow: [...pad.querySelectorAll('button')].some((x) => /^(A|B)$/.test(x.textContent.trim())), rows: pad.querySelectorAll('.kt-fp-row').length, right: Math.round(root.right - Math.max(a.right, b.right)), aligned: Math.abs(a.right - b.right) <= 2 || Math.abs(a.bottom - b.bottom) <= 2, stacked: Math.round(b.top - a.bottom), side: Math.round(a.left - b.right),
      underTop: Math.min(a.top, b.top) >= topY, aboveBottom: Math.max(a.bottom, b.bottom) <= botY, onScreen: [a, b].every((x) => x.left >= 0 && x.top >= 0 && x.right <= innerWidth && x.bottom <= innerHeight), stackClear: !stack.some(hit) }; });
  const pairOk = (q) => q && !q.abRow && q.rows === 1 && q.right >= 8 && q.right <= 30 && q.aligned && (q.stacked === 8 || q.side === 8) && q.underTop && q.aboveBottom && q.onScreen && q.stackClear;
  { const q = await pair(); check(`${L} «Both»: one A/B (none on the pad), the pad on the strip at the bottom right, between the bars`, pairOk(q), q); }
  { const [w0, h0] = await p.evaluate(() => [innerWidth, innerHeight]); for (const [w, hh] of pc ? [[1000, 640], [w0, h0]] : [[h0, w0], [w0, h0]]) { await p.setViewportSize({ width: w, height: hh }); await p.waitForTimeout(600); const q = await pair(); check(`${L} «Both» at ${w}×${hh}: the pair laid out again at the bottom right, on the screen`, pairOk(q), q); } }
  await shot(p, `fab-both-${form}-${lang}`);
  await wake(); await tool('frames'); await p.waitForTimeout(250);
  check(`${L} a tap while they are open closes both`, !(await p.$('.kt-framepad:not(.kt-shotpad)')) && !(await p.$('.kt-fstrip[data-strip="ab"]')));
  await wake(); await tool('frames'); await p.waitForTimeout(250);
  check(`${L} the next tap opens the kept choice (both), no chooser`, !!(await p.$('.kt-framepad:not(.kt-shotpad)')) && !!(await p.$('.kt-fstrip[data-strip="ab"]')) && !(await p.$('.sheet .kt-fab-modes')));
  // (A tap toggles exactly the kept choice: «Frame navigation» kept, the A/B strip opened another way — its key — stays
  // through the taps that open and close the pad.)
  { await wake(); await p.evaluate(() => document.querySelector('.kt-player .kt-bottom button[data-tool="frames"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 }))); await p.waitForSelector('.sheet .kt-fab-modes'); await p.click('.sheet .kt-fab-modes [data-mode="frames"]'); await p.waitForTimeout(300);
    const s1 = await p.evaluate(() => [!!document.querySelector('.kt-framepad:not(.kt-shotpad)'), !!document.querySelector('.kt-fstrip[data-strip="ab"]')]);
    await p.keyboard.press('Shift+KeyA'); await p.waitForTimeout(250); await wake(); await tool('frames'); await p.waitForTimeout(250);
    const s2 = await p.evaluate(() => [!!document.querySelector('.kt-framepad:not(.kt-shotpad)'), !!document.querySelector('.kt-fstrip[data-strip="ab"]')]);
    await wake(); await tool('frames'); await p.waitForTimeout(250);
    const s3 = await p.evaluate(() => [!!document.querySelector('.kt-framepad:not(.kt-shotpad)'), !!document.querySelector('.kt-fstrip[data-strip="ab"]')]);
    check(`${L} «Frame navigation» kept: a tap closes the pad only, the next opens it; the A/B strip opened by its key stays`, s1.join() === 'true,false' && s2.join() === 'false,true' && s3.join() === 'true,true', { s1, s2, s3 });
    await wake(); await p.evaluate(() => document.querySelector('.kt-player .kt-bottom button[data-tool="frames"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 }))); await p.waitForSelector('.sheet .kt-fab-modes'); await p.click('.sheet .kt-fab-modes [data-mode="both"]'); await p.waitForTimeout(300); }
  const rg = await p.evaluate(() => { const r = document.querySelector('.kt-abrange'); return !r.hidden && r.getBoundingClientRect().width > 4; }); check(`${L} the A–B range drawn on the seek bar`, rg);
  await wake(); const hb = await p.evaluate(() => { document.querySelector('.kt-abdone')?.remove(); const r = document.querySelector('.kt-mark.b').getBoundingClientRect(); const s = document.querySelector('.kt-seek').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: s.width }; });
  const b0 = await p.evaluate(() => document.querySelector('.kt-fstrip[data-strip="ab"] [data-id="b"] .kt-fs-sub').textContent);
  await p.mouse.move(hb.x, hb.y); await p.mouse.down(); await p.mouse.move(hb.x + hb.w * 0.12, hb.y, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(250);
  const b1 = await p.evaluate(() => document.querySelector('.kt-fstrip[data-strip="ab"] [data-id="b"] .kt-fs-sub').textContent);
  check(`${L} B's handle dragged right on the seek bar: B later, the strip says so`, b1 > b0, { b0, b1 });
  await p.evaluate(() => document.querySelectorAll('.kt-fstrip[data-strip="ab"]').forEach((x) => x.querySelector('[data-id="cut"]').click())); await p.waitForSelector('.sheet [data-act="ab-trim"]', { timeout: 4000 }).catch(() => undefined);
  await wake(); await tool('frames'); await p.waitForTimeout(250); // (closes both: the sheet is over them, the strip hidden)
  await p.evaluate(() => document.querySelector('.sheet [data-act="ab-trim"]')?.click()); await p.waitForTimeout(300);
  const tr = await p.evaluate(() => ({ sheet: !!document.querySelector('.sheet'), st: !!document.querySelector('.kt-fstrip[data-strip="ab"]'), b: document.querySelector('.kt-fstrip[data-strip="ab"] [data-id="b"] .kt-fs-sub')?.textContent }));
  check(`${L} the clip sheet's «A/B trimming»: the sheet closed, the A/B strip shown, A and B kept`, !tr.sheet && tr.st && tr.b === b1, tr);
  // (The handles kept inside the video, A before B: A dragged far past the start with B 0.15 s in, B far past the end.)
  { const set = async (at, id) => { await p.evaluate((at) => { document.querySelector('.kt-video').currentTime = at; }, at); await p.waitForTimeout(250); await p.click(`.kt-fstrip[data-strip="ab"] [data-id="${id}"]`); await p.waitForTimeout(150); };
    const drag = async (which, dx) => { await wake(); await p.evaluate(() => document.querySelector('.kt-abdone')?.remove()); const r = await p.evaluate((w) => { const q = document.querySelector(`.kt-mark.${w}`).getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; }, which); await p.mouse.move(r.x, r.y); await p.mouse.down(); await p.mouse.move(r.x + dx, r.y, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(250); };
    const st = () => p.evaluate(() => { const a = document.querySelector('.kt-mark.a'), b = document.querySelector('.kt-mark.b'); return { a: parseFloat(a.style.insetInlineStart), b: parseFloat(b.style.insetInlineStart), ta: document.querySelector('.kt-fstrip[data-strip="ab"] [data-id="a"] .kt-fs-sub').textContent, tb: document.querySelector('.kt-fstrip[data-strip="ab"] [data-id="b"] .kt-fs-sub').textContent }; });
    await p.click('.kt-fstrip[data-strip="ab"] [data-id="clear"]'); await p.waitForTimeout(100); if (!(await p.$('.kt-fstrip[data-strip="ab"]'))) await p.keyboard.press('Shift+KeyA');
    await set(0.02, 'a'); await set(0.15, 'b'); await drag('a', -400); const s1 = await st();
    await set(11.0, 'a'); await set(11.9, 'b'); await drag('b', 800); const s2 = await st();
    check(`${L} A's handle dragged past the start (B at 0.15 s): A at 0, before B; B's past the end: B at the end, after A`, s1.a >= 0 && s1.a < s1.b && /^0:00$/.test(s1.ta) && s2.b <= 100.01 && s2.a < s2.b, { s1, s2 }); }
  // ---- the bar: the phone's rotate button, a computer's full screen; Arabic: the seek bar and transport left to right
  await wake(); const bar = await p.evaluate(() => { const q = (s) => document.querySelector(s); const R = (e) => e && e.getBoundingClientRect(); const seek = R(q('.kt-seek')), played = R(q('.kt-played')); const tr = [...document.querySelectorAll('.kt-transport button')].filter((b) => R(b).width).map((b) => [b.getAttribute('aria-label'), Math.round(R(b).left)]); const last = [...document.querySelectorAll('.kt-bottom .kt-row.buttons > button, .kt-bottom .kt-ph-cap > button, .kt-bottom .pcx-g > button')].filter((b) => R(b).width).pop();
    return { rotate: !!q('.kt-bottom [data-act="rotate"]'), leftCap: [...document.querySelectorAll('.kt-ph-cap.left > button')].map((b) => b.dataset.act || b.dataset.icon), full: !!q('.kt-bottom [data-icon="fullscreen"]'), last: last?.getAttribute('aria-label'), playedLeft: Math.round(played.left - seek.left), now: Math.round(R(q('.kt-time')).left), end: Math.round(R(q('.kt-time.end')).left), tr, lock: Math.round(R(q('.kt-bottom [data-icon="lock"]') || q('.kt-bottom button[aria-label]')).left), lastX: Math.round(R(last).left), back: Math.round(R(q('.kt-top button')).left), more: Math.round(R([...document.querySelectorAll('.kt-top > button, .kt-top > div > button')].pop()).left), dirB: q('.kt-bottom').getAttribute('dir'), dirT: q('.kt-top').getAttribute('dir') }; });
  // (A phone's row as REX Player's: the screen's turn beside the lock in the left capsule, no full screen.)
  check(`${L} ${pc ? 'full screen kept on a computer' : 'the screen turn beside the lock in the left capsule (no full screen on a phone)'}`, pc ? !bar.rotate && /full screen|ملء الشاشة/i.test(bar.last || '') : bar.rotate && bar.leftCap[0] === 'lock' && bar.leftCap[1] === 'rotate' && !bar.full, bar);
  if (!pc) { await p.click('.kt-bottom [data-act="rotate"]'); await p.waitForTimeout(200); const turns = await p.evaluate(() => window.__turns || []); check(`${L} the rotate button locks the screen sideways (upright now)`, turns[turns.length - 1] === 'landscape', turns); }
  const trX = bar.tr.map((x) => x[1]); check(`${L} the seek bar fills from the left (elapsed left, total right), the transport left to right${lang === 'ar' ? ' in Arabic too' : ''}`, bar.playedLeft <= 1 && bar.now < bar.end && trX.every((x, i) => i === 0 || x > trX[i - 1]), bar);
  if (pc) check(`${L} a computer: the control bar and top bar laid out as in English (lock left, full screen right, back left)`, bar.dirB === 'ltr' && bar.dirT === 'ltr' && bar.lock < bar.lastX && bar.back < bar.more, bar);
  // (The owner's word: the phone's button row keeps left to right in Arabic too — dir="ltr" on the row, REX Player's order.)
  else check(`${L} a phone: the button row left to right in every language (lock left, the grid right)`, !bar.dirB && bar.lock < bar.lastX, bar);
  // ---- «Separate A/B button»: the A/B chip back beside the merged button
  check(`${L} no A/B chip on the bar by default`, !(await p.evaluate(() => [...document.querySelectorAll('.kt-player .kt-bottom .kt-chip')].some((b) => b.textContent.trim() === 'A/B'))));
  await p.evaluate(() => { const P = JSON.parse(localStorage.getItem('kt.player') || '{}'); P.abSeparate = true; localStorage.setItem('kt.player', JSON.stringify(P)); localStorage.removeItem('kt.player.hint'); });
  await p.reload(); await p.waitForSelector('.task-card'); await p.evaluate(() => [...document.querySelectorAll('.task-card button')].find((b) => /Play|تشغيل/.test(b.getAttribute('aria-label') || ''))?.click());
  await p.waitForSelector('.kt-player video.kt-video'); await p.waitForTimeout(800); await wake();
  const sep = await p.evaluate(() => { const bs = [...document.querySelectorAll('.kt-player .kt-bottom .kt-tools > *, .kt-player .kt-bottom .kt-ph-cap > *')]; const i = bs.findIndex((b) => b.dataset.tool === 'frames'); return { i, next: bs[i + 1]?.textContent.trim() }; });
  check(`${L} «Separate A/B button» on: the A/B chip right after the merged button`, sep.i >= 0 && sep.next === 'A/B', sep);
  // (The first-run hint and the floats: never one over the other — the hint moved aside or waiting, shown once they close.)
  const hintVs = () => p.evaluate(() => { const h = document.querySelector('.kt-hint'); const a = h.getBoundingClientRect(); const fl = [...document.querySelectorAll('.kt-fstrip, .kt-framepad')].map((x) => x.getBoundingClientRect()).filter((q) => q.width); return { shown: !h.hidden, said: !!h.textContent, floats: fl.length, over: !h.hidden && fl.some((q) => a.left < q.right && a.right > q.left && a.top < q.bottom && a.bottom > q.top) }; });
  await p.waitForFunction(() => !!document.querySelector('.kt-hint').textContent, null, { timeout: 5000 }).catch(() => undefined);
  if (!(await p.$('.kt-framepad:not(.kt-shotpad)'))) { await wake(); await tool('frames'); await p.waitForTimeout(400); }
  const hv1 = await hintVs(); check(`${L} the first-run hint with the floats open: not over them nor under them`, hv1.said && hv1.floats >= 2 && !hv1.over, hv1);
  await p.evaluate(() => document.querySelector('.kt-framepad:not(.kt-shotpad) .kt-fp-row button:last-child')?.click()); if (await p.$('.kt-fstrip[data-strip="ab"]')) await p.keyboard.press('Shift+KeyA'); await p.waitForTimeout(300);
  const hv2 = await hintVs(); check(`${L} the floats closed: the hint shows`, hv2.shown && !hv2.over, hv2);
  check(`${L} no page errors`, !errors.length, errors);
  await ctx.close();
}
/** The saved picture takes the text colour's and the outline colour's own opacity (the style's colour cards): both at 0
 *  — the line invisible on screen — and the saved frame with subtitles ON is the same as OFF (no ink, no stroke). */
async function lookCheck(p, L, wake, tool, shadow) {
  await wake(); await tool('shot'); await p.waitForSelector('.kt-shotpad', { timeout: 4000 });
  await p.click('.kt-shotpad [data-act="float"]'); await p.waitForSelector('.kt-fstrip[data-strip="frames"]');
  const btn = '.kt-fstrip[data-strip="frames"] [data-id="subs"]'; if ((await p.getAttribute(btn, 'aria-pressed')) !== 'true') await p.click(btn);
  const save = async () => { const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('.kt-fstrip[data-strip="frames"] [data-id="shot"]')]); const f = path.join(MEDIA, `${Date.now()}.png`); await dl.saveAs(f); return fs.readFileSync(f).toString('base64'); };
  const on = await save(); await p.click(btn); const off = await save();
  const n = await p.evaluate(async ([on, off]) => {
    const img = async (b64) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); const c = new OffscreenCanvas(bm.width, bm.height); const g = c.getContext('2d'); g.drawImage(bm, 0, 0); return { w: bm.width, h: bm.height, d: g.getImageData(0, 0, bm.width, bm.height).data }; };
    const A = await img(on), B = await img(off); let n = 0; for (let i = 0; i < A.d.length; i += 4) if (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]) > 60) n++; return n;
  }, [on, off]);
  // (The shadow look: a see-through text colour keeps its drop shadow, as CSS text-shadow does on screen.)
  if (shadow) check(`${L} the shadow look with the text colour at 0 % opacity: the line's drop shadow still in the saved picture`, n > 20, n);
  else check(`${L} the text and outline colours at 0 % opacity: the saved picture with subtitles is the same as without (as on screen)`, n < 20, n);
}
(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try { for (const f of FORMS) for (const l of LANGS) await run(br, port, f, l); await run(br, port, FORMS[0], LANGS[0], { frameSubs: true, subColorAlpha: 0, subOutlineAlpha: 0, subBackground: 'none' }); await run(br, port, FORMS[0], LANGS[0], { frameSubs: true, subColorAlpha: 0, subOutlineAlpha: 0, subBackground: 'shadow' }); } catch (e) { console.log('FAIL', e); fails++; }
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
