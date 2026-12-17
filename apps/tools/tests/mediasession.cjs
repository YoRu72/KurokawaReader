// The system's media controls (src/player/mediaSession.ts, player.ts): what they are told — the show and episode as
// the title, the cover —, the actions handed over (play, pause, stop, seek back/forward, a place, the next episode
// only when there is one; previous only with a list) and that each works; the position given at once after a jump
// and as it plays; all taken back when the player closes; nothing at all with Settings' «Media keys» off. (A
// keyboard's media keys reach the player through these same handlers.) On Android the same, told to the phone's own
// media session (nativeSession.ts) and its buttons run back through those handlers. Shots only with --shots <dir>.
// KR_REAL_VIDEO=<file> (local only): the position and length told while a real episode plays.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const REAL = process.env.KR_REAL_VIDEO || '';
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }

(async () => {
  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-mediasession-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-f', 'lavfi', '-i', 'sine=frequency=440', '-map', '0:v', '-map', '1:a', '-t', '60', '-c:v', 'libvpx', '-b:v', '60k', '-g', '5', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped the browser part'); end(); return; }
  const MIME = { '.mkv': 'video/x-matroska', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : REAL && p === '/real/episode.mkv' ? REAL : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const page = async (kind, lang, o = {}) => {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { const u = new URL(r.request().url()); const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (/\/meta\/series\/tt0000777\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: 'tt0000777', imdb_id: 'tt0000777', type: 'series', name: 'Test Show', videos: [1, 2, 3].map((e) => ({ id: `tt0000777:1:${e}`, season: 1, episode: e, name: `Part ${e}`, released: `2020-01-0${e}T00:00:00.000Z` })) } } });
      return r.fulfill({ status: 404, body: '', headers: cors }); });
    await p.addInitScript(([k, l, ex]) => {
      // (How many audio graphs the page made; none at all when asked.)
      // (What the player hands the system's media controls, recorded.)
      window.__ms = { h: {}, pos: [] }; const MS = window.MediaSession && MediaSession.prototype;
      if (MS) { const sah = MS.setActionHandler; MS.setActionHandler = function (a, f) { window.__ms.h[a] = f; try { sah.call(this, a, f); } catch { /* unsupported */ } }; const sps = MS.setPositionState; MS.setPositionState = function (s) { window.__ms.pos.push(s ?? null); try { sps.call(this, s); } catch { /* unsupported */ } }; }
      window.__acs = 0; const AC = window.AudioContext;
      if (ex.noAudio) { window.AudioContext = undefined; window.webkitAudioContext = undefined; } else window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__acs++; } };
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); const http = async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); return { status: r.status, url: o.url, headers: {}, body: await r.text() }; }; window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, http }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else { window.__nat = { calls: [], fire: null, removed: false }; const plugin = new Proxy({ addListener: (ev, fn) => { if (ev === 'mediaAction') window.__nat.fire = fn; return { remove: () => { if (ev === 'mediaAction') window.__nat.removed = true; } }; }, mediaSession: async (o) => { window.__nat.calls.push(o); }, list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) }); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30, ...(ex.prefs || {}) })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', playerPauseOverlay: false, ...(ex.settings || {}) })); if (ex.queue) localStorage.setItem('kt.queue', JSON.stringify(ex.queue)); }
    }, [kind, lang, o]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    return { p, ctx };
  };
  const META = { imdbId: 'tt0000777', season: 1, episode: 1, title: 'Test Show' };
  const play = async (p, url = `${BASE}/media/clip.webm`) => {
    for (let i = 0; i < 5; i++) { await p.evaluate(([u, m]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Test Show · S01E01', meta: m } })), [url, META]); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 15000 }).catch(() => undefined);
  };

  const ms = (p) => p.evaluate(() => { const m = navigator.mediaSession.metadata; return { meta: m ? { title: m.title, artist: m.artist, album: m.album, art: [...m.artwork].map((a) => a.src) } : null, acts: Object.entries(window.__ms.h).filter(([, f]) => !!f).map(([a]) => a).sort(), pos: window.__ms.pos[window.__ms.pos.length - 1], state: navigator.mediaSession.playbackState }; });
  const act = (p, a, d = {}) => p.evaluate(([a, d]) => window.__ms.h[a]?.({ action: a, ...d }), [a, d]);
  const vt = (p) => p.evaluate(() => { const v = document.querySelector('.kt-video'); return v ? { t: v.currentTime, paused: v.paused } : null; });
  for (const lang of ['en', 'ar']) {
    const { p, ctx } = await page('pc', lang); await p.evaluate(([u, m]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Test Show · S01E01', meta: { ...m, cover: `${location.origin}/icon.png` } } })), [`${BASE}/media/clip.webm`, META]);
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 15000 }).catch(() => undefined);
    const a = await ms(p); const ep = lang === 'ar' ? 'الحلقة 1' : 'Episode 1';
    ok(`pc ${lang}: the title «Test Show · ${ep}», the episode, the cover`, a.meta && a.meta.title === `Test Show · ${ep}` && a.meta.album === ep && /icon\.png$/.test(a.meta.art[0] ?? ''), a.meta);
    ok(`pc ${lang}: actions — play, pause, stop, seek back/forward, a place, next (an episode of a show); no previous`, JSON.stringify(a.acts) === JSON.stringify(['nexttrack', 'pause', 'play', 'seekbackward', 'seekforward', 'seekto', 'stop']), a.acts);
    await act(p, 'pause'); await sleep(300); const s1 = await vt(p); const a1 = await ms(p); ok(`pc ${lang}: pause → paused; the state told`, s1.paused && a1.state === 'paused', [s1, a1.state]);
    await act(p, 'play'); await sleep(500); const s2 = await vt(p); ok(`pc ${lang}: play → playing`, !s2.paused && (await ms(p)).state === 'playing', s2);
    await act(p, 'seekto', { seekTime: 30 }); await sleep(800); const a3 = await ms(p);
    ok(`pc ${lang}: a place (30 s) → there; the position told at once (length 60)`, Math.abs((await vt(p)).t - 30) < 1.5 && a3.pos && Math.abs(a3.pos.position - 30) < 1.5 && Math.abs(a3.pos.duration - 60) < 0.5 && a3.pos.playbackRate === 1, a3.pos);
    await act(p, 'seekforward'); await sleep(600); const s4 = (await vt(p)).t; ok(`pc ${lang}: seek forward → +10 s (the player's step)`, s4 > 39 && s4 < 43, s4);
    await act(p, 'seekbackward', { seekOffset: 5 }); await sleep(600); const s5 = (await vt(p)).t; ok(`pc ${lang}: seek back by the system's 5 s`, s5 > 34 && s5 < 38.5, s5);
    await p.evaluate(() => { document.querySelector('.kt-video').playbackRate = 1.5; }); await sleep(300); ok(`pc ${lang}: a speed change told at once`, (await ms(p)).pos?.playbackRate === 1.5);
    await act(p, 'stop'); await sleep(800); const a6 = await ms(p);
    ok(`pc ${lang}: stop → the player closed; the title, the actions and the position taken back`, !(await p.$('.kt-player')) && a6.meta === null && a6.acts.length === 0 && a6.pos === null && a6.state === 'none', a6);
    await ctx.close();
  }
  // ---- (Android) the phone's own media controls (src/player/nativeSession.ts → KtMediaSession): what the native side
  // is told, and its buttons (headset, lock screen, notification) run through the same handlers.
  for (const lang of ['en', 'ar']) {
    const { p, ctx } = await page('phone', lang, { prefs: { backgroundPlay: false } }); await play(p); await sleep(600);
    const nat = () => p.evaluate(() => ({ last: window.__nat.calls[window.__nat.calls.length - 1] ?? null, n: window.__nat.calls.length, listening: !!window.__nat.fire, removed: window.__nat.removed }));
    const fire = (a, d = {}) => p.evaluate(([a, d]) => window.__nat.fire?.({ action: a, ...d }), [a, d]);
    const ep = lang === 'ar' ? 'الحلقة 1' : 'Episode 1'; const n0 = await nat();
    ok(`phone ${lang}: the native session told the title, the episode line, playing, the length, next (no previous)`, n0.listening && n0.last?.on === true && n0.last.title === `Test Show · ${ep}` && n0.last.text === ep && n0.last.playing === true && Math.abs(n0.last.duration - 60) < 0.5 && n0.last.next === true && n0.last.previous === false && n0.last.background === false && n0.last.visible === true, n0);
    ok(`phone ${lang}: one file, no play queue → no shuffle button (queue false)`, n0.last.queue === false, n0.last);
    await fire('pause'); await sleep(400); const s1 = await vt(p); const n1 = await nat(); ok(`phone ${lang}: a headset's pause → paused; told`, s1.paused && n1.last.playing === false, [s1, n1.last]);
    await fire('play'); await sleep(500); ok(`phone ${lang}: play → playing; told`, !(await vt(p)).paused && (await nat()).last.playing === true);
    await fire('seekto', { seekTime: 30 }); await sleep(900); const n3 = await nat(); ok(`phone ${lang}: the lock screen's bar to 30 s → there; the position told`, Math.abs((await vt(p)).t - 30) < 1.5 && Math.abs(n3.last.position - 30) < 1.5, n3.last);
    await fire('seekforward'); await sleep(600); const t4 = (await vt(p)).t; ok(`phone ${lang}: forward → the player's step on`, t4 > 33 && t4 < 46, t4);
    // (The app left with background play off: the player pauses itself, the native side hears «not visible», and a headset's play does nothing.)
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(500);
    const n5 = await nat(); ok(`phone ${lang}: app left, background play off → paused, told not visible`, (await vt(p)).paused && n5.last.visible === false && n5.last.playing === false, n5.last);
    await fire('play'); await sleep(500); ok(`phone ${lang}: …a headset's play while away does not start it`, (await vt(p)).paused);
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(300);
    await fire('stop'); await sleep(800); const n6 = await nat(); ok(`phone ${lang}: stop → the player closed; the native session taken back, its listener gone`, !(await p.$('.kt-player')) && n6.last?.on === false && n6.removed, n6);
    await ctx.close();
  }
  { // Background play on: told so (the notification and the foreground service are the native side's: KtMediaPlan).
    const { p, ctx } = await page('phone', 'en', { prefs: { backgroundPlay: true, bgOnce: true } }); await play(p); await sleep(600);
    const last = () => p.evaluate(() => window.__nat.calls[window.__nat.calls.length - 1]); ok('phone: background play on → told', (await last())?.background === true, await last());
    await ctx.close();
  }
  { // The play queue (library/queue.ts) holding two titles, one file playing: shuffle has something to shuffle — the
    // native session is told so (its shuffle button shown), not only for a playlist.
    const queue = [{ id: 'q1', kind: 'tv', mid: 'tt0000801', type: 'movie', name: 'Queued One', added: 1 }, { id: 'q2', kind: 'tv', mid: 'tt0000802', type: 'movie', name: 'Queued Two', added: 2 }];
    const { p, ctx } = await page('phone', 'en', { prefs: { backgroundPlay: false }, queue }); await play(p); await sleep(600);
    const last = await p.evaluate(() => window.__nat.calls.filter((c) => c.on).pop());
    ok('phone: a play queue of two → shuffle offered on the lock screen (queue true)', last?.queue === true, last);
    await ctx.close();
  }
  { // A plain file (no show, no list): no next, no previous; the file's name as the title.
    const { p, ctx } = await page('pc', 'en'); await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'clip.webm' } })), `${BASE}/media/clip.webm`);
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 15000 }).catch(() => undefined);
    const a = await ms(p); ok('a plain file: its name; no next or previous', a.meta?.title === 'clip.webm' && !a.acts.includes('nexttrack') && !a.acts.includes('previoustrack'), a);
    await p.evaluate(() => document.querySelector('.kt-player .kt-top [data-icon="back"]')?.click()); await sleep(600);
    ok('…closed by Back: all taken back', (await ms(p)).meta === null);
    await ctx.close();
  }
  { // The next episode from the system: the next-episode offer starts.
    const { p, ctx } = await page('pc', 'en'); await play(p); await act(p, 'nexttrack'); await sleep(1500);
    await p.waitForSelector('.kt-next', { timeout: 8000 }).catch(() => undefined); const c = await p.evaluate(() => document.querySelector('.kt-next')?.textContent.replace(/\s+/g, ' ') ?? null);
    ok('next (an episode of a show): the next episode offered at once (its card, naming S01E02)', !!c && /S01E02|Part 2/.test(c), c);
    await ctx.close();
  }
  { // Settings → Player → «Media keys» off: nothing handed over.
    const { p, ctx } = await page('pc', 'en', { settings: { playerMediaKeys: false } }); await play(p);
    const a = await ms(p); ok('media keys off: no title, no actions', a.meta === null && a.acts.length === 0, a);
    await ctx.close();
  }
  if (REAL) {
    const { p, ctx } = await page('pc', 'en'); await play(p, `${BASE}/real/episode.mkv`); await sleep(6000);
    await act(p, 'seekto', { seekTime: 600 }); await sleep(1000); const a = await ms(p); const v = await vt(p);
    console.log(`real: position told ${JSON.stringify(a.pos)}; element at ${v.t.toFixed(1)} s, paused ${v.paused}`);
    ok('real: the length told is the file\'s, the position the place jumped to', a.pos && a.pos.duration > 1000 && Math.abs(a.pos.position - 600) < 3, a.pos);
    await p.waitForFunction(() => { const v = document.querySelector('.kt-video'); return v && !v.seeking && v.currentTime > 600.5; }, null, { timeout: 30000 }).catch(() => undefined); await sleep(4500); const b = await ms(p); ok('real: …and it moves on as it plays', b.pos && b.pos.position > a.pos.position, b.pos);
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors.slice(0, 5));
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); end();
})().catch((e) => { console.error(e); process.exit(1); });
