// node tests/lanremote.cjs — the phone remote and «Play on another device» (src/remote/, desktop-tauri/src-tauri/src/
// remote.rs + remotelogic.rs, native/android KtLanRules + KtPlugin lanFind):
//  1. the shell's rules alone (`rustc --test remotelogic.rs`) and the phone's finder lines (tests/native/lan.sh), when
//     rustc / javac are here (KT_REQUIRE_NATIVE=1 makes them required);
//  2. the page's rules in node: a snapshot, every command checked and applied, a sent video cleaned, the pad's arrows;
//  3. the remote's own page — the very HTML the app hands the shell — on a phone, served by a local stand-in for
//     remote.rs (same routes, the key, 401 after «New code»): what plays, play/pause, seek, volume, the pad, typing;
//     Arabic mirrored with its transport left to right;
//  4. the app on a computer with a fake shell: Settings → Phone remote on (the page given to the shell, the code and
//     address shown), the phone's commands driving the player and the app (a view, a video sent, play/pause, seek,
//     stop), what plays pushed back, the pairing code shown while another device pairs;
//  5. the app on an Android phone: More → Play on another device finds the stand-in computer, pairs with its code
//     (a wrong one refused), sends the video at its place; Settings lists the paired device and forgets it.
// No real site: made-up titles, a local server, a made-up clip. Screenshots with KT_SHOTS=<dir>.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const { execFileSync } = require('node:child_process'); const esbuild = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.env.KT_SHOTS || '';
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const has = (cmd) => { try { execFileSync(cmd, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } };

/* ---------- 1. native rules ---------- */
{
  const need = process.env.KT_REQUIRE_NATIVE === '1';
  if (has('rustc')) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ktrl-'));
    try { execFileSync('rustc', ['--edition', '2021', '--test', path.join(__dirname, '..', 'desktop-tauri/src-tauri/src/remotelogic.rs'), '-o', path.join(d, 't')], { stdio: 'pipe' }); const out = execFileSync(path.join(d, 't'), { encoding: 'utf8' }); ok('remotelogic.rs: its tests pass', /test result: ok/.test(out), out.slice(-300)); }
    catch (e) { ok('remotelogic.rs: its tests pass', false, String(e.stdout || e.stderr || e.message)); } finally { fs.rmSync(d, { recursive: true, force: true }); }
  } else ok('rustc here (or not required)', !need);
  if (has('javac')) { try { const out = execFileSync('sh', [path.join(__dirname, 'native/lan.sh')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); ok('KtLanRules: the finder lines', /lan: ok/.test(out), out); } catch (e) { ok('KtLanRules: the finder lines', false, String(e.stdout || e.message)); } }
  else ok('javac here (or not required)', !need);
}

/* ---------- 2. the page's rules ---------- */
const load = (files) => { const src = path.join(__dirname, '..', 'src/remote'); const entry = files.map((m) => `export * from ${JSON.stringify(path.join(src, m))};`).join('\n'); const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return m.exports; };
const C = load(['commands', 'page']);
{
  const log = []; const H = { title: 'Made-up Show 03', detail: 'Made-up Show', paused: true, time: 30, duration: 1200, volume: 0.8, volMax: 2, muted: false, speed: 1, subsOn: true, hasList: true,
    toggle: () => log.push('toggle'), play: () => log.push('play'), pause: () => log.push('pause'), seekTo: (s) => log.push(['seek', s]), setVolume: (v) => log.push(['vol', v]), setMuted: (m) => log.push(['mute', m]), setSpeed: (v) => log.push(['speed', v]), key: (a) => log.push(['key', a]), close: () => log.push('close') };
  const s = C.snapshot(H, null, 5); ok('snapshot: what plays', !s.idle && s.title === 'Made-up Show 03' && s.pos === 30 && s.dur === 1200 && !s.playing && s.volMax === 2 && s.subs && s.list && s.at === 5, s);
  ok('snapshot: nothing plays', C.snapshot(null, { value: 'ab', placeholder: 'Search' }).idle === true && C.snapshot(null, null).text === null);
  ok('snapshot: a length not known yet', C.snapshot({ ...H, duration: NaN, time: 12 }, null).dur === 0);
  const r = (c) => { log.length = 0; return [C.applyCommand(H, c), log.slice()]; };
  ok('toggle', JSON.stringify(r({ action: 'togglePlayback' })) === '["done",["toggle"]]');
  ok('seek held to the length', JSON.stringify(r({ action: 'seek', positionSec: 5000 })) === '["done",[["seek",1200]]]');
  ok('seek: bad values refused', r({ action: 'seek', positionSec: -1 })[0] === 'bad' && r({ action: 'seek', positionSec: 'x' })[0] === 'bad' && r({ action: 'seek', positionSec: Infinity })[0] === 'bad');
  ok('seekBy from here, not before 0', JSON.stringify(r({ action: 'seekBy', deltaSec: -100 })) === '["done",[["seek",0]]]' && r({ action: 'seekBy', deltaSec: 99999 })[0] === 'bad');
  ok('volume held to the player\'s top', JSON.stringify(r({ action: 'setVolume', volume: 9 })) === '["done",[["vol",2]]]');
  ok('volume up unmutes', JSON.stringify((() => { log.length = 0; C.applyCommand({ ...H, muted: true }, { action: 'setVolume', volume: 0.5 }); return log; })()) === '[["vol",0.5],["mute",false]]');
  ok('speed within 0.25–4', r({ action: 'setSpeed', speed: 1.5 })[0] === 'done' && r({ action: 'setSpeed', speed: 16 })[0] === 'bad');
  ok('mute must be a boolean', r({ action: 'setMuted', muted: 'yes' })[0] === 'bad' && r({ action: 'setMuted', muted: true })[0] === 'done');
  ok('next / prev / subtitles by the player\'s own keys', JSON.stringify([r({ action: 'nextEpisode' })[1], r({ action: 'prevEpisode' })[1], r({ action: 'toggleSubtitles' })[1]]) === '[[["key","next"]],[["key","prev"]],[["key","toggleSubs"]]]');
  ok('stop closes', JSON.stringify(r({ action: 'stop' })[1]) === '["close"]');
  ok('the host\'s own actions', ['nav', 'setText', 'submitText', 'openSearch', 'openView', 'open', 'ping'].every((a) => C.applyCommand(H, { action: a }) === 'host'));
  ok('nothing plays: idle; an unknown action: bad', C.applyCommand(null, { action: 'play' }) === 'idle' && C.applyCommand(H, { action: 'eval' }) === 'bad' && C.applyCommand(H, {}) === 'bad');
  const o = C.cleanOpen({ url: 'https://media.example.invalid/v/Made%20Up%2003.mkv?x=1', at: 61.5, from: 'Den PC', headers: { Referer: 'https://media.example.invalid/', Cookie: 'a=b', 'X-Kt-Key': 'k', 'Bad Header': 'x', 'X-Ok': 'a\r\nb' }, meta: { title: 'Made Up', episode: 3, imdbId: 'javascript:x', anilistId: 'no' } });
  ok('a sent video: its name from the address, unsafe headers dropped', o && o.name === 'Made Up 03.mkv' && o.at === 61.5 && o.from === 'Den PC' && JSON.stringify(o.headers) === '{"Referer":"https://media.example.invalid/"}' && JSON.stringify(o.meta) === '{"title":"Made Up","episode":3}', o);
  ok('a sent video: only http(s)', C.cleanOpen({ url: 'file:///etc/passwd' }) === null && C.cleanOpen({ url: 'javascript:alert(1)' }) === null && C.cleanOpen({ url: 'http://' }) === null && C.cleanOpen({}) === null);
  ok('hosts on this network only', C.hostOk('192.168.1.20') && C.hostOk('10.0.0.2') && C.hostOk('172.20.1.1') && C.hostOk('127.0.0.1') && C.hostOk('169.254.3.4') && !C.hostOk('8.8.8.8') && !C.hostOk('172.32.0.1') && !C.hostOk('example.com') && !C.hostOk('192.168.1.256'));
  ok('only this device\'s videos stay here', C.localOnly('', '/d/a.mkv') && C.localOnly('http://127.0.0.1:9/s') && C.localOnly('stream:/x') && C.localOnly('blob:x') && !C.localOnly('https://media.example.invalid/a.m3u8'));
  const boxes = [{ x: 0, y: 0, w: 100, h: 40 }, { x: 120, y: 0, w: 100, h: 40 }, { x: 0, y: 60, w: 100, h: 40 }, { x: 240, y: 70, w: 100, h: 40 }];
  ok('the pad: nearest that way', C.nearest(boxes[0], boxes, 'right') === 1 && C.nearest(boxes[0], boxes, 'down') === 2 && C.nearest(boxes[1], boxes, 'left') === 0 && C.nearest(boxes[0], boxes, 'up') === -1 && C.nearest(null, boxes, 'down') === 0 && C.nearest(boxes[2], boxes, 'right') === 3);
  const html = C.remotePage({ lang: 'en', rtl: false, name: 'Den <PC>', text: Object.fromEntries(['title', 'idle', 'offline', 'badKey', 'play', 'pause', 'back10', 'fwd10', 'prev', 'next', 'mute', 'volume', 'subs', 'speed', 'stop', 'browse', 'up', 'down', 'left', 'right', 'ok', 'back', 'search', 'type', 'typeHint', 'enter', 'noBox', 'anime', 'tv', 'downloads', 'videos', 'seek'].map((k) => [k, k === 'idle' ? '</script><b>' : k])) });
  ok('the page: names escaped, nothing loaded from elsewhere', html.includes('Den &#60;PC&#62;') && (html.match(/<\/script>/g) || []).length === 1 && !/\bsrc=|href=|@import|url\(/.test(html) && !html.includes('</script><b>'), html.slice(0, 200));
}

/* ---------- the stand-in for remote.rs (and for another device's) ---------- */
function standIn() {
  const st = { key: 'a1'.repeat(24), page: '<!doctype html><title>none</title>', state: '{"idle":true}', cmds: [], code: null, tries: 0, begins: [] };
  const json = (res, code, v) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Kt-Key' }); res.end(JSON.stringify(v)); };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); let body = ''; req.on('data', (d) => { body += d; });
    req.on('end', () => {
      if (req.method === 'OPTIONS') return json(res, 204, {});
      if (u.pathname === '/clip.webm') {
        // (With ranges, as a real host: the player seeks in it.)
        const f = path.join(__dirname, 'fixtures/clip-320x180.webm'); const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        const h = { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
        if (!m) { res.writeHead(200, { ...h, 'Content-Length': size }); return fs.createReadStream(f).pipe(res); }
        const a = Number(m[1]); const z = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        res.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${z}/${size}`, 'Content-Length': z - a + 1 }); return fs.createReadStream(f, { start: a, end: z }).pipe(res);
      }
      const key = (u.searchParams.get('k') || req.headers['x-kt-key'] || '').toLowerCase(); const keyed = key === st.key;
      if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/remote')) { if (!keyed) return json(res, 401, { error: 'key' }); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(st.page); }
      if (req.method === 'GET' && u.pathname === '/api/state') { if (!keyed) return json(res, 401, { error: 'key' }); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(st.state); }
      if (req.method === 'POST' && u.pathname === '/api/cmd') { if (!keyed) return json(res, 401, { error: 'key' }); let v; try { v = JSON.parse(body); } catch { return json(res, 400, { error: 'json' }); } st.cmds.push(v); return json(res, 200, { ok: true }); }
      if (req.method === 'POST' && u.pathname === '/api/pair') {
        const v = JSON.parse(body || '{}');
        if (v.step === 'begin') { st.begins.push(v.peer); st.code = '123456'; st.tries = 0; return json(res, 200, { ok: true, secs: 120 }); }
        if (v.step === 'code') { if (!st.code) return json(res, 200, { ok: false, code: 'expired' }); if (v.code === st.code) { st.code = null; return json(res, 200, { ok: true, key: st.key, id: 'ab12cd34ef56ab78', name: 'Den PC' }); } return json(res, 200, { ok: false, code: ++st.tries >= 5 ? 'locked' : 'wrong' }); }
      }
      json(res, 404, {});
    });
  });
  return { st, srv };
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const app = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(res); });
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name) }); };

(async () => {
  const { st, srv } = standIn(); srv.listen(0); app.listen(0); await new Promise((r) => setTimeout(r, 50));
  const SP = srv.address().port; const AP = app.address().port; const SB = `http://127.0.0.1:${SP}`;
  const br = await chromium.launch(); const errors = [];
  const watch = (p, tag) => p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
  try {
    /* ---------- 4. the computer ---------- */
    const pc = await br.newContext({ viewport: { width: 1258, height: 820 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark' }); await pc.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    const p = await pc.newPage(); watch(p, 'pc');
    await p.addInitScript(({ SB, SP }) => {
      if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'anime', 'tv'], playerWith: 'app', playerEngine: 'web', theme: 'dark' }));
      window.__calls = []; window.__pushes = [];
      const own = { platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, mpvAvailable: async () => false,
        remote: async (o) => { window.__calls.push(o); if (o.on === false) return { on: false, url: null }; return { on: true, port: SP, url: `${SB}/?k=${'a1'.repeat(24)}`, phone: false }; },
        remotePush: async (o) => { window.__pushes.push(o.state); },
        onRemote: (cb) => { window.__rc = cb; return () => { window.__rc = null; }; }, onRemotePair: (cb) => { window.__rp = cb; return () => {}; },
        lanIdentity: async () => ({ id: '0011223344556677', name: 'Study PC', plat: 'windows', ver: '0.27.5' }), lanFind: async () => [] };
      window.kurokawaTools = new Proxy(own, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
    }, { SB, SP });
    await p.goto(`http://127.0.0.1:${AP}/#/settings/lan`); await p.waitForSelector('#lan .remote-switch'); await p.waitForTimeout(300);
    ok('pc: the card is in Controls & devices, off by default', (await p.isVisible('#lan')) && !(await p.isChecked('#lan .remote-switch input')) && !(await p.$('#lan .qr-box')));
    ok('pc: a switch, not a check box', (await p.getAttribute('#lan .remote-switch input', 'role')) === 'switch');
    await p.click('#lan .remote-switch'); await p.waitForSelector('#lan .qr-box svg'); await p.waitForTimeout(200);
    const given = await p.evaluate(() => window.__calls.filter((c) => c.on === true).pop());
    ok('pc: turned on, the shell given the page in English', given && /<html lang="en" dir="ltr">/.test(given.page) && given.page.includes('Browse on the computer') && given.page.includes('Study PC'), given && given.page.slice(0, 120));
    ok('pc: the address and the code shown, the choice kept', (await p.textContent('#lan .kt-url code')).includes(`?k=${'a1'.repeat(24)}`) && JSON.parse(await p.evaluate(() => localStorage.getItem('kt.settings'))).remote?.on === true);
    st.page = given.page;
    await shot(p, 'pc-settings-remote-en.png');
    // (The phone's commands: a view, a video sent from another device, play/pause, seek, what plays pushed back, stop.)
    await p.evaluate(() => window.__rc({ action: 'openView', view: 'anime' })); await p.waitForTimeout(300);
    ok('pc: a view opened from the phone', /#\/anime/.test(await p.evaluate(() => location.hash)));
    await p.evaluate((u) => window.__rc({ action: 'open', url: u, name: 'Made-up Clip 07', at: 1, from: 'Pocket Phone' }), `${SB}/clip.webm`);
    await p.waitForSelector('.kt-player video'); await p.waitForFunction(() => { const v = document.querySelector('.kt-player video'); return v && v.readyState >= 1; }, null, { timeout: 15000 }).catch(() => {});
    ok('pc: a sent video opened, told who sent it', (await p.textContent('body')).includes('Pocket Phone sent a video'));
    await p.waitForTimeout(1400);
    let snap = await p.evaluate(() => JSON.parse(window.__pushes[window.__pushes.length - 1] || '{}'));
    ok('pc: what plays pushed to the shell', snap.idle === false && snap.title === 'Made-up Clip 07' && snap.dur > 0, snap);
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = true; v.pause(); }); await p.evaluate(() => window.__rc({ action: 'togglePlayback' })); await p.waitForTimeout(400);
    ok('pc: play/pause from the phone', await p.evaluate(() => !document.querySelector('.kt-player video').paused));
    const half = await p.evaluate(() => (document.querySelector('.kt-player video').duration || 2) / 2);
    await p.evaluate(() => window.__rc({ action: 'pause' })); await p.evaluate((x) => window.__rc({ action: 'seek', positionSec: x }), half); await p.waitForTimeout(300);
    ok('pc: seek from the phone', Math.abs((await p.evaluate(() => document.querySelector('.kt-player video').currentTime)) - half) < 0.3, half);
    await p.evaluate(() => window.__rc({ action: 'setSpeed', speed: 1.5 })); await p.waitForTimeout(200);
    ok('pc: speed from the phone', (await p.evaluate(() => document.querySelector('.kt-player video').playbackRate)) === 1.5);
    await p.evaluate(() => window.__rc({ action: 'setSpeed', speed: 99 })); await p.waitForTimeout(100);
    ok('pc: a speed out of reason ignored', (await p.evaluate(() => document.querySelector('.kt-player video').playbackRate)) === 1.5);
    await p.evaluate(() => window.__rc({ action: 'stop' })); await p.waitForTimeout(700);
    ok('pc: stop closes the player', !(await p.$('.kt-player:not(.kt-start)')));
    await p.waitForTimeout(1200); snap = await p.evaluate(() => JSON.parse(window.__pushes[window.__pushes.length - 1] || '{}'));
    ok('pc: nothing plays then', snap.idle === true, snap);
    // (Typing from the phone into the box in focus: search.)
    await p.evaluate(() => window.__rc({ action: 'openSearch' })); await p.waitForTimeout(700);
    await p.evaluate(() => window.__rc({ action: 'setText', value: 'made up' })); await p.waitForTimeout(150);
    ok('pc: search opened and typed into from the phone', /#\/search/.test(await p.evaluate(() => location.hash)) && (await p.evaluate(() => document.activeElement && document.activeElement.value)) === 'made up');
    await p.waitForTimeout(1100); snap = await p.evaluate(() => JSON.parse(window.__pushes[window.__pushes.length - 1] || '{}'));
    ok('pc: the box in focus told to the phone', snap.text && snap.text.value === 'made up', snap.text);
    // (Another device pairs: the code shown here, gone when done.)
    await p.evaluate(() => window.__rp({ code: '482913', peer: 'Pocket Phone', secs: 120 })); await p.waitForSelector('.lan-code');
    ok('pc: the pairing code shown, in two groups, with who asks', (await p.textContent('.lan-code')).trim() === '482 913' && (await p.textContent('.sheet')).includes('Type this code on Pocket Phone'));
    await shot(p, 'pc-pair-code-en.png');
    await p.evaluate(() => window.__rp({ done: true, ok: true })); await p.waitForTimeout(500);
    ok('pc: the code closes once paired', !(await p.isVisible('.lan-code').catch(() => false)));
    await p.goto(`http://127.0.0.1:${AP}/#/settings/lan`); await p.waitForSelector('#lan .remote-switch'); await p.waitForTimeout(300);
    await p.click('#lan .remote-switch'); await p.waitForTimeout(400);
    ok('pc: turned off', (await p.evaluate(() => window.__calls.some((c) => c.on === false))) && !(await p.$('#lan .qr-box')) && JSON.parse(await p.evaluate(() => localStorage.getItem('kt.settings'))).remote?.on === false);
    // (Arabic: the page handed to the shell mirrored, its transport left to right.)
    await p.evaluate(() => localStorage.setItem('kr.lang', 'ar')); await p.goto(`http://127.0.0.1:${AP}/#/settings/lan`); await p.reload(); await p.waitForSelector('#lan .remote-switch'); await p.click('#lan .remote-switch'); await p.waitForSelector('#lan .qr-box svg'); await p.waitForTimeout(300);
    const givenAr = await p.evaluate(() => window.__calls.filter((c) => c.on === true).pop());
    ok('pc: Arabic page, right to left', givenAr && /<html lang="ar" dir="rtl">/.test(givenAr.page) && givenAr.page.includes('التصفّح على الحاسوب'), givenAr && givenAr.page.slice(0, 200) + ' | ' + (await p.evaluate(() => localStorage.getItem('kr.lang') + document.documentElement.lang)));
    await shot(p, 'pc-settings-remote-ar.png');
    await p.close();

    /* ---------- 3. the remote's page on a phone ---------- */
    const ph = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    const q = await ph.newPage(); watch(q, 'remote');
    await q.goto(`${SB}/?k=${st.key}`); await q.waitForTimeout(600);
    ok('remote: idle at first', (await q.textContent('#t')) === 'Nothing is playing on the computer' && (await q.evaluate(() => document.body.classList.contains('idle'))));
    st.state = JSON.stringify({ proto: 1, idle: false, title: 'Made-up Show 03', detail: 'Made-up Show', pos: 754, dur: 1440, playing: true, volume: 0.8, volMax: 2, muted: false, speed: 1, subs: true, list: true, text: null, at: Date.now() });
    await q.waitForFunction(() => document.querySelector('#t').textContent === 'Made-up Show 03', null, { timeout: 4000 }).catch(() => {});
    ok('remote: what plays', (await q.textContent('#t')) === 'Made-up Show 03' && (await q.textContent('#pos')) === '12:34' && (await q.textContent('#dur')) === '24:00' && (await q.getAttribute('#pp', 'aria-label')) === 'Pause');
    const sizes = await q.$$eval('button', (b) => b.filter((x) => x.offsetParent).map((x) => { const r = x.getBoundingClientRect(); return [x.id || x.textContent, Math.round(r.width), Math.round(r.height)]; }));
    ok('remote: every button at least 48 px', sizes.every(([, w, hh]) => w >= 48 && hh >= 48), sizes.filter(([, w, hh]) => w < 48 || hh < 48));
    const colours = await q.evaluate(() => { const bad = []; for (const el of document.querySelectorAll('*')) { const cs = getComputedStyle(el); for (const c of [cs.color, cs.backgroundColor, cs.accentColor]) { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c || ''); if (!m) continue; const [r, g, b] = m.slice(1).map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) continue; let hh = 0; if (mx === r) hh = ((g - b) / (mx - mn)) * 60; else if (mx === g) hh = (2 + (b - r) / (mx - mn)) * 60; else hh = (4 + (r - g) / (mx - mn)) * 60; if (hh < 0) hh += 360; if (hh >= 20 && hh <= 65) bad.push(c); } } return bad; });
    ok('remote: no yellow, amber or orange', !colours.length, colours.slice(0, 4));
    await shot(q, 'remote-phone-playing-en.png');
    st.cmds.length = 0;
    await q.click('#pp'); await q.click('#f10'); await q.click('#b10'); await q.click('#next'); await q.click('#subs'); await q.click('#n-up'); await q.click('#n-ok'); await q.click('#n-back'); await q.click('[data-view="tv"]');
    await q.$eval('#seek', (e) => { e.value = '100'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
    await q.$eval('#vol', (e) => { e.value = '1.5'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
    await q.selectOption('#speed', '1.25'); await q.fill('#tx', 'made up'); await q.press('#tx', 'Enter'); await q.waitForTimeout(500);
    const acts = st.cmds.map((c) => c.action + (c.key ? ':' + c.key : '') + (c.deltaSec ? ':' + c.deltaSec : '') + (c.view ? ':' + c.view : '') + (c.positionSec !== undefined ? ':' + c.positionSec : '') + (c.volume !== undefined ? ':' + c.volume : '') + (c.speed ? ':' + c.speed : '') + (c.action === 'submitText' ? ':' + c.value : ''));
    const want = ['togglePlayback', 'seekBy:10', 'seekBy:-10', 'nextEpisode', 'toggleSubtitles', 'nav:up', 'nav:select', 'nav:back', 'openView:tv', 'seek:100', 'setVolume:1.5', 'setSpeed:1.25', 'submitText:made up'];
    ok('remote: each control sends its command', want.every((w) => acts.includes(w)), acts);
    ok('remote: the transport left to right', (await q.$eval('.transport', (e) => getComputedStyle(e).direction)) === 'ltr');
    // (Arabic: mirrored, the transport and the seek bar left to right, digits Arabic-Indic.)
    const pageAr = givenAr.page; st.page = pageAr; await q.goto(`${SB}/?k=${st.key}`); await q.waitForTimeout(800);
    ok('remote ar: mirrored, transport left to right', (await q.evaluate(() => document.documentElement.dir)) === 'rtl' && (await q.$eval('.transport', (e) => getComputedStyle(e).direction)) === 'ltr' && (await q.$eval('#seek', (e) => getComputedStyle(e).direction)) === 'ltr');
    await shot(q, 'remote-phone-playing-ar.png');
    st.page = given.page; await q.goto(`${SB}/?k=${st.key}`); await q.waitForTimeout(500);
    st.key = 'b2'.repeat(24); await q.waitForTimeout(1500);
    ok('remote: a new code on the computer — said plainly', (await q.textContent('#note')).includes('This code no longer works'));
    st.key = 'a1'.repeat(24); st.state = '{"idle":true}';
    await q.goto(`${SB}/?k=${st.key}`); await q.waitForTimeout(700); await shot(q, 'remote-phone-idle-en.png');
    await ph.close();

    /* ---------- 5. an Android phone: Play on another device ---------- */
    const ac = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true, colorScheme: 'dark' }); await ac.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    // (A web stream at an address of its own — one at 127.0.0.1 would be this phone's own, which cannot be sent.)
    const MEDIA = 'http://media.example.invalid/v/clip.webm'; await ac.route(MEDIA, (r) => r.continue({ url: `${SB}/clip.webm` }));
    const a = await ac.newPage(); watch(a, 'android');
    await a.addInitScript(({ SP }) => {
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerEngine: 'web', theme: 'dark' }));
      const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }),
        lanIdentity: async () => ({ id: '8899aabbccddeeff', name: 'Pocket Phone', plat: 'android', ver: '0.27.5' }),
        lanFind: async () => ({ peers: [{ id: 'ab12cd34ef56ab78', name: 'Den PC', plat: 'windows', ver: '0.27.5', host: '127.0.0.1', port: SP }] }),
        httpRequest: async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); return { status: r.status, url: r.url, headers: {}, body: await r.text() }; } };
      const App = { addListener: () => ({ remove() {} }), minimizeApp: () => {}, exitApp: () => {} };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App }, PluginHeaders: [] };
    }, { SP });
    await a.goto(`http://127.0.0.1:${AP}/#/`); await a.waitForTimeout(800);
    await a.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Made-up Clip 07' } })), MEDIA);
    await a.waitForSelector('.kt-player video'); await a.waitForTimeout(800);
    await a.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = true; v.currentTime = Math.min(2, (v.duration || 4) / 2); });
    const more = await a.$('.kt-player button[data-icon="more"], .kt-player [aria-label="More"]');
    ok('android: the player has its More button', !!more);
    if (more) { await more.click({ force: true }); }
    await a.waitForSelector('.sheet .dest-row:has-text("Play on another device")', { timeout: 5000 }).catch(() => {});
    ok('android: More → Play on another device', !!(await a.$('.sheet .dest-row:has-text("Play on another device")')));
    await a.click('.sheet .dest-row:has-text("Play on another device")'); await a.waitForSelector('.lan-row[data-peer="ab12cd34ef56ab78"]', { timeout: 6000 }).catch(() => {});
    ok('android: the computer found, not paired yet', (await a.textContent('.lan-row[data-peer="ab12cd34ef56ab78"]')).includes('Den PC') && (await a.textContent('.lan-row[data-peer="ab12cd34ef56ab78"]')).includes('Tap to pair'));
    await shot(a, 'android-playon-found-en.png');
    await a.click('.lan-row[data-peer="ab12cd34ef56ab78"]'); await a.waitForSelector('.lan-code-in');
    ok('android: pairing asked of the computer, with this phone\'s name', st.begins.includes('Pocket Phone'));
    await a.fill('.lan-code-in', '000000'); await a.click('.lan-pair .btn.primary'); await a.waitForTimeout(400);
    ok('android: a wrong code refused', (await a.textContent('.lan-pair')).includes('Wrong code'));
    await shot(a, 'android-playon-pair-en.png');
    st.cmds.length = 0; await a.fill('.lan-code-in', '123 456'); await a.click('.lan-pair .btn.primary'); await a.waitForTimeout(900);
    const sent = st.cmds.find((c) => c.action === 'open');
    ok('android: paired, the video sent at its place', sent && sent.url === MEDIA && sent.name === 'Made-up Clip 07' && sent.at > 0 && sent.from === 'Pocket Phone', sent);
    ok('android: this one paused, told where it plays', (await a.evaluate(() => document.querySelector('.kt-player video')?.paused)) && (await a.textContent('body')).includes('Playing on Den PC'));
    const kept = await a.evaluate(() => JSON.parse(localStorage.getItem('kt.lanPeers') || '[]'));
    ok('android: the pairing kept', kept.length === 1 && kept[0].id === 'ab12cd34ef56ab78' && kept[0].key === st.key);
    // (A second send goes at once; after «New code» on the computer the pairing is let go.)
    st.cmds.length = 0; await a.click('.kt-player button[data-icon="more"], .kt-player [aria-label="More"]', { force: true }).catch(() => {});
    await a.click('.sheet .dest-row:has-text("Play on another device")').catch(() => {}); await a.waitForSelector('.lan-row[data-peer="ab12cd34ef56ab78"]', { timeout: 6000 }).catch(() => {});
    await a.click('.lan-row[data-peer="ab12cd34ef56ab78"]').catch(() => {}); await a.waitForTimeout(700);
    ok('android: paired: sent with no code asked', st.cmds.some((c) => c.action === 'open'));
    await a.evaluate(() => { document.querySelectorAll('.sheet').forEach((s) => s.remove()); document.querySelector('.kt-player')?.dispatchEvent(new CustomEvent('kt-close')); });
    await a.goto(`http://127.0.0.1:${AP}/#/settings/lan`); await a.waitForTimeout(900);
    if (!(await a.isVisible('#lan .lan-paired'))) { await a.click('[data-sec="lan"]').catch(() => {}); await a.waitForTimeout(500); }
    const lanTxt = await a.evaluate(() => ({ hash: location.hash, lan: document.querySelector('#lan')?.innerText ?? null, vis: !!document.querySelector('#lan')?.offsetParent, peers: localStorage.getItem('kt.lanPeers') }));
    ok('android settings: no phone remote switch (a computer\'s), the paired computer listed', !(await a.$('#lan .remote-switch')) && (lanTxt.lan || '').includes('Den PC'), lanTxt);
    await shot(a, 'android-settings-paired-en.png');
    await a.click('#lan .lan-paired button', { timeout: 5000 }).catch(() => {}); await a.waitForTimeout(200);
    ok('android settings: forgotten', (await a.isVisible('#lan .lan-none')) && (await a.evaluate(() => JSON.parse(localStorage.getItem('kt.lanPeers') || '[]').length)) === 0);
    await ac.close();
  } finally { await br.close(); srv.close(); app.close(); }
  ok('no page errors', !errors.length, errors);
  console.log(fails ? `lanremote: ${fails} failed` : 'lanremote: ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
