// Playback recovery (src/player/recovery.ts, recoverHost.ts, failScreen.ts; streamGuard.ts's final failure handed
// on), with fake servers and made-up clips only (ffmpeg). The rules with a clock of the test's own: the start fails
// after 20 s with no progress, 30 s with no first frame, or an auto-picked source's own start-up time; ready with no
// picture → playback asked for at 12 s, failed 12 s later unless paused; time in the background not counted; a
// torrent still coming never capped; mid-stream an error or 20 s of stall → retried at the last good place twice,
// counted afresh after 5 s of steady playback, then failed; the chain's order (the other engine once on Android, the
// next source, a computer's conversion, the outside mpv, the failure screen); the details text (secrets in the
// address masked). In a browser: a stream that stalls mid-way on a computer is retried with a quiet toast and plays
// on from where it stopped; on a phone (the mpv fake) an error mid-way reopens mpv at the last good place, twice,
// then the other engine; a source that never sends anything ends on the failure screen within the time (never an
// endless spinner), and one that answers 404 at once — the screen lists what was tried, offers Retry, the outside
// player, Copy details (copied), is in the UI language (en, ar), and put away it leaves the player (a failed start
// can always be left); the auto-picked sources fall back in order (silent → 404 → a broken container → the good one)
// and Back during a start stops it there.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
// (Screenshots only with --shots <dir>.)
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLY = process.argv.slice(2).filter((a, i, all) => !a.startsWith('-') && all[i - 1] !== '--shots');
const run = (part) => !ONLY.length || ONLY.includes(part);

(async () => {
  // ---- the rules, with the test's own clock
  const out = await esb.build({ entryPoints: [path.join(SRC, 'player/recovery.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
  const M = (() => { const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; })();
  const { Recovery, nextStep, REC } = M;
  ok('numbers: stall 20 s, first frame cap 30 s, ready-without-picture 12 s, 2 retries, steady 5 s', REC.stallMs === 20000 && REC.capMs === 30000 && REC.firstFrameMs === 12000 && REC.retries === 2 && REC.stableMs === 5000);
  const clock = () => { let n = 1000; return { now: () => n, go: (ms) => { n += ms; } }; };
  // (Runs a sampler once a second for `secs`: the first step returned and when.)
  const drive = (R, c, secs, sample) => { for (let i = 1; i <= secs; i++) { c.go(1000); const s = R.tick(typeof sample === 'function' ? sample(i) : sample); if (s) return { at: i, s }; } return null; };
  const idle = { pos: 0, buffered: 0, readyState: 0, paused: false, waiting: false, hidden: false };
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); const r = drive(R, c, 60, idle); ok('start, nothing at all: failed at 20 s (no progress)', r && r.at === 20 && r.s.do === 'fail' && r.s.fail.kind === 'stall' && r.s.fail.startup, r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); const r = drive(R, c, 60, (i) => ({ ...idle, buffered: i * 0.1, readyState: 1 })); ok('start, data trickling but no picture: failed at 30 s (the cap)', r && r.at === 30 && r.s.fail.kind === 'cap', r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true, startupMs: 15000 }); const r = drive(R, c, 60, (i) => ({ ...idle, buffered: i })); ok('an auto-picked source: its own start-up time (15 s)', r && r.at === 15 && r.s.fail.kind === 'startup', r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); const r = drive(R, c, 90, (i) => ({ ...idle, hidden: i <= 40 })); ok('time in the background not counted (failed 20 s after coming back)', r && r.at === 60, r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true, torrent: true }); const r = drive(R, c, 120, idle); ok('a torrent still coming: never capped', r === null, r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false }); const r1 = drive(R, c, 30, { ...idle, readyState: 4 }); const r2 = drive(R, c, 30, { ...idle, readyState: 4 });
    ok('ready (seen at 1 s), playing, no picture: playback asked for 12 s later, failed 12 s after that', r1 && r1.at === 13 && r1.s.do === 'kick' && r2 && r2.at === 12 && r2.s.fail.kind === 'frame', [r1, r2]); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); const r1 = drive(R, c, 30, { ...idle, readyState: 4, paused: true }); const r2 = drive(R, c, 120, { ...idle, readyState: 4, paused: true });
    ok('ready but paused at the start: asked for once, then left to the play button (no failure)', r1 && r1.s.do === 'kick' && r2 === null, [r1, r2]); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false }); ok('a local file: no cap', drive(R, c, 60, idle) === null); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); R.frame(); drive(R, c, 3, (i) => ({ pos: 40 + i, buffered: 60, readyState: 4, paused: false, waiting: false, hidden: false }));
    const s1 = R.error('net'); const s2 = R.error('net'); const s3 = R.error('net');
    ok('mid-stream errors: retried at the last good place (43 s), twice, then failed', s1.do === 'retry' && s1.at === 43 && s1.n === 1 && s2.n === 2 && s3.do === 'fail' && !s3.fail.startup, [s1, s2, s3]); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); R.frame(); drive(R, c, 2, (i) => ({ pos: 10 + i, buffered: 30, readyState: 4, paused: false, waiting: false, hidden: false }));
    R.error('x'); drive(R, c, 6, (i) => ({ pos: 12 + i, buffered: 30, readyState: 4, paused: false, waiting: false, hidden: false }));
    ok('the retries counted afresh after 5 s of steady playback', R.retries === 0 && R.error('y').n === 1); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); R.frame(); drive(R, c, 3, (i) => ({ pos: 5 + i, buffered: 9, readyState: 4, paused: false, waiting: false, hidden: false }));
    const r = drive(R, c, 40, { pos: 8, buffered: 9, readyState: 2, paused: false, waiting: true, hidden: false }); ok('mid-stream stall: 20 s waiting → retried at the last good place', r && r.at === 20 && r.s.do === 'retry' && r.s.at === 8, r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true }); R.frame(); const r = drive(R, c, 60, { pos: 8, buffered: 9, readyState: 4, paused: true, waiting: false, hidden: false }); ok('paused by the viewer: never a stall', r === null); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true, guarded: true }); R.frame(); const r = drive(R, c, 60, { pos: 8, buffered: 9, readyState: 2, paused: false, waiting: true, hidden: false }); ok('a web-view stream: its mid-stream stalls are the guard\'s', r === null); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: true, retriesUsed: 2, startAt: 50 }); R.frame(); const s = R.error('again'); ok('a player reopened by a retry carries the count (third error → failed)', s.do === 'fail'); }
  // (Another player's auto-retry: a black screen and a load that never moves, five times at most.)
  ok('numbers: black screen 6 s, stuck on load 18 s, those asked again 5 times at most', REC.blackMs === 6000 && REC.stuckMs === 18000 && REC.autoMax === 5);
  { const c = clock(); const R = new Recovery({ now: c.now, network: false }); R.frame(); const play = (i) => ({ pos: i, buffered: i + 5, readyState: 4, paused: false, waiting: false, hidden: false, w: 0, h: 0, dur: 100 });
    const r = drive(R, c, 20, play); ok('black screen: playing with no picture size for 6 s → asked again at the last good place', r && r.at === 7 && r.s.do === 'retry' && r.s.why === 'black' && r.s.n === 1 && r.s.of === 5 && r.s.at > 0, r);
    const n = []; for (let k = 0; k < 8; k++) { const x = drive(R, c, 10, play); if (x) n.push(x.s.n); } ok('black screen: five times at most, then left (no endless loop)', JSON.stringify(n) === '[2,3,4,5]', n); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false }); R.frame(); const r = drive(R, c, 30, (i) => ({ pos: i, buffered: i + 5, readyState: 4, paused: false, waiting: false, hidden: false, w: i < 3 ? 0 : 640, h: i < 3 ? 0 : 360, dur: 100 }));
    ok('black screen: a picture that comes within the wait → nothing', r === null, r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false }); R.frame(); const r = drive(R, c, 30, { pos: 5, buffered: 9, readyState: 4, paused: true, waiting: false, hidden: false, w: 0, h: 0, dur: 100 });
    ok('black screen: paused → never', r === null, r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false }); R.frame(); const r = drive(R, c, 30, (i) => ({ pos: i, buffered: i + 5, readyState: 4, paused: false, waiting: false, hidden: false }));
    ok('black screen: no picture size given (mpv, a sound file) → never', r === null, r); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false, startAt: 12 }); const r = drive(R, c, 40, { ...idle, dur: 0 });
    ok('stuck on load: no length and nothing played for 18 s → asked again from where it opened', r && r.at === 18 && r.s.do === 'retry' && r.s.why === 'stuck' && r.s.at === 12 && r.s.of === 5, r);
    const r2 = drive(R, c, 40, { ...idle, dur: 0 }); ok('stuck on load: again 18 s later', r2 && r2.at === 18 && r2.s.n === 2, r2); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false, torrent: true }); ok('stuck on load: a torrent still coming → never', drive(R, c, 60, { ...idle, dur: 0 }) === null); }
  { const c = clock(); const R = new Recovery({ now: c.now, network: false }); ok('stuck on load: the length known → never', drive(R, c, 60, { ...idle, readyState: 1, dur: 1420 }) === null); }
  const base = { platform: 'android', engine: 'mpv', switched: false, switchOn: true, mpvHere: true, canFallback: true, codecError: false, canConvert: false, converted: false, extMpv: false, extOn: true, extTried: false };
  ok('chain: Android → the other engine first', nextStep(base) === 'engine');
  ok('chain: switched once already → the next source', nextStep({ ...base, switched: true }) === 'source');
  ok('chain: switching off → the next source', nextStep({ ...base, switchOn: false }) === 'source');
  ok('chain: the web view with no mpv here → the next source', nextStep({ ...base, engine: 'web', mpvHere: false }) === 'source');
  ok('chain: no source left → the failure screen', nextStep({ ...base, switched: true, canFallback: false }) === 'final');
  const pc = { ...base, platform: 'desktop', engine: 'web', mpvHere: false, canFallback: false };
  ok('chain (computer): a picture it cannot decode → the conversion', nextStep({ ...pc, codecError: true, canConvert: true }) === 'convert');
  ok('chain (computer): then the outside mpv when one is found', nextStep({ ...pc, codecError: true, canConvert: true, converted: true, extMpv: true }) === 'external' && nextStep({ ...pc, extMpv: true }) === 'external');
  ok('chain (computer): no mpv found, or turned off, or tried → the failure screen', nextStep(pc) === 'final' && nextStep({ ...pc, extMpv: true, extOn: false }) === 'final' && nextStep({ ...pc, extMpv: true, extTried: true }) === 'final');
  ok('chain (computer): mpv inside the window never switches to the web view (the outside mpv, else the failure screen); the web view never switches to mpv by itself', nextStep({ ...pc, engine: 'mpv' }) === 'final' && nextStep({ ...pc, engine: 'mpv', extMpv: true }) === 'external' && nextStep({ ...pc, engine: 'mpv', switchOn: false }) === 'final' && nextStep({ ...pc, mpvHere: true }) === 'final');
  ok('chain (computer): the next source before the conversion', nextStep({ ...pc, canFallback: true, codecError: true, canConvert: true }) === 'source');
  M.noteTried('k', { what: 'start', label: 'Played with mpv', why: 'x' }); M.noteTried('k', { what: 'engine', label: 'Switched' });
  const det = M.detailsText({ name: 'Ep 1', url: 'https://cdn.test/v.mkv?token=SECRET&q=1', engine: 'mpv', why: 'HTTP 404', tried: M.triedFor('k'), at: 12.34 });
  ok('details: name, engine, error, place, what was tried; a token in the address masked', /name: Ep 1/.test(det) && /error: HTTP 404/.test(det) && /position: 12\.3 s/.test(det) && /1\. start: Played with mpv \(x\)/.test(det) && /2\. engine: Switched/.test(det) && !/SECRET/.test(det) && /q=1/.test(det), det);
  M.forgetTried('k'); ok('the journal forgotten when the viewer leaves', M.triedFor('k').length === 0);

  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-playrecover-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '24', '-c:v', 'libvpx', '-b:v', '300k', '-g', '25', '-c:a', 'libopus', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped the browser part'); end(); return; }
  fs.writeFileSync(path.join(MEDIA, 'broken.webm'), Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86]), require('node:crypto').randomBytes(200000)]));
  const CLIP = fs.readFileSync(path.join(MEDIA, 'clip.webm'));
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
  const hits = []; const held = new Set(); let stallOnce = true;
  const sendFile = (req, res, buf, type) => { const size = buf.length; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); if (range) { const a = Number(range[1]); const b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*' }); res.end(buf.subarray(a, b + 1)); return; } res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); res.end(buf); };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p.startsWith('/media/')) {
      hits.push(req.url); const what = p.slice(7);
      // silent: the head, then nothing until the reader leaves. 404: at once. broken: bytes that are no video.
      // stall: the first request sends 40 % and then holds on; later ones are served whole.
      if (what === 'silent.webm') { res.writeHead(200, { 'content-type': 'video/webm', 'content-length': CLIP.length, 'access-control-allow-origin': '*' }); held.add(res); req.on('close', () => held.delete(res)); return; }
      if (what === 'gone.webm') { res.writeHead(404, { 'access-control-allow-origin': '*' }); res.end(); return; }
      if (what === 'broken.webm') { sendFile(req, res, fs.readFileSync(path.join(MEDIA, 'broken.webm')), 'video/webm'); return; }
      if (what === 'stall.webm' && stallOnce) { stallOnce = false; const a = Number((/bytes=(\d+)-/.exec(req.headers.range || '') || [0, 0])[1]); res.writeHead(a ? 206 : 200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': CLIP.length - a, ...(a ? { 'content-range': `bytes ${a}-${CLIP.length - 1}/${CLIP.length}` } : {}), 'access-control-allow-origin': '*' }); res.write(CLIP.subarray(a, Math.floor(CLIP.length * 0.4))); held.add(res); req.on('close', () => held.delete(res)); return; }
      sendFile(req, res, CLIP, 'video/webm'); return;
    }
    const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const page = async (kind, lang, extra = {}) => {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }, colorScheme: 'dark', permissions: ['clipboard-read', 'clipboard-write'] }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript(([k, l, ex]) => {
      window.__calls = [];
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {} }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else {
        const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
        const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
        const plugin = new Proxy({ addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; }, list: async () => ({ tasks: ex.task ? [task] : [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
          mpvAvailable: async () => ({ available: !!ex.mpv }), mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); }, mpvSet: async () => undefined, mpvCommand: async () => undefined, mpvClose: async () => { window.__calls.push(['close']); },
          localUrl: async () => ({ url: 'http://127.0.0.1:9/nothing.mkv' }) },
        { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never' })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', ...(ex.settings || {}) })); }
    }, [kind, lang, extra]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    return { p, ctx };
  };
  // (Sent again while the app is still starting and has not opened the player yet.)
  const playUrl = async (p, url, o = {}) => { for (let i = 0; i < 5; i++) { await p.evaluate(([u, oo]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Test clip', ...oo } })), [url, o]); if (await p.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false)) return; } };
  const toastsSeen = async (p, ms, re) => { const end2 = Date.now() + ms; while (Date.now() < end2) { const t = await p.$$eval('.toast', (es) => es.map((e) => e.textContent)); if (t.some((x) => re.test(x))) return t; await sleep(200); } return null; };

  if (run('stall')) {
    // A computer: a file the web view plays from a server that stops sending mid-way.
    const { p, ctx } = await page('pc', 'en');
    await playUrl(p, `${BASE}/media/stall.webm`, { path: '/films/stall.webm' }); await p.waitForSelector('.kt-player video.kt-video', { timeout: 10000 });
    const t0 = Date.now(); const toast = await toastsSeen(p, 45000, /trying again \(1 of 2\)/);
    ok('computer: a stall mid-way → «trying again (1 of 2)» within about 20 s of the stall', !!toast, toast);
    if (toast) { await sleep(300); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'P06-recovering-pc1280.png') }); }
    const lastGood = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
    const on = await p.waitForFunction((g) => { const v = document.querySelector('.kt-video'); return v && !v.paused && v.currentTime > Math.max(1, g) + 2; }, lastGood, { timeout: 20000 }).then(() => true, () => false);
    const after = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
    ok('…then it plays on from where it stopped (not from the start)', on && after > 4, { lastGood, after, s: (Date.now() - t0) / 1000 });
    ok('…asked again of the server', hits.filter((x) => x.startsWith('/media/stall.webm')).length >= 2, hits);
    await ctx.close();
  }
  if (run('mpv')) {
    // A phone, mpv: an error mid-way, twice → reopened at the last good place; the third → the other engine.
    const { p, ctx } = await page('phone', 'en', { mpv: true, task: true });
    await p.waitForSelector('.task-card', { timeout: 15000 }); await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 });
    const goTo = (at) => p.evaluate((a) => { const e = window.__emit; e('mpv', { prop: 'duration', value: 120 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: a }); }, at);
    await goTo(40); await sleep(2500); await goTo(41); await sleep(1200);
    await p.evaluate(() => window.__emit('mpv', { error: 'stream ended unexpectedly' }));
    const t1 = await toastsSeen(p, 4000, /trying again \(1 of 2\)/); ok('phone (mpv): an error mid-way → «trying again (1 of 2)»', !!t1, t1);
    if (t1) { await sleep(300); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'P06-recovering-phone412.png') }); }
    await sleep(800); let opens = (await p.evaluate(() => window.__calls)).filter((x) => x[0] === 'open');
    ok('…mpv opened again at the last good place', opens.length === 2 && Number(opens[1][2].start) >= 40, opens.map((x) => x[2].start));
    await goTo(42); await sleep(1500); await p.evaluate(() => window.__emit('mpv', { error: 'again' })); await sleep(1200);
    opens = (await p.evaluate(() => window.__calls)).filter((x) => x[0] === 'open'); ok('…a second time', opens.length === 3, opens.length);
    await goTo(42); await sleep(1500); await p.evaluate(() => window.__emit('mpv', { error: 'and again' }));
    const t3 = await toastsSeen(p, 4000, /switched to Browser's player/); await sleep(800);
    ok('…the third: the other engine (the web view), with a toast', !!t3 && !!(await p.$('.kt-player video.kt-video')) && !(await p.$('.kt-mpv-video')), t3);
    await ctx.close();
  }
  if (run('final')) {
    // A source that never sends anything: the failure screen within the time — never an endless spinner.
    const { p, ctx } = await page('pc', 'en'); const t0 = Date.now();
    await playUrl(p, `${BASE}/media/silent.webm`); await p.waitForSelector('.kt-player', { timeout: 10000 });
    const shown = await p.waitForSelector('.sheet .kt-fail', { timeout: 50000 }).then(() => true, () => false); const secs = (Date.now() - t0) / 1000;
    ok(`silent source: the failure screen came (${Math.round(secs)} s; at most ~35 s)`, shown && secs <= 40, secs);
    ok('…no spinner left behind it', !(await p.$('.kt-centre.busy')));
    await ctx.close();
    for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
      const { p: q, ctx: c2 } = await page(kind, lang); const before = await q.evaluate(() => location.hash);
      const n0 = hits.filter((x) => x.startsWith('/media/gone.webm')).length;
      await playUrl(q, `${BASE}/media/gone.webm?token=SECRET`); await q.waitForSelector('.sheet .kt-fail', { timeout: 20000 }).catch(() => undefined);
      const s = await q.$eval('.sheet', (e) => ({ text: e.innerText, buttons: [...e.querySelectorAll('.ext-error-actions button')].map((b) => b.textContent.trim()), tried: e.querySelectorAll('.kt-fail-tried li').length })).catch(() => null);
      const tag = `${kind} ${lang}`;
      ok(`${tag}: a source that answers 404 → the failure screen`, !!s, s);
      if (!s) { await c2.close(); continue; }
      const ar = lang === 'ar';
      ok(`${tag}: in the UI language`, ar ? /[؀-ۿ]/.test(s.text) && /تعذّر التشغيل/.test(s.text) : /Couldn't play this/.test(s.text), s.text);
      ok(`${tag}: what was tried, listed (with the count)`, s.tried >= 1 && (ar ? /العدد: \d/.test(s.text) : /What was tried \(\d\)/.test(s.text)), s);
      ok(`${tag}: Retry, the outside player, Copy details`, s.buttons.length === 3 && (ar ? s.buttons.join('|') === 'إعادة المحاولة|الفتح في مشغّل خارجي|نسخ التفاصيل' : s.buttons.join('|') === 'Try again|Open in external player|Copy details'), s.buttons);
      const bad = await q.$$eval('.sheet .ext-error-actions button', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { h: r.height, w: r.width, l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
      const minH = kind === 'pc' ? 40 : 48; const touching = bad.some((a, i) => bad.some((b, j) => j > i && !(a.r + 4 <= b.l || b.r + 4 <= a.l || a.b + 4 <= b.t || b.b + 4 <= a.t)));
      ok(`${tag}: buttons ≥ ${minH} px, none touching`, bad.every((x) => x.h >= minH) && !touching, bad);
      await sleep(800); if (SHOTS) await q.screenshot({ path: path.join(SHOTS, `P06-fail-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) });
      if (kind === 'pc' && lang === 'en') {
        await q.click('.sheet button:has-text("Copy details")'); await sleep(400);
        const clip = await q.evaluate(() => navigator.clipboard.readText()).catch(() => '');
        ok('Copy details: copied, the token masked', /engine: Browser's player/.test(clip) && /gone\.webm/.test(clip) && !/SECRET/.test(clip), clip);
        await q.click('.sheet button:has-text("Try again")'); await sleep(1500);
        ok('Try again: asked again', hits.filter((x) => x.startsWith('/media/gone.webm')).length > n0 + 1 && !!(await q.$('.kt-player')));
        await q.waitForSelector('.sheet .kt-fail', { timeout: 20000 }).catch(() => undefined);
      }
      // (Put away without a choice: the start failed, so the player is left — the page as it was.)
      await q.click('.sheet .sheet-close, .sheet button[aria-label="Close"], .sheet .sheet-head button').catch(async () => { await q.keyboard.press('Escape'); });
      const leftIt = await q.waitForSelector('.kt-player', { state: 'detached', timeout: 5000 }).then(() => true, () => false);
      ok(`${tag}: the screen put away → the player left, the page as it was`, leftIt && (await q.evaluate(() => location.hash)) === before, { leftIt });
      await c2.close();
    }
  }
  if (run('fallback')) await fallback(br, BASE, hits, errors);
  for (const r of held) { try { r.destroy(); } catch { /* gone */ } }
  await br.close(); web.close();
  ok('no page errors', errors.length === 0, errors);
  end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });

// Auto-picked sources fall back in order: silent (its start-up time), 404, a broken container, then the good one;
// Back during a start stops it there.
async function fallback(br, BASE, hits, errors) {
  const p = await br.newPage({ viewport: { width: 412, height: 860 } }); p.on('pageerror', (e) => errors.push(`fallback: ${e.message}`));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const STREAMS = [
    { name: 'A 1080p', title: 'Test Film 1080p silent', url: `${BASE}/media/silent.webm?s=a` },
    { name: 'B 1080p', title: 'Test Film 1080p gone', url: `${BASE}/media/gone.webm?s=b` },
    { name: 'C 1080p', title: 'Test Film 1080p broken', url: `${BASE}/media/broken.webm?s=c` },
    { name: 'D 1080p', title: 'Test Film 1080p good', url: `${BASE}/media/clip.webm?s=d` },
  ];
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    const repo = /\/main\/repo\/(.*)$/.exec(u.pathname); if (repo) { const f = path.join(REPO, repo[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: cors }) : r.fulfill({ status: 404, body: '', headers: cors }); }
    if (u.host === 'good.example.test') { if (u.pathname.endsWith('/manifest.json')) return r.fulfill({ headers: cors, json: { id: 'test.good', name: 'Good source', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } }); return r.fulfill({ headers: cors, json: { streams: STREAMS } }); }
    if (/\/meta\/movie\/tt0000777\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'movie', name: 'Test Film', genres: ['Drama'], year: '2001' } } });
    if (/\/stream\/movie\//.test(u.pathname)) return r.fulfill({ headers: cors, json: { streams: [] } });
    return r.fulfill({ status: 404, headers: cors, body: '' });
  });
  await p.addInitScript(() => { if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never' })); });
  await p.goto(`${BASE}/#/settings/addons`);
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); Object.assign(s, { addons: ['player', 'anime', 'tv'], playerWith: 'app', streamPick: { streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlayTimeoutSeconds: 1, streamAutoPlayFallbackOnFailure: true, streamAutoPlayFallbackMaxSources: 3, streamAutoPlayFallbackStartupTimeoutSeconds: 5 } }); localStorage.setItem('kt.settings', JSON.stringify(s)); });
  await p.goto(`${BASE}/#/settings/anime`); await p.reload(); await p.waitForSelector('.repo-add input'); await p.waitForTimeout(800);
  await p.fill('.repo-add input', 'https://good.example.test/manifest.json'); await p.waitForTimeout(200); await p.click('.repo-add button');
  await p.waitForFunction(() => document.body.innerText.includes('Good source'), null, { timeout: 20000 }); await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  const watch = async () => { await p.evaluate(() => { location.hash = '#/tv/movie/tt0000777'; }); await p.waitForSelector('.tv-movie', { timeout: 15000 }); await p.click('.tv-movie .btn.primary'); };
  // Back during the first start: stopped there.
  hits.length = 0; await watch();
  await p.waitForFunction(() => document.querySelector('.kt-player video.kt-video'), null, { timeout: 20000 }).catch(() => undefined); await sleep(1200);
  await p.click('.kt-player .kt-top button[data-icon="back"], .kt-player .kt-top button[aria-label="Back"]').catch(() => undefined);
  const gone = await p.waitForSelector('.kt-player', { state: 'detached', timeout: 5000 }).then(() => true, () => false); await sleep(7000);
  ok('Back during an auto-picked start: the player left, and no next source tried', gone && !hits.some((x) => /s=b/.test(x)) && !(await p.$('.kt-player')), hits);
  // The order.
  hits.length = 0; await watch();
  const played = await p.waitForFunction(() => { const v = document.querySelector('.kt-player video.kt-video'); return v && /s=d/.test(v.currentSrc || v.src) && v.currentTime > 0.5; }, null, { timeout: 60000 }).then(() => true, () => false);
  const order = hits.map((x) => (/s=([a-d])/.exec(x) || [])[1]).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);
  ok('fallback in order: silent → 404 → broken → the good one, which plays', played && order.join('') === 'abcd', { played, order });
  await p.close();
}
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
