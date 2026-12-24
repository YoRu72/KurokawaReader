// The player (other players' features) on a finished download (the Android plugin faked, a short WebM
// made by ffmpeg and served here, its subtitle beside it): the subtitle found and shown; double taps seeking and
// adding up; the equaliser's presets; rotation, looks and sharpness; bookmarks on the bar; jumping to a time;
// line-by-line subtitle seeking and another player's two-tap sync; previews over the seek bar; the preferences panel.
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
  const check = (what, ok) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) errors.push(what); };
  await p.addInitScript((port) => {
    localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app' }));
    const task = { id: 'v', kind: 'http', name: 'clip.webm', source: { url: 'https://x/clip.webm' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now(), engine: 'native' };
    const api = {
      addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [task] }),
      localUrl: async (o) => ({ url: `http://127.0.0.1:${port}/media/${o.path.split('/').pop()}` }), siblings: async () => ({ paths: ['/sdcard/Download/clip.srt'] }),
      ffmpeg: async (o) => (window.__ffOn ? window.__ff(o.args) : { code: 1, log: 'off' }), writeTemp: async (o) => ({ path: await window.__tmp(o.name, o.text) }), clipsDir: async () => ({ dir: '/sdcard/Movies/KUROKAWACLIPS' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: window.__ffOn ? 'test' : null, size: 1 }, mpv: { version: null, size: 0 } }),
      httpRequest: async (o) => { if (/\/audio\/transcriptions$/.test(o.url)) { const body = atob(o.body || ''); (window.__voice ??= []).push({ url: o.url, auth: o.headers?.Authorization, model: /name="model"\r\n\r\n([^\r]+)/.exec(body)?.[1], bytes: body.length, b64: o.bodyBase64 }); return { status: 200, headers: {}, body: JSON.stringify({ segments: [{ start: 1.2, end: 2.8, text: ' Heard one' }, { start: 4, end: 4.1, text: ' ' }, { start: 6, end: 7.5, text: ' Heard two', no_speech_prob: 0.1 }] }) }; } return {}; },
      progressNote: async (o) => { (window.__notes ??= []).push(o); }, mediaScan: async (o) => { window.__scanned = o.path; }, openWith: async () => {},
    };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  }, port);
  const real = (x) => x.replace('/sdcard/Download/', MEDIA + '/').replace('/sdcard/Movies/KUROKAWACLIPS/', MEDIA + '/').replace('/sdcard/tmp/', MEDIA + '/');
  await p.exposeFunction('__ff', (args) => { try { require('node:child_process').execFileSync('ffmpeg', args.map(real), { stdio: ['ignore', 'pipe', 'pipe'] }); return { code: 0, log: '' }; } catch (e) { return { code: e.status || 1, log: String(e.stderr || e.message) }; } });
  await p.exposeFunction('__tmp', (name, text) => { fs.writeFileSync(path.join(MEDIA, name), text || ''); return '/sdcard/tmp/' + name; });
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('.task-card');
  await p.click('.task-card button[aria-label="Play"]'); await p.waitForSelector('.kt-player video.kt-video');
  await p.waitForFunction(() => document.querySelector('.kt-video').currentTime > 0.3, null, { timeout: 15000 });
  check('the video plays', true);
  const T = () => p.evaluate(() => document.querySelector('.kt-video').currentTime);
  const seek = (s) => p.evaluate((s) => { document.querySelector('.kt-video').currentTime = s; }, s);
  await seek(1.5); await p.waitForTimeout(500);
  check('the subtitle beside the file found and shown', /First line/.test(await p.$eval('.kt-subs', (e) => e.textContent)));
  // On a phone held upright: the line inside the picture (not in the bar below it, nor over the controls), sized from
  // the picture, its font valid (a size the browser threw away left the page's own font).
  {
    await p.setViewportSize({ width: 412, height: 900 }); await p.waitForTimeout(500);
    const g = await p.evaluate(() => { const v = document.querySelector('.kt-player video').getBoundingClientRect(); const c = document.querySelector('.kt-subs .kt-cue'); const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); return { v: [v.top, v.bottom], vw: document.querySelector('.kt-player video').videoWidth, vh: document.querySelector('.kt-player video').videoHeight, cue: [r.top, r.bottom], size: parseFloat(cs.fontSize), weight: cs.fontWeight, lh: cs.lineHeight, bar: document.querySelector('.kt-bottom')?.getBoundingClientRect().top ?? 0 }; });
    const picH = 412 * g.vh / g.vw; const picTop = (900 - picH) / 2, picBottom = picTop + picH; console.log('portrait:', JSON.stringify(g), 'picture', Math.round(picTop), Math.round(picBottom));
    check('upright phone: the subtitle inside the picture', g.cue[0] >= picTop - 2 && g.cue[1] <= picBottom + 2);
    check('…sized from the picture, its own font kept (600, line-height set)', g.size >= 15 && g.size <= 0.12 * picH + 15 && g.weight === '600' && g.lh !== 'normal');
    await p.setViewportSize({ width: 900, height: 520 }); await p.waitForTimeout(400);
  }
  // Double taps on the right: +10, then +10 more (adding up in the oval).
  await p.evaluate(() => document.querySelector('.kt-video').pause()); await seek(0);
  const box = await p.$eval('.kt-stage', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.92, y: r.top + r.height / 2 }; });
  await p.mouse.click(box.x, box.y); await p.waitForTimeout(60); await p.mouse.click(box.x, box.y); await p.waitForTimeout(120);
  const t1 = await T(); const r1 = await p.$eval('.kt-dtap', (e) => (e.hidden ? '' : e.textContent));
  await p.mouse.click(box.x, box.y); await p.waitForTimeout(150);
  const r2 = await p.$eval('.kt-dtap', (e) => (e.hidden ? '' : e.textContent)); console.log('double tap:', t1.toFixed(1), r1, '→', r2);
  check('a double tap on the right seeks ten seconds', t1 >= 9.5 && t1 <= 10.5 && /\+10s/.test(r1));
  check('tapping again adds up', /\+20s/.test(r2) || (await T()) >= 11.5);
  // The equaliser.
  await p.click('.kt-top button[aria-label="Sound"]'); await p.waitForSelector('.sheet .kt-eq');
  await p.locator('.sheet .row', { hasText: 'Preset' }).locator('.pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: /^\s*Rock\s*$/ }).last().click(); await p.waitForTimeout(200);
  let prefs = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player'))); console.log('eq:', prefs.eqOn, prefs.eqPreset, JSON.stringify(prefs.eq));
  check('a preset sets the ten bands and turns the equaliser on', prefs.eqOn && prefs.eqPreset === 'rock' && prefs.eq[0] === 8 && prefs.eq.length === 10);
  check('ten band sliders', (await p.$$('.sheet .kt-eq input[type=range]')).length === 10);
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  // The picture: a quarter turn, a look, sharpness.
  await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Picture' }).first().click(); await p.waitForSelector('.sheet .chips');
  await p.locator('.sheet .chip', { hasText: '90°' }).click(); await p.locator('.sheet .chip', { hasText: 'Vivid' }).click(); await p.waitForTimeout(150);
  const st = await p.$eval('.kt-video', (v) => ({ tr: v.style.transform, f: v.style.filter })); console.log('picture:', JSON.stringify(st));
  check('rotated a quarter turn', /rotate\(90deg\)/.test(st.tr));
  check('a look applied (with the sharpening filter)', /saturate/.test(st.f) && /url\("?#kt-fx/.test(st.f));
  await p.locator('.sheet .btn.tonal', { hasText: 'Reset' }).click(); await p.waitForTimeout(150);
  check('reset takes it all back', !(await p.$eval('.kt-video', (v) => v.style.transform)));
  // Bookmarks.
  await seek(4); await p.waitForTimeout(150);
  await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Bookmarks' }).click(); await p.locator('.sheet .kt-stop-add').click(); await p.waitForTimeout(150);
  check('a bookmark on the bar and remembered', (await p.$$('.kt-seek .kt-bm')).length === 1 && await p.evaluate(() => Object.values(JSON.parse(localStorage.getItem('kt.player.memory'))).some((m) => (m.marks || []).length === 1)));
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  // Jump to a time.
  await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Jump to a time' }).click(); await p.fill('.sheet input[type=text]', '0:08'); await p.press('.sheet input[type=text]', 'Enter'); await p.waitForTimeout(200);
  check('jumped to 0:08', Math.abs((await T()) - 8) < 0.3);
  // Line by line, and the two-tap sync.
  await seek(1.2); await p.waitForTimeout(100); await p.keyboard.press('Control+ArrowRight'); await p.waitForTimeout(150);
  const tl = await T(); console.log('next line at', tl.toFixed(2)); check('Ctrl+→ goes to the next subtitle line', Math.abs(tl - 5) < 0.2);
  // (S6: Shift+J — the guided live sync's card; Shift+H — the line on screen heard now; Escape puts back what was there.)
  await p.keyboard.press('Shift+J'); await p.waitForTimeout(300);
  check('Shift+J: the guided live sync opens', !!(await p.$('.kt-player .pcx-ls')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200); check('…Escape closes it', !(await p.$('.kt-player .pcx-ls')));
  // Seek-bar previews.
  const bar = await p.$eval('.kt-seek', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height / 2 }; });
  await p.evaluate(() => document.querySelector('.kt-player').classList.remove('hide-ui'));
  await p.mouse.move(bar.x, bar.y); await p.mouse.down(); await p.mouse.move(bar.x + 30, bar.y, { steps: 3 }); await p.waitForTimeout(600);
  const pv = await p.$eval('.kt-preview', (e) => ({ shown: !e.hidden, label: e.textContent })).catch(() => ({ shown: false })); await p.mouse.up();
  console.log('preview:', JSON.stringify(pv)); check('a preview over the bar while dragging', pv.shown && /\d:\d\d/.test(pv.label));
  // Your own buttons: +85 s on the bar.
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Your own buttons' }).click(); await p.locator('.sheet .btn.primary', { hasText: 'Add a button' }).click(); await p.waitForTimeout(100);
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove())); await seek(0); await p.evaluate(() => document.querySelector('.kt-player').classList.remove('hide-ui'));
  const cb = await p.$eval('.kt-custom .kt-chip', (e) => e.textContent).catch(() => ''); await p.click('.kt-custom .kt-chip'); await p.waitForTimeout(150);
  console.log('custom:', cb, (await T()).toFixed(1)); check('a button of your own on the bar, doing its job', cb === '+85s' && (await T()) > 10);
  // The clip sheet: A at 2 s, B at 5 s; the length shown, A moved a second on, a GIF's options.
  await seek(2); await p.waitForTimeout(80); await p.keyboard.press('a'); await seek(5); await p.waitForTimeout(80); await p.keyboard.press('a');
  check('A and B on the bar, to be dragged', (await p.$$('.kt-seek .kt-mark:not([hidden])')).length === 2);
  await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Cut a clip' }).click(); await p.waitForSelector('.sheet .cut-track');
  const len1 = await p.$eval('.sheet .cut-badge', (e) => e.textContent); await p.locator('.sheet .cut-end >> nth=0').locator('.chip', { hasText: '+1s' }).click();
  const len2 = await p.$eval('.sheet .cut-badge', (e) => e.textContent); const aVal = await p.$eval('.sheet .cut-end >> nth=0 >> input', (e) => e.value); console.log('clip:', len1, '→', len2, 'A', aVal);
  check('the range\'s length, and A nudged a second on', /00:03\.000/.test(len1) && /00:02\.000/.test(len2) && /00:00:03\.000/.test(aVal));
  await p.locator('.sheet .cut-opts .row', { hasText: 'What to make' }).locator('.pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: 'GIF' }).last().click(); await p.waitForTimeout(100);
  check('a GIF: its width and frame rate offered', /Width/.test(await p.$eval('.sheet .cut-opts', (e) => e.textContent)));
  // A fast clip, cut for real (the machine's ffmpeg): from 7 s, it begins on the keyframe at or before it — not seconds
  // late —, in the background (its card, its notifications), saved where clips go, with a pop-up when done.
  {
    await p.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()); window.__ffOn = true; window.__notes = []; });
    const kfs = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', path.join(MEDIA, 'clip.webm')]).toString().trim().split('\n').map(Number).filter((x) => x <= 7.05);
    const kf = Math.max(...kfs); console.log('keyframes up to 7 s:', kfs.join(', '));
    await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Cut a clip' }).click(); await p.waitForSelector('.sheet .cut-track');
    await p.locator('.sheet .cut-opts .row', { hasText: 'What to make' }).locator('.pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: 'Video' }).last().click(); await p.waitForTimeout(100);
    for (const [i, v] of [[1, '00:00:11.000'], [0, '00:00:07.000']]) { const inp = p.locator(`.sheet .cut-end >> nth=${i} >> input`); await inp.fill(v); await inp.dispatchEvent('change'); }
    // (The fast cut is the video's own format's: «Result» set to «Original format» — «To share» converts to an MP4 that
    // plays everywhere, re-encoded, so it starts exactly at A.)
    { const res = p.locator('.sheet .cut-opts .row', { hasText: 'Result' }); if (await res.count()) { await res.first().locator('.pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: 'Original format' }).last().click(); await p.waitForTimeout(100); } }
    const fastRow = p.locator('.sheet .cut-opts .row', { hasText: /Way|Mode|How/ }); if (await fastRow.count()) { await fastRow.first().locator('.pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: /Fast/ }).last().click(); }
    await p.click('.sheet .btn.primary:has-text("Export")');
    await p.waitForSelector('.clip-tray .clip-card', { timeout: 10000 });
    check('cut in the background: the sheet gone, its card on the page', !(await p.$('.sheet .cut-track')) && !!(await p.$('.clip-tray .clip-card')));
    await p.waitForSelector('.clip-card.done', { timeout: 30000 }).catch(() => {});
    const out = fs.readdirSync(MEDIA).find((f) => /^clip 000007000-000011000\.(webm|mkv)$/.test(f)); // (the original format's box: MKV when MP4 cannot hold the streams)
    const toastTxt = await p.$eval('.toast', (e) => e.textContent).catch(() => ''); const card = await p.$eval('.clip-card', (e) => e.textContent).catch(() => '');
    console.log('clip:', out, '| toast:', toastTxt, '| card:', card, '| notes:', await p.evaluate(() => window.__notes.map((n) => `${n.percent ?? ''}${n.done ? ' done' : ''}`).join(',')));
    const dur = out ? Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(MEDIA, out)]).toString()) : 0;
    check('saved in the clips folder, named by its range', !!out && (await p.evaluate(() => window.__scanned)) === `/sdcard/Movies/KUROKAWACLIPS/${out}`);
    console.log('clip length', dur, 'want', 11 - kf); check('it begins on the keyframe before A: as long as B − that keyframe (not seconds short)', Math.abs(dur - (11 - kf)) < 0.6);
    // (In front of the app the pop-up tells it: the notice of how far it was goes, no second one comes — notify/notify.ts.)
    check('a pop-up says so, with the clip to open; the progress notice gone', /Clip saved/.test(toastTxt) && /Open/.test(toastTxt) && (await p.evaluate(() => window.__notes.some((n) => n.gone))));
    if (kf < 6.95) check('…and says where it starts', /starts at 0:0\d/.test(card));
    await p.evaluate(() => { window.__ffOn = false; document.querySelectorAll('.clip-tray').forEach((e) => e.remove()); });
  }
  // CHAP1 — the clipper: the timeline zoomed around A and B with the video's pictures along it, Opening / Ending (none
  // found in this file: offered, not pressable), «Remove this part» — the whole video saved without 2–4 s, really cut.
  {
    await p.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()); window.__ffOn = true; });
    await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Cut a clip' }).click(); await p.waitForSelector('.sheet .cut-track');
    for (const [i, v] of [[0, '00:00:02.000'], [1, '00:00:04.000']]) { const inp = p.locator(`.sheet .cut-end >> nth=${i} >> input`); await inp.fill(v); await inp.dispatchEvent('change'); }
    await p.waitForTimeout(1500);
    const tl = await p.evaluate(() => { const w = [...document.querySelectorAll('.sheet .cut-win-t')].map((e) => e.textContent); const a = document.querySelector('.sheet .cut-h.a').style.left; return { w, a, cells: document.querySelectorAll('.sheet .cut-thumb').length, pics: document.querySelectorAll('.sheet .cut-thumb canvas').length, op: document.querySelector('.sheet [data-act="op"]')?.disabled, ed: document.querySelector('.sheet [data-act="ed"]')?.disabled }; });
    console.log('timeline:', JSON.stringify(tl));
    check('clipper: the timeline zoomed around A and B (not the whole 12 s), A inside it; no picture grabbed from a second video on Android', tl.w[0] === '00:00.000' && tl.w[1] === '00:10.000' && parseFloat(tl.a) > 10 && tl.cells >= 4 && tl.pics === 0);
    check('clipper: Opening and Ending offered, not pressable with none found', tl.op === true && tl.ed === true);
    await p.click('.sheet [data-act="whole"]'); check('clipper: the whole video at a tap', /^00:00\.000,00:12\.\d+$/.test(await p.$$eval('.sheet .cut-win-t', (e) => e.map((x) => x.textContent).join())));
    if (process.env.CUT_SHOTS) await p.screenshot({ path: process.env.CUT_SHOTS });
    await p.locator('.sheet .cut-outcome .pick-btn').click(); await p.locator('.sheet .dest-row', { hasText: 'Remove this part' }).last().click(); await p.waitForTimeout(100);
    check('clipper: removing — said it re-encodes', /re-encoded/.test(await p.$eval('.sheet .cut-outcome', (e) => e.textContent)));
    if (process.env.CUT_SHOTS) await p.screenshot({ path: process.env.CUT_SHOTS.replace(/\.png$/, '-remove.png') });
    await p.click('.sheet .btn.primary:has-text("Export")');
    await p.waitForSelector('.clip-card.done', { timeout: 60000 }).catch(() => {});
    const out = fs.readdirSync(MEDIA).find((f) => /^clip cut 000002000-000004000\.(mp4|mkv)$/.test(f));
    const dur = out ? Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(MEDIA, out)]).toString()) : 0;
    console.log('removed:', out, dur); check('clipper: «Remove this part» — the video saved without 2–4 s (12 s → 10 s)', !!out && Math.abs(dur - 10) < 0.5);
    await p.evaluate(() => { window.__ffOn = false; document.querySelectorAll('.clip-tray').forEach((e) => e.remove()); });
    // (The sheet's range is the player's A/B loop: put back as the fast clip left it, 7–11 s, for the walks after.)
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    await p.keyboard.press('a'); await seek(7); await p.waitForTimeout(80); await p.keyboard.press('a'); await seek(11); await p.waitForTimeout(80); await p.keyboard.press('a');
  }
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  // The preferences panel.
  await p.click('.kt-top button[aria-label="More"]'); await p.locator('.sheet .dest-row', { hasText: 'Player settings' }).click(); await p.waitForSelector('.sheet .pp-group');
  const groups = await p.$$eval('.sheet .pp-group > summary', (e) => e.map((x) => x.textContent)); console.log('groups:', groups.join(' | '));
  // (The full-screen clock's own group since the player look options; the decoder's only on a phone.)
  const wantGroups = ['Appearance', 'Full-screen clock', 'Layout', 'Seek bar', 'Gestures', 'Controls', 'Skip silences', 'Playback', 'Chapters', 'Subtitles', 'Sound', 'Picture', 'Recovery & stats'];
  check('the groups of preferences (the decoder\'s too, on a phone)', groups.filter((g) => g !== 'Decoder').join('|') === wantGroups.join('|') && groups.length <= wantGroups.length + 1);
  // A subtitle from a file: a site's .zip (a season — the playing episode's taken), a .gz, and one dropped on the
  // player from the computer.
  {
    const srt = (line) => `1\n00:00:00,500 --> 00:00:11,500\n${line}\n`;
    execFileSync('python3', ['-c', `import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED)\nz.writestr('__MACOSX/._x.srt','junk')\nz.writestr('Show/Show - 01.srt',sys.argv[2])\nz.writestr('Show/Show - 02.srt',sys.argv[3])\nz.close()`, path.join(MEDIA, 'pack.zip'), srt('Zip one'), srt('Zip two')]);
    const gz = require('node:zlib').gzipSync(srt('Gzipped line'));
    await p.keyboard.press('Escape').catch(() => {}); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    const shown = async () => { await seek(2); await p.waitForTimeout(400); return p.$eval('.kt-subs', (e) => e.textContent); };
    const pick = async (name, buffer) => { await p.click('.kt-top button[aria-label="Subtitles"]'); await p.waitForSelector('.sheet input[type=file]', { state: 'attached' }); await p.setInputFiles('.sheet input[type=file]', { name, mimeType: 'application/octet-stream', buffer }); await p.waitForTimeout(600); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove())); };
    check('the phone\'s file picker is not limited to types it cannot name (.ass)', await (async () => { await p.click('.kt-top button[aria-label="Subtitles"]'); await p.waitForSelector('.sheet input[type=file]', { state: 'attached' }); const a = await p.$eval('.sheet input[type=file]', (e) => e.getAttribute('accept')); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove())); return a === null; })());
    await pick('pack.zip', fs.readFileSync(path.join(MEDIA, 'pack.zip')));
    const z = await shown(); console.log('zip:', z); check('a .zip: its subtitle loaded and shown', /Zip (one|two)/.test(z));
    const names = await (async () => { await p.click('.kt-top button[aria-label="Subtitles"]'); await p.waitForSelector('.sheet .dest-row'); const n = await p.$$eval('.sheet .dest-row .name', (e) => e.map((x) => x.textContent)); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove())); return n; })();
    check('a .zip: every subtitle in it a track, no Mac junk', names.includes('Show - 01.srt') && names.includes('Show - 02.srt') && !names.some((x) => /^\._/.test(x)));
    await pick('x.srt.gz', gz); check('a .gz: unpacked and shown', /Gzipped line/.test(await shown()));
    await p.evaluate((text) => { const dt = new DataTransfer(); dt.items.add(new File([text], 'dropped.srt')); const root = document.querySelector('.kt-player'); root.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); root.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, srt('Dropped line'));
    await p.click('.kt-top button[aria-label="Subtitles"]'); await p.click('.sheet button.kt-subadd[data-act="find"]'); await p.waitForSelector('.sheet .pcx-sp-sform', { timeout: 5000 }).catch(() => undefined); // (S5: the search inside the Subtitles menu)
    await p.fill('.sheet .pcx-pop-search-in', 'Some show').catch(() => undefined); await p.click('.sheet .pcx-sp-sform button[type="submit"]').catch(() => undefined); await p.waitForTimeout(400);
    check('search without subtitle sites: says so', /subtitle/i.test(await p.$eval('.sheet .pcx-sp-line', (e) => e.textContent).catch(() => '')));
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    await p.waitForTimeout(500); check('a subtitle dropped on the player: shown', /Dropped line/.test(await shown()));
  }
  {
    // The main subtitle font: a font file added from the subtitle style, chosen at once, the plain lines drawn in it.
    { await seek(2); await p.waitForTimeout(300); const f0 = await p.$eval('.kt-subs .kt-cue', (c) => getComputedStyle(c).fontFamily).catch(() => ''); check('with no font chosen, Arabic letters in Uthman Taha Naskh (Latin in the regular font)', /KT Uthman/.test(f0) && /KT Uthman.*(Inter|system-ui|sans)/.test(f0), f0); }
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    await p.click('.kt-top button[aria-label="Subtitles"]'); await p.click('.sheet .kt-subtab[data-tab="type"]'); await p.click('.sheet .sub-font-btn'); await p.waitForSelector('.sheet .sub-font-row'); // (the font: in the subtitles' settings, behind the sheet's gear)
    check('the font sheet: the system font first, chosen', await p.$eval('.sheet .sub-font-row', (e) => e.classList.contains('on')));
    await p.setInputFiles('.sheet input[type=file]', path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf')); await p.waitForTimeout(800);
    const fam = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player.prefs') || localStorage.getItem('kt.playerPrefs') || '{}').subFont ?? null);
    const css = await p.evaluate(() => getComputedStyle(document.querySelector('.kt-player')).getPropertyValue('--sub-font'));
    check('a font file added from the player becomes the subtitle font', /Caladea/.test(css), { fam, css });
    check('…loaded into the page', await p.evaluate(() => document.fonts.check('16px "Caladea"') && [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Caladea' && f.status === 'loaded')));
    check('…listed and chosen in the sheet', await p.$$eval('.sheet .sub-font-row', (rs) => rs.some((r) => r.classList.contains('on') && /Caladea/.test(r.textContent))));
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    const ff = await (async () => { await seek(2); await p.waitForTimeout(400); return p.$eval('.kt-subs .kt-cue', (c) => getComputedStyle(c).fontFamily).catch(() => ''); })();
    check('the plain lines drawn in it', /Caladea/.test(ff), ff);
  }
  {
    // The buttons where the reader wants them: Tools → Layout opens the live editor (a phone); the screenshot put in
    // the top right region, then Cancel puts it back.
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    await p.evaluate(() => document.querySelector('.kt-bottom button[aria-label="Tools"]').click()); await p.waitForSelector('.kt-tool-grid');
    await p.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => /Layout|layout/.test(b.textContent))?.click()); await p.waitForSelector('.kt-led');
    await p.click('.kt-bottom [data-lbtn="shot"]'); await p.evaluate(() => [...document.querySelectorAll('.kt-led-acts .btn')].find((b) => /Move to region/.test(b.textContent)).click()); await p.waitForSelector('.sheet .dest-row');
    await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row')].find((r) => /Top right/.test(r.textContent)).querySelector('input').click());
    await p.waitForTimeout(300);
    check('a tool put on the top bar from the layout', await p.$eval('.kt-top', (e) => !!e.querySelector('[aria-label="Screenshot"]')));
    await p.click('.kt-led-cancel'); await p.waitForTimeout(200);
    check('…and back where it was after Cancel', await p.$eval('.kt-top', (e) => !e.querySelector('[aria-label="Screenshot"]')) && !(await p.$('.kt-led')));
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  }
  {
    // Subtitles from the voice: the sound taken out by ffmpeg, sent to Whisper (stubbed), the lines on the video's clock.
    await p.evaluate(() => { window.__ffOn = true; document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()); });
    await p.click('.kt-top button[aria-label="Subtitles"]'); await p.click('.sheet button.kt-subadd[data-act="voice"]'); // (the subtitles sheet's «Voice»)
    await p.waitForSelector('.sheet input[type=password]'); await p.fill('.sheet input[type=password]', 'gsk_test'); await p.dispatchEvent('.sheet input[type=password]', 'change');
    await p.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => /Make subtitles/.test(b.textContent))?.click());
    await p.waitForFunction(() => /Lines heard/.test(document.querySelector('.sheet')?.textContent || ''), null, { timeout: 30000 }).catch(() => undefined);
    const calls = await p.evaluate(() => window.__voice ?? []);
    check('the sound sent to Whisper (Groq, the key, its model, the audio as bytes)', calls.length === 1 && /api\.groq\.com\/openai\/v1\/audio\/transcriptions/.test(calls[0].url) && calls[0].auth === 'Bearer gsk_test' && calls[0].model === 'whisper-large-v3-turbo' && calls[0].b64 && calls[0].bytes > 1000);
    check('the lines heard, empty ones left out', /Lines heard: 2/.test(await p.$eval('.sheet', (e) => e.textContent)));
    check('saved as ASS or SRT', !!(await p.$('.sheet button:has-text("Save as ASS")')) && !!(await p.$('.sheet button:has-text("Save as SRT")')));
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    await seek(6.5); await p.waitForTimeout(500);
    const seen = []; for (const at of [1.5, 2.5, 5.2, 5.6, 6, 6.5, 7]) { await seek(at); await p.waitForTimeout(350); seen.push(at + ':' + await p.$eval('.kt-subs', (e) => e.textContent)); } console.log('voice seen', JSON.stringify(seen));
    check('shown on the video at their time (the delay set earlier kept)', seen.some((x) => /Heard one/.test(x)) && seen.some((x) => /Heard two/.test(x)));
    // Your own machine: a local server, no key, the model picked from the list by what it needs.
    await p.evaluate(() => { window.__voice = []; document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()); });
    await p.click('.kt-top button[aria-label="Subtitles"]'); await p.click('.sheet button.kt-subadd[data-act="voice"]'); // (the subtitles sheet's «Voice»)
    await p.waitForSelector('.voice-model'); await p.selectOption('.sheet select >> nth=0', 'local'); await p.waitForTimeout(150);
    const listed = await p.$$eval('.voice-model', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ')));
    check('each local model with what it needs', listed.length === 6 && listed.some((x) => /faster-whisper-medium/.test(x) && /needs ~5 GB of memory/.test(x) && /1\.5 GB/.test(x)));
    await p.locator('.voice-model', { hasText: 'faster-whisper-medium' }).click(); await p.fill('.sheet input[type=password]', ''); await p.dispatchEvent('.sheet input[type=password]', 'change');
    await p.screenshot({ path: process.env.SHOT_VOICE || '/dev/null' }).catch(() => undefined);
    await p.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => /Make subtitles/.test(b.textContent))?.click());
    await p.waitForFunction(() => (window.__voice ?? []).length > 0, null, { timeout: 30000 }).catch(() => undefined);
    const lc = await p.evaluate(() => window.__voice ?? []);
    check('sent to the local server with the model chosen, no key', lc.length === 1 && lc[0].url === 'http://127.0.0.1:8000/v1/audio/transcriptions' && !lc[0].auth && lc[0].model === 'Systran/faster-whisper-medium');
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
    await p.evaluate(() => { window.__ffOn = false; });
  }
  check('no page errors', !errors.length); if (errors.length) console.log('page errors:', errors.slice(0, 5));
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
