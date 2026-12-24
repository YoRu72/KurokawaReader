// The player's floating pieces: the frame pad switched on from the bar (a frame on, no A/B row of its own — the A/B
// strip is the one A/B —, its place at the bottom right kept after a turn of the screen, the pad off again), a sheet closed by a tap outside it — over the player too —, the floating window asked of Android with the
// video's shape, and armed when it plays.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-player-'));
try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '12', '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libopus', path.join(MEDIA, 'clip.webm')]); }
catch { console.log('ffmpeg not available — skipped'); process.exit(0); }
fs.writeFileSync(path.join(MEDIA, 'clip.srt'), '1\n00:00:01,000 --> 00:00:03,000\nFirst line\n\n2\n00:00:05,000 --> 00:00:07,000\nSecond line\n\n3\n00:00:09,000 --> 00:00:11,000\nThird line\n');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg', '.webm': 'video/webm', '.srt': 'text/plain' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*' }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res);
});
(async () => {
  const web = serve().listen(0); const port = web.address().port;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const p = await br.newPage({ viewport: { width: 900, height: 520 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok || x === undefined ? '' : JSON.stringify(x)); if (!ok) errors.push(what); };
  await p.addInitScript((port) => {
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app' }));
    const task = { id: 'v', kind: 'http', name: 'clip.webm', source: { url: 'https://x/clip.webm' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now(), engine: 'native' };
    const api = {
      addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }),
      localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: ['/sdcard/Download/clip.srt'] }),
      orientation: async (o) => { (window.__orient = window.__orient || []).push(o.to); }, pip: async (o) => { window.__pip = o; return { ok: true }; }, pipAuto: async (o) => { window.__pipAuto = o; },
      httpRequest: async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); return { status: r.status, headers: {}, body: await r.text() }; },
    };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  }, port);
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card');
  await p.click('.task-card button[aria-label="Play"]'); await p.waitForSelector('.kt-player video.kt-video');
  await p.waitForFunction(() => document.querySelector('.kt-video').currentTime > 0.3, null, { timeout: 15000 });
  check('the floating window is armed while playing', await p.waitForFunction(() => window.__pipAuto && window.__pipAuto.on === true, null, { timeout: 4000 }).then(() => true, () => false));
  await p.evaluate(() => document.querySelector('.kt-player').dispatchEvent(new PointerEvent('pointermove', { bubbles: true })));
  await p.click('.kt-player button[data-tool="frames"]').catch(async () => { await p.evaluate(() => [...document.querySelectorAll('.kt-player button')].find((b) => /Frame/.test(b.getAttribute('aria-label') || b.title || ''))?.click()); });
  // (The bar's one «Frame navigation and A/B» button: its first tap asks which — frame navigation.)
  await p.waitForSelector('.sheet .kt-fab-modes [data-mode="frames"]', { timeout: 4000 }).then(() => p.click('.sheet .kt-fab-modes [data-mode="frames"]')).catch(() => undefined);
  await p.waitForSelector('.kt-framepad', { timeout: 4000 }).catch(() => undefined);
  check('the frames tool puts the pad on the video', !!(await p.$('.kt-framepad')) && !(await p.$('.sheet')));
  const t0 = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
  await p.click('.kt-framepad button[aria-label="A frame forward"]'); await p.waitForTimeout(400);
  const t1 = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
  check('a frame on', t1 > t0 && t1 - t0 < 0.2);
  // (One A/B in the player — the floating A/B strip —: the pad has no A/B row of its own.)
  check('the pad: one row, no A/B of its own', await p.evaluate(() => document.querySelectorAll('.kt-framepad .kt-fp-row').length === 1 && ![...document.querySelectorAll('.kt-framepad button')].some((b) => /^(A|B)$/.test(b.textContent.trim()) || /Point [AB]/.test(b.getAttribute('aria-label') || ''))));
  // (Its place: a small float at the bottom right, over the bottom controls, under the top bar — again after a turn of the screen.)
  const where = () => p.evaluate(() => { const R = (s) => document.querySelector(s).getBoundingClientRect(); const pad = R('.kt-framepad'), root = R('.kt-player'), top = Math.max(...[...document.querySelectorAll('.kt-top > *')].map((x) => x.getBoundingClientRect().bottom)), bot = R('.kt-bottom').top; return { right: Math.round(root.right - pad.right), top: Math.round(pad.top - top), above: Math.round(bot - pad.bottom), left: Math.round(pad.left), inside: pad.left >= 0 && pad.top >= 0 && pad.right <= innerWidth && pad.bottom <= innerHeight }; });
  for (const [w, hh] of [[900, 520], [520, 900], [900, 520]]) { await p.setViewportSize({ width: w, height: hh }); await p.waitForTimeout(500); const at = await where(); check(`${w}×${hh}: the pad at the bottom right, between the top bar and the bottom controls, on the screen`, at.inside && at.right >= 8 && at.right <= 24 && at.top >= 0 && at.above >= 8 && at.above <= 40, at); }
  await p.click('.kt-framepad .kt-fp-row button[aria-label="Close"]'); await p.waitForTimeout(200);
  check('the pad off again', !(await p.$('.kt-framepad')));
  await p.click('.kt-top button[aria-label="Subtitles"]'); await p.waitForSelector('.sheet');
  await p.mouse.click(10, 10); await p.waitForTimeout(300);
  check('a tap outside a sheet closes it, over the player too', !(await p.$('.sheet')));
  // (A phone: the floating window is in the tools grid — the button row became the other player's.)
  const pipBtn = await p.evaluate(() => { document.querySelector('.kt-player [data-icon="grid"]').click(); }).then(() => p.waitForSelector('.sheet [data-tool="pip"]', { timeout: 5000 })).then(() => true, () => false);
  await p.evaluate(() => document.querySelector('.sheet [data-tool="pip"]')?.click()); await p.waitForTimeout(200);
  const pip = await p.waitForFunction(() => window.__pip, null, { timeout: 5000 }).then((x) => x.jsonValue(), () => null);
  check('the floating window button is there on Android, asking with the video\'s shape and its place on the screen', pipBtn && !!pip && Math.abs(pip.w / pip.h - 320 / 180) < 0.01 && pip.rw > 0 && Math.abs(pip.rw / pip.rh - 320 / 180) < 0.02, pip);
  check('…with its buttons (back, play or pause, on) and the playing state', !!pip && pip.actions === true && typeof pip.playing === 'boolean', pip);
  { // (A11) the window's buttons, while it floats: on 10 s, back 10 s, play or pause
    const tt = () => p.evaluate(() => document.querySelector('.kt-video').currentTime);
    await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 2; window.dispatchEvent(new CustomEvent('ktpip', { detail: true })); }); await p.waitForTimeout(200);
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpipaction', { detail: 'fwd' }))); await p.waitForTimeout(250); const a1 = await tt();
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpipaction', { detail: 'back' }))); await p.waitForTimeout(250); const a2 = await tt();
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpipaction', { detail: 'toggle' }))); await p.waitForTimeout(250); const playing = await p.evaluate(() => !document.querySelector('.kt-video').paused);
    check('the window\'s buttons: on 10 s, back 10 s, play', Math.abs(a1 - 12) < 0.6 && Math.abs(a2 - 2) < 0.6 && playing, [a1, a2, playing]);
    await p.evaluate(() => { document.querySelector('.kt-video').pause(); window.dispatchEvent(new CustomEvent('ktpip', { detail: false })); }); await p.waitForTimeout(200);
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpipaction', { detail: 'toggle' }))); await p.waitForTimeout(200);
    check('…and nothing once the window is back in the app', await p.evaluate(() => document.querySelector('.kt-video').paused)); }
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpip', { detail: true })));
  check('in the floating window the controls hide', await p.evaluate(() => document.querySelector('.kt-player').classList.contains('kt-pip') && document.querySelector('.kt-player').classList.contains('hide-ui')));
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpip', { detail: false })));
  // The big play/pause in the middle; a tap anywhere shows or hides the controls, paused too.
  const ui = () => p.evaluate(() => !document.querySelector('.kt-player').classList.contains('hide-ui'));
  await p.evaluate(() => document.querySelector('.kt-player').dispatchEvent(new PointerEvent('pointermove', { bubbles: true })));
  await p.evaluate(() => { const v = document.querySelector('.kt-video'); if (!v.paused) v.pause(); }); await p.waitForTimeout(250);
  if (!(await ui())) { await p.mouse.click(700, 330); await p.waitForTimeout(450); }
  const big = () => p.evaluate(() => { const b = document.querySelector('.kt-ctr .kt-play'); const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), shown: parseFloat(getComputedStyle(b.closest('.kt-ctr')).opacity) > 0.9 && r.width >= 56, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; });
  let bg = await big(); check('paused: the big button in the middle says Play', bg.label === 'Play' && bg.shown && Math.abs(bg.cx - 450) < 4 && Math.abs(bg.cy - 260) < 4, bg);
  await p.screenshot({ path: process.env.SHOT_CENTRE || '/dev/null' }).catch(() => undefined);
  await p.mouse.click(450, 130); await p.waitForTimeout(450);
  check('paused, a tap on the screen hides the controls (and the big button)', !(await ui()) && !(await big()).shown);
  await p.mouse.click(700, 330); await p.waitForTimeout(450);
  check('a second tap shows them again', await ui());
  await p.waitForTimeout(400); check('paused, they do not hide by themselves', await ui());
  await p.click('.kt-ctr .kt-play'); await p.waitForTimeout(300);
  bg = await big(); check('the big button plays, and turns to Pause', !(await p.evaluate(() => document.querySelector('.kt-video').paused)) && bg.label === 'Pause');
  await p.click('.kt-ctr .kt-play'); await p.waitForTimeout(300);
  check('and pauses again', await p.evaluate(() => document.querySelector('.kt-video').paused) && (await big()).label === 'Play');
  await p.evaluate(() => [...document.querySelectorAll('.kt-player button')].find((b) => b.getAttribute('aria-label') === 'Lock the controls')?.click()); await p.waitForTimeout(200);
  check('locked: no centre buttons', await p.evaluate(() => getComputedStyle(document.querySelector('.kt-ctr')).display === 'none'));
  await p.evaluate(() => document.querySelector('.kt-su-knob').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))); await p.waitForTimeout(200);
  await p.keyboard.press('a'); await p.waitForTimeout(100);   // (the A/B loop set above let go, or it keeps jumping back to A)
  // The camera: the Save frame pad (PL1: «Floating controls» where «Make a clip from here» was), then the clip sheet's subtitle choice three-way.
  // (A phone's camera is in the tools grid since its button row became the other player's: tapped there.)
  await p.evaluate(async () => { const b = [...document.querySelectorAll('.kt-tools button')].find((x) => x.getAttribute('aria-label') === 'Screenshot'); if (b) { b.click(); return; } document.querySelector('.kt-player [data-icon="grid"]').click(); await new Promise((r) => setTimeout(r, 400)); document.querySelector('.sheet [data-tool="shot"]').click(); });
  await p.waitForSelector('.kt-shotpad', { timeout: 3000 });
  const pad = await p.evaluate(() => { const q = (s) => [...document.querySelectorAll('.kt-shotpad ' + s)]; const nav = q('.kt-fp-nav .kt-fp-btn').map((b) => Math.round(b.getBoundingClientRect().width)); const acts = q('.kt-fp-acts .btn').map((b) => Math.round(b.getBoundingClientRect().width)); return { nav, acts, sw: !!document.querySelector('.kt-shotpad .switch-row input'), seg: q('.kt-fp-segbtn').map((b) => b.textContent), time: document.querySelector('.kt-shotpad .kt-fp-info').textContent }; });
  check('pad: ±1 s and frame steps of equal width, two equal actions, the switch, PNG/JPG, the exact time', pad.nav.length === 4 && new Set(pad.nav).size === 1 && pad.acts.length === 2 && Math.abs(pad.acts[0] - pad.acts[1]) <= 1 && pad.sw && pad.seg.join() === 'PNG,JPG' && /\d:\d\d\.\d{3}/.test(pad.time), pad);
  const tA = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
  await p.click('.kt-shotpad button[aria-label="Forward 1 second"]'); await p.waitForTimeout(300);
  const tB = await p.evaluate(() => document.querySelector('.kt-video').currentTime); check('+1 s from the pad', Math.abs(tB - tA - 1) < 0.15, { tA, tB });
  await p.screenshot({ path: process.env.SHOT_PAD || '/dev/null' }).catch(() => undefined);
  // (PL1: «Make a clip from here» is gone — the bar's scissors make clips —; in its place «Floating controls».)
  check('no «Make a clip from here» in the sheet; «Floating controls» in its place, equal width', await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-shotpad .kt-fp-acts .btn')]; return !b.some((x) => /Make a clip/.test(x.textContent)) && b.some((x) => /Floating controls/.test(x.textContent)); }));
  check('the title stays on one line beside the time', await p.evaluate(() => { const t = document.querySelector('.kt-shotpad .kt-fp-title'); return t.getBoundingClientRect().height < 26; }));
  await p.locator('.kt-shotpad button', { hasText: 'Floating controls' }).click(); await p.waitForSelector('.kt-fstrip[data-strip="frames"]', { timeout: 3000 });
  check('«Floating controls» closes the sheet and shows the frame strip', !(await p.$('.kt-shotpad')) && !!(await p.$('.kt-fstrip[data-strip="frames"]')));
  await p.click('.kt-fstrip[data-strip="frames"] button[data-id="close"]'); await p.waitForTimeout(150);
  // (The clip sheet's subtitles: «Burn subtitles», a switch of its own right above the cut button; keeping them as a
  // track is the «Original format» result's own switch.)
  await p.evaluate(() => [...document.querySelectorAll('.kt-tools button, .kt-ph-cap button')].find((b) => b.getAttribute('data-tool') === 'cut').click()); await p.waitForSelector('.sheet .cut-burn input', { timeout: 4000 });
  check('subtitles: «Burn subtitles» is a switch right above the cut button', await p.evaluate(() => { const r = document.querySelector('.sheet .cut-burn'); const i = r.querySelector('input'); return i.getAttribute('role') === 'switch' && /Burn subtitles/.test(r.textContent) && !!r.nextElementSibling?.matches('.btn.primary'); }));
  const resultRow = await p.evaluate(() => { const r = [...document.querySelectorAll('.sheet .cut-opts .row')].find((x) => x.querySelector(':scope > span')?.textContent.startsWith('Result')); r?.querySelector('.pick-btn')?.click(); return !!r; }); await p.waitForTimeout(250);
  const choices = await p.evaluate(() => [...document.querySelectorAll('label.dest-row')].filter((r) => r.querySelector('input[name=kr-pick]')).map((b) => b.textContent.trim()));
  check('the result: to share / the original format', resultRow && choices.some((c) => c.includes('Original format')), choices);
  await p.evaluate(() => [...document.querySelectorAll('label.dest-row')].find((r) => r.querySelector('input[name=kr-pick]') && r.textContent.includes('Original format'))?.querySelector('input').click()); await p.waitForTimeout(250);
  const soft = '.sheet .cut-opts label.switch-row';
  const hint = await p.evaluate((s) => [...document.querySelectorAll(s)].find((r) => /Kept as a track/.test(r.textContent))?.querySelector('small')?.textContent ?? '', soft);
  check('kept as a track: MP4 by default, honest that it keeps words and timing only', /MP4 keeps the words and their timing/.test(hint) && await p.evaluate(() => [...document.querySelectorAll('.sheet .row')].some((r) => /Container/.test(r.textContent) && /MP4/.test(r.textContent))), hint);
  await p.evaluate((s) => [...document.querySelectorAll(s)].find((r) => /Kept as a track/.test(r.textContent))?.scrollIntoView({ block: 'center' }), soft); await p.waitForTimeout(150);
  await p.screenshot({ path: process.env.SHOT_CLIP || '/dev/null' }).catch(() => undefined);
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .pick-menu').forEach((x) => x.remove()));
  await p.evaluate(() => [...document.querySelectorAll('.kt-player button')].find((b) => /Rotate screen|Screen rotation/i.test(b.getAttribute('aria-label') || b.title || ''))?.click()); await p.waitForTimeout(150);
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('.kt-player .kt-top button')?.click()); await p.waitForTimeout(400);
  const turns = await p.evaluate(() => window.__orient || []);
  check('the rotation button turns the screen; leaving the player puts it back', (turns.includes('landscape') || turns.includes('portrait')) && turns[turns.length - 1] === 'auto' && !(await p.$('.kt-player')), turns);
  check('no page errors', !errors.length); if (errors.length) console.log(errors);
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
