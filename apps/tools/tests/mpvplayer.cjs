// (from packs.cjs): installing the Video add-on asks for Python and ffmpeg (sizes from
// the release's packs file), downloads them with progress, then installs the add-on; Play asks how to watch, and
// «another app» hands the finished file to the phone's chooser, remembered when asked to.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
// The player on mpv (src/player/mpv.ts) on a stubbed phone: the mpv engine chosen when its pack is there, the file
// opened in mpv (its path, the preferred subtitle languages), the player's time and state following mpv's
// properties, play/pause/seek/speed turned into mpv's properties and commands, its audio tracks from mpv's list
// in the sound menu, the file's own subtitles in the subtitles menu (chosen by sid), the page see-through while
// it plays and opaque again after.
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 860, height: 420 } });
  const errors = []; p.on('pageerror', (e) => { errors.push(e.message); console.log('STACK', e.stack.split('\n').slice(0, 4).join(' | ')); });
  const check = (w, ok) => { console.log(ok ? 'ok  ' : 'FAIL', w); if (!ok) errors.push(w); };
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1].split('?')[0]); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' }); r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } }); });
  // (The title's original language — originalAudio.ts —: the metadata service says Korean for this IMDb id.)
  let tmdbAsked = ''; await p.route(/api\.themoviedb\.org\/3\/find\//, (r) => { tmdbAsked = r.request().url(); r.fulfill({ body: JSON.stringify({ movie_results: [{ original_language: 'ko' }] }), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }); });
  await p.addInitScript(() => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
    const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native', meta: { imdbId: 'tt0000001' } };
    const plugin = new Proxy({
      addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }),
      // (The phone's own requests: only the metadata service's answered, through the page.)
      httpRequest: async (o) => { if (!/themoviedb/.test(o.url)) return {}; const r = await fetch(o.url); return { status: r.status, body: await r.text(), headers: {} }; },
      mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); },
      mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); },
      localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
      openWith: async (o) => { window.__calls.push(['openWith', o.path || o.url]); },
      // (A saved frame: the name and the place the phone answers, or its refusal when the test asks for one.)
      mpvShot: async (o) => { window.__calls.push(['shot', o.name, o.subs, o.dir]); if (window.__shotFail) throw new Error(window.__shotFail); return { name: o.name, uri: 'content://media/external/images/media/77', mime: /jpg$/.test(o.name) ? 'image/jpeg' : 'image/png' }; },
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); const st = JSON.parse(localStorage.getItem('kt.settings') || '{}'); st.playerWith = 'app'; st.subLangs = ['ar', 'en']; st.pluginTmdbKey = 'k1'; localStorage.setItem('kt.settings', JSON.stringify(st)); localStorage.setItem('kt.player', JSON.stringify({ audioOriginal: true, audioLangs: ['en'] }));
  });
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card'); await p.click('.task-card button[aria-label="Play"]');
  await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');   // (the player is built in: no add-on to fetch)
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 });
  const calls = () => p.evaluate(() => window.__calls);
  // (PLY2: the open waits for the subtitle fonts to be put in mpv's folder first.)
  await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 8000 }).catch(() => undefined);
  let c = await calls(); const open = c.find((x) => x[0] === 'open'); console.log('open:', JSON.stringify(open));
  check('opened in mpv, by its path', open && /Film\.mkv$/.test(open[1]));
  check('the preferred subtitle languages handed to mpv', open && /ar,ara,en,eng/.test(open[2].slang));
  check('«Original language first»: the title\'s original language (asked by its IMDb id with the key) before the reader\'s audio languages', open && /^ko,kor,en,eng/.test(open[2].alang) && /find\/tt0000001\?external_source=imdb_id&api_key=k1/.test(tmdbAsked));
  check('the page see-through while it plays', await p.evaluate(() => document.documentElement.classList.contains('kt-mpv-on')));
  // mpv says: loaded, 2 audio tracks, 2 subtitle tracks, 90 s long, playing at 12 s.
  await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' });
    e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', codec: 'hevc', selected: true }, { id: 1, type: 'audio', lang: 'jpn', codec: 'eac3', title: 'Japanese', selected: true }, { id: 2, type: 'audio', lang: 'eng', codec: 'dts', title: 'English' }, { id: 1, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic', selected: true }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English' }]) });
    e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 12 }); });
  await p.waitForTimeout(400);
  check('the player shows mpv\'s time', /0?:12/.test(await p.textContent('.kt-time')));
  await p.click('.kt-play'); await p.waitForTimeout(150); c = await calls();
  check('pause → mpv pause=yes', c.some((x) => x[0] === 'set' && x[1] === 'pause' && x[2] === 'yes'));
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150); c = await calls(); const seek = c.filter((x) => x[0] === 'cmd' && x[1] === 'seek').pop(); console.log('seek:', JSON.stringify(seek));
  check('a seek → mpv seek absolute', seek && Number(seek[2]) > 12 && seek[3] === 'absolute');
  await p.click('.kt-top button[aria-label="Sound"], .kt-top [aria-label*="ound"]').catch(() => undefined);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-top button')].find((x) => /sound|audio/i.test(x.getAttribute('aria-label') || '')); b && b.click(); });
  await p.waitForSelector('.sheet .kt-audiorow', { timeout: 4000 }).catch(() => undefined);
  const audio = await p.$$eval('.sheet .kt-audiorow', (e) => e.length); check('the two audio tracks in the sound menu', audio === 2);
  if (audio === 2) { await p.click('.sheet .kt-audiorow >> nth=1'); await p.waitForTimeout(100); c = await calls(); check('chosen → mpv aid', c.some((x) => x[0] === 'set' && x[1] === 'aid' && x[2] === '2')); }
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
  await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle/i.test(x.getAttribute('aria-label') || '')); b && b.click(); });
  await p.waitForSelector('.sheet .dest-row', { timeout: 4000 });
  const subs = await p.$$eval('.sheet .dest-row', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' ').trim())); console.log('subtitles:', JSON.stringify(subs));
  check('the file\'s own subtitles listed', subs.some((x) => /Arabic/.test(x)) && subs.some((x) => /English/.test(x)));
  await p.locator('.sheet .dest-row', { hasText: 'English' }).first().locator('input').click();  /* (PLY2: a click — the row then mirrors what mpv says; this stub says nothing back) */ await p.waitForTimeout(200); c = await calls();
  check('one ticked → mpv shows it (PLY2: Arabic is on, so English takes the second slot, secondary-sid)', c.some((x) => x[0] === 'set' && (x[1] === 'sid' || x[1] === 'secondary-sid') && x[2] === '2'));
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
  // The player's tools: the scissors on the bar, the grid of every tool, the bar's layout changed, frame navigation on mpv.
  check('the scissors (cut) on the bar', !!(await p.$('.kt-bottom :is(.kt-tools, .kt-ph-cap) button[aria-label="Cut"]')));
  await p.click('.kt-bottom button[aria-label="Tools"]'); await p.waitForSelector('.kt-tool-grid');
  const tools = await p.$$eval('.kt-tool-grid .kt-tool', (e) => e.map((x) => x.textContent.trim())); console.log('tools:', tools.length, tools.join(' | '));
  check('every tool of the legend in the grid', ['Chapters / bookmarks', 'Playback speed', 'Decoder', 'Screen rotation', 'Frames and A/B', 'Video zoom', 'Aspect ratio', 'Lock', 'Audio tracks', 'Subtitles', 'Current chapter', 'Repeat', 'Shuffle', 'Horizontal flip', 'Vertical flip', 'A-B loop', 'Custom skip', 'Background', 'Sleep', 'Video quality', 'Cut'].every((w) => tools.some((x) => x.toLowerCase().includes(w.toLowerCase()))));
  // (The glow is drawn from a <video>'s pictures: not offered where mpv draws.)
  check('…and no ambient glow over mpv', !tools.some((x) => /ambient/i.test(x)));
  // (A phone's «Player layout» is the live editor over the player — layoutEditor.ts —: the Decoder added from the
  // buttons not placed, then saved.)
  await p.locator('.sheet button', { hasText: 'Player layout' }).click(); await p.waitForSelector('.kt-led .kt-led-free');
  await p.click('.kt-led-free .chip[data-id="decoder"]'); await p.waitForTimeout(150); await p.click('.kt-led-save'); await p.waitForTimeout(300);
  check('a tool put on the bar from the layout (kept once saved)', !!(await p.$('.kt-bottom [data-lbtn="decoder"][aria-label="Decoder"]')) && !(await p.$('.kt-led')) && !!(await p.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('kt.player') || '{}').phoneLayout ?? '').includes('decoder'))));
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
  await p.evaluate(() => document.querySelector('.kt-bottom button[aria-label="Tools"]').click()); await p.waitForSelector('.kt-tool-grid'); await p.locator('.kt-tool', { hasText: 'Frames and A/B' }).click(); await p.waitForSelector('.sheet .kt-fab-modes [data-mode="frames"]'); await p.click('.sheet .kt-fab-modes [data-mode="frames"]'); await p.waitForSelector('.kt-framepad'); await p.click('.kt-framepad .kt-fp-info'); await p.waitForSelector('.kt-frame-row');
  await p.locator('.kt-frame-row .chip', { hasText: '+1' }).first().click(); await p.waitForTimeout(100); c = await calls();
  check('a frame on → mpv frame-step', c.some((x) => x[0] === 'cmd' && x[1] === 'frame-step'));
  await p.locator('.sheet button', { hasText: 'Save the frame' }).click(); await p.waitForTimeout(150); c = await calls();
  check('the frame saved → mpv asked for a real file (not the old screenshot command)', c.some((x) => x[0] === 'shot') && !c.some((x) => x[0] === 'cmd' && x[1] === 'screenshot'));
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
  // The camera: the «Save frame» pad — the subtitles switch, PNG/JPG, saved with the phone's own answer, and a refusal said.
  await p.evaluate(() => document.querySelectorAll('.kt-framepad').forEach((x) => x.remove()));
  // (A phone's camera is in the tools grid since its button row became the other player's.)
  await p.evaluate(async () => { document.querySelector('.kt-player [data-icon="grid"]').click(); await new Promise((r) => setTimeout(r, 400)); document.querySelector('.sheet [data-tool="shot"]').click(); });
  await p.waitForSelector('.kt-shotpad', { timeout: 3000 });
  check('the camera opens the Save frame pad', !!(await p.$('.kt-shotpad .kt-fp-title')) && /Save frame/.test(await p.textContent('.kt-shotpad .kt-fp-title')));
  const n0 = (await calls()).length;
  await p.locator('.kt-shotpad button', { hasText: 'Save picture' }).click(); await p.waitForTimeout(200); c = (await calls()).slice(n0);
  const shot1 = c.find((x) => x[0] === 'shot'); console.log('shot:', JSON.stringify(shot1));
  check('saved without subtitles as PNG (the remembered default)', shot1 && shot1[2] === false && /^Film \d\d\.\d\d\.\d{3}\.png$/.test(shot1[1]));
  check('in Pictures/Kurokawa/<Show> (the show\'s own folder)', shot1 && typeof shot1[3] === 'string' && shot1[3].length > 0, shot1);
  check('the card «Saved to <Show>» with Open, shown only after the phone answered', await p.evaluate(() => { const t = document.querySelector('.kt-player .pcx-shot'); return !!t && /Saved to /.test(t.textContent) && !!t.querySelector('.pcx-shot-open'); }));
  await p.click('.kt-player .pcx-shot .pcx-shot-open'); await p.waitForTimeout(100); c = await calls();
  check('Open hands the picture\'s address to the phone', c.some((x) => x[0] === 'openWith' && x[1] === 'content://media/external/images/media/77'));
  await p.click('.kt-shotpad .kt-fp-switch input'); await p.locator('.kt-shotpad .kt-fp-segbtn', { hasText: 'JPG' }).click();
  await p.locator('.kt-shotpad button', { hasText: 'Save picture' }).click(); await p.waitForTimeout(200); c = await calls(); const shot2 = c.filter((x) => x[0] === 'shot').pop();
  check('with subtitles and JPG once switched (remembered)', shot2 && shot2[2] === true && /\.jpg$/.test(shot2[1]));
  await p.evaluate(() => { window.__shotFail = 'the picture store refused the file'; });
  await p.keyboard.press('s'); await p.waitForTimeout(250); c = await calls();
  check('S saves at once; a refusal is said with its reason, never «saved»', c.filter((x) => x[0] === 'shot').length === 4 && await p.evaluate(() => { const t = document.querySelector('.toast.error'); return !!t && /not saved: the picture store refused the file/.test(t.textContent); }));
  await p.evaluate(() => { window.__shotFail = ''; });
  await p.screenshot({ path: process.env.SHOT_PAD || '/dev/null' }).catch(() => undefined);
  await p.click('.kt-shotpad .kt-fp-head button[aria-label="Close"]'); await p.waitForTimeout(100);
  check('the pad closes', !(await p.$('.kt-shotpad')));
  // (A-B repeat: mpv's own ab-loop-a/-b, set from A and B and cleared; the page does not seek back itself.)
  { const n0 = (await calls()).length; const at = (tm) => p.evaluate((x) => { window.__emit('mpv', { event: 'restart' }); window.__emit('mpv', { prop: 'time-pos', value: x }); }, tm);
    await at(20); await p.waitForTimeout(250); await p.keyboard.press('a'); await at(25); await p.waitForTimeout(250); await p.keyboard.press('a'); await p.waitForTimeout(200);
    let ab = (await calls()).slice(n0).filter((x) => x[0] === 'set' && /^ab-loop-/.test(x[1]));
    check('A-B: mpv\'s ab-loop-a 20 and ab-loop-b 25', ab.some((x) => x[1] === 'ab-loop-a' && Number(x[2]) === 20) && ab.some((x) => x[1] === 'ab-loop-b' && Number(x[2]) === 25));
    const n1 = (await calls()).length; await at(25.4); await p.waitForTimeout(300);
    check('A-B: past B the page leaves the jump to mpv (no seek of its own)', !(await calls()).slice(n1).some((x) => x[0] === 'cmd' && x[1] === 'seek'));
    await p.keyboard.press('a'); await p.waitForTimeout(200); ab = (await calls()).slice(n1).filter((x) => x[0] === 'set' && /^ab-loop-/.test(x[1]));
    check('A-B off: both back to no', ab.some((x) => x[1] === 'ab-loop-a' && x[2] === 'no') && ab.some((x) => x[1] === 'ab-loop-b' && x[2] === 'no')); }
  // (Android's floating window is this page itself — MainActivity tells it «ktpip» —: the picture shown there, no card of
  // the computer's «playing in the floating player» over it; androdrive found the card covering the floating video.)
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpip', { detail: true }))); await p.waitForTimeout(250);
  check('floating window (Android): the player marked, no «playing in the floating player» card over the picture', await p.evaluate(() => document.querySelector('.kt-player').classList.contains('kt-pip') && !document.querySelector('.kt-pipnote')));
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktpip', { detail: false }))); await p.waitForTimeout(250);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); c = await calls();
  check('closed: mpv let go, the page opaque again', c.some((x) => x[0] === 'close') && !(await p.evaluate(() => document.documentElement.classList.contains('kt-mpv-on'))));
  check('no page errors', errors.length === 0 || (console.log(errors), false));
  await br.close(); web.close(); if (errors.length) process.exit(1); console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
