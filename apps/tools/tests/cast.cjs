// Casting to a television, the page's side (src/cast), in a browser: a phone's shell and a stand-in for the casting
// engine (its answers as kt-core's cast/ gives them; the engine itself is tests/castengine.cjs), one stand-in add-on,
// the catalogue answered here, the video made here. Checked: «Cast to a TV» in the player's More menu names what was
// found, looks again and says so when nothing is; the video goes over where it is, with its subtitle; the bar and the
// controls — pause, seek, volume, the subtitle; the place kept and the episode marked watched while it plays there; the
// next episode sent at the end; what is opened meanwhile goes there; the bar back after the page loads again; a format
// refused and «Try again»; «Watch here»; stopped from the television.
//   node tests/cast.cjs [--shots <folder>]
// KT_CAST_CLI=<the engine's program (stdroots/cast_cli.rs)>: the same through the real engine and a television of tests/support/faketv.cjs.
const { chromium } = require('playwright');
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync, spawn } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-castpage-'));
// (Five seconds made, then repeated: a whole minute costs a busy machine minutes. Over 5 MiB in all: a smaller stream
// is taken for an add-on's «not available» clip and never picked by itself.)
const ff = (...a) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a]); const five = path.join(MEDIA, 'five.webm');
try {
  ff('-f', 'lavfi', '-i', 'gradients=s=480x270:c0=0x22344f:c1=0x7a4b6b:d=5:r=5', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '5', '-map', '0:v', '-map', '1:a', '-map', '1:a', '-pix_fmt', 'yuv420p', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '100k', '-c:a', 'libopus', '-ac', '2', '-b:a', '320k', '-vbr', 'off', five);
  ff('-stream_loop', '14', '-i', five, '-map', '0', '-c', 'copy', path.join(MEDIA, 'ep.webm'));
} catch (e) { console.log(e.code === 'ENOENT' ? 'ffmpeg not available — skipped' : `FAIL the test's video: ${e.message}`); process.exit(e.code === 'ENOENT' ? 0 : 1); }
fs.writeFileSync(path.join(MEDIA, 'cover.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#274060"/><stop offset="1" stop-color="#a4508b"/></linearGradient></defs><rect width="300" height="420" fill="url(#g)"/><circle cx="205" cy="130" r="52" fill="#ffffff55"/><path d="M0 420V300q80-70 150-10t150-40v170z" fill="#0b1524aa"/></svg>');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
const web = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (range) { const a = Number(range[1]), b = Math.min(size - 1, range[2] ? Number(range[2]) : size - 1); res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Whether it comes true within the time (the machine may be busy). */
const soon = async (f, ms = 12000) => { const end = Date.now() + ms; for (;;) { if (await f()) return true; if (Date.now() > end) return false; await sleep(80); } };
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : null; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 900000).unref();

/** The engine's answers, without a television. */
function stand() {
  const S = { devices: [], lookMs: 700, until: 0, calls: [], loads: [], refuse: '', slowMs: 250, loadMs: 0, st: null };
  const dev = (id, name, more = {}) => ({ id, kind: 'dlna', name, model: '', maker: '', host: '192.168.1.20', port: 9197, av: 'http://192.168.1.20:9197/av', avType: '', rc: '', rcType: '', ...more });
  S.tv = dev('uuid:tv', 'Living room', { model: 'QE55Q60', maker: 'Samsung' }); S.cc = dev('cc:1', 'غرفة النوم', { kind: 'chromecast', model: 'Chromecast', host: '192.168.1.31', port: 8009 });
  const place = () => { const x = S.st; return x.state === 'playing' ? Math.min(x.dur || 1e9, x.pos + (Date.now() - x.at) / 1000) : x.pos; };
  const status = () => { const x = S.st; if (!x) return { open: false, session: 0, item: 0, state: 'stopped', error: '', pos: 0, dur: 0, volume: null, hasVolume: false, sub: -1, device: null, tag: '' }; if (x.state === 'playing' && x.dur && place() >= x.dur) { x.pos = x.dur; x.state = 'ended'; } return { open: x.open, session: 1, item: S.loads.length, state: x.state, error: x.error, pos: place(), dur: x.dur, volume: x.volume, hasVolume: true, sub: x.sub, device: x.device, tag: x.tag }; };
  const go = (state) => { S.st.pos = place(); S.st.at = Date.now(); S.st.state = state; };
  S.go = go; S.at = (s) => { S.st.pos = s; S.st.at = Date.now(); }; S.status = status;
  S.call = async (m, o) => {
    if (m !== 'cast.status') S.calls.push([m, o]);
    if (m === 'cast.find') { if (o.again) S.until = Date.now() + S.lookMs; const searching = Date.now() < S.until; return { searching, devices: searching ? S.devices.slice(0, 1) : S.devices }; }
    if (m === 'cast.load') { S.loads.push(o); if (S.loadMs) await sleep(S.loadMs); const x = S.st = { open: true, state: 'loading', error: '', pos: o.start || 0, at: Date.now(), dur: o.dur || 75, volume: S.st?.volume ?? 0.4, sub: o.sub ?? -1, device: o.device, tag: o.tag }; const why = S.refuse; setTimeout(() => { if (S.st !== x) return; if (why) { x.state = 'error'; x.error = why; } else { x.at = Date.now(); x.state = 'playing'; } }, S.slowMs); return status(); }
    if (m === 'cast.stop') { if (S.st) { go('stopped'); S.st.open = false; } return status(); }
    if (m === 'cast.status') return status();
    if (!S.st?.open) throw new Error('closed');
    if (m === 'cast.pause') go('paused'); else if (m === 'cast.play') go('playing'); else if (m === 'cast.seek') S.at(o.to); else if (m === 'cast.volume') S.st.volume = o.to; else if (m === 'cast.sub') S.st.sub = o.i;
    return status();
  };
  return S;
}
/** The real engine and a television made for the tests. */
async function real(bin) {
  const T = require('./support/faketv.cjs'); const tv = await T.dlna({ name: 'Living room', dur: 75 }); const p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'inherit'] }); const wait = []; const S = { tv, calls: [], loads: [] };
  require('node:readline').createInterface({ input: p.stdout }).on('line', (l) => wait.shift()?.(JSON.parse(l)));
  S.call = (m, o) => new Promise((yes, no) => { if (m === 'cast.load') S.loads.push(o); if (m === 'cast.find' && o.again) o = { ...o, ssdp: [tv.ssdp] }; wait.push((j) => ('e' in j ? no(new Error(j.e)) : yes(j.r))); p.stdin.write(`${JSON.stringify({ m, a: o })}\n`); });
  S.end = () => { p.stdin.end(); tv.off(); }; return S;
}

(async () => {
  { // ---- the cover's address: none that carries a key, none only this device can open
    const f = path.join(MEDIA, 'poster.cjs'); require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '..', 'src/cast/poster.ts')], bundle: true, format: 'cjs', outfile: f, logLevel: 'error' }); const { posterFor } = require(f); const plain = 'https://img.example.test/a.jpg?w=300';
    ok('a cover is told of only when its address holds no key', posterFor(plain) === plain && ['http://10.0.0.5:8096/Items/1/Images/Primary?api_key=abc', 'http://10.0.0.5:32400/photo?X-Plex-Token=abc', 'https://me:pw@x.test/a.jpg', 'http://127.0.0.1:5000/a.jpg', 'blob:x', ''].every((u) => posterFor(u) === '')); }
  web.listen(0); const port = web.address().port; const BASE = `http://127.0.0.1:${port}`; let S = stand();
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'] });
  const errors = []; let p0 = null;
  /** The app as a phone's (or a computer's) shell shows it, its settings made, the stand-in add-on in. */
  async function app({ lang = 'en', pc = false } = {}) {
    const cx = await br.newContext(pc ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 412, height: 915 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true }); const p = await cx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
      const u = new URL(r.request().url()); const at = decodeURIComponent(u.pathname);
      const repo = /\/main\/repo\/(.*)$/.exec(u.pathname); if (repo) { const f = path.join(REPO, repo[1]); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: 'text/plain', headers: cors }) : r.fulfill({ status: 404, body: '', headers: cors }); }
      if (u.host === 'good.example.test') {
        if (at.endsWith('/manifest.json')) return r.fulfill({ headers: cors, json: { id: 'test.good', name: 'Good source', version: '1.0.0', resources: ['stream', 'subtitles'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] } });
        const m = /\/stream\/series\/tt0000888:(\d+):(\d+)\.json$/.exec(at); if (m) return r.fulfill({ headers: cors, json: { streams: [{ name: 'Good 1080p', title: `Show S01E0${m[2]} 1080p WEB`, url: `${BASE}/media/ep.webm?e=${m[2]}`}] } });
        if (/\/subtitles\/series\/tt0000888:/.test(at)) return r.fulfill({ headers: cors, json: { subtitles: [{ id: 'a', url: 'https://good.example.test/ar.srt', lang: 'ara' }] } });
        if (at === '/ar.srt') return r.fulfill({ headers: cors, contentType: 'text/plain; charset=utf-8', body: '1\n00:00:01,000 --> 00:01:10,000\nمرحبًا\n' });
        return r.fulfill({ headers: cors, json: { streams: [], subtitles: [] } });
      }
      if (/\/meta\/series\/tt0000888\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: 'tt0000888', imdb_id: 'tt0000888', type: 'series', name: 'The Lighthouse at the End of the World', poster: `${BASE}/media/cover.svg`, genres: ['Drama'], year: '2020–', videos: [1, 2, 3].map((e) => ({ id: `tt0000888:1:${e}`, season: 1, episode: e, name: `Part ${e}`, released: `2020-01-0${e}T00:00:00.000Z` })) } } });
      if (/\/stream\//.test(u.pathname)) return r.fulfill({ headers: cors, json: { streams: [] } });
      return r.fulfill({ status: 404, headers: cors, body: '' });
    });
    await p.exposeFunction('__engine', async (m, o) => { try { return { r: await S.call(m, o) }; } catch (e) { return { e: String(e.message) }; } });
    await p.addInitScript(([lang, pc]) => {
      if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      if (!localStorage.getItem('kt.player')) localStorage.setItem('kt.player', JSON.stringify({ autoSubs: true, resume: 'never', markWatched: true, watchedAt: 90, autoplayNext: true }));
      const cast = async (o) => { const x = await window.__engine(o.m, o.o); if ('e' in x) throw new Error(x.e); return x.r; };
      // (The size a real episode has: a link under 5 MiB is taken for a «not available» clip — src/streams/preflight.ts.)
      const ask = async (o) => { if (/\/media\/ep\.webm/.test(o.url)) return { status: 206, url: o.url, headers: { 'content-type': 'video/webm', 'content-range': 'bytes 0-1/700000000' }, body: 'AA==' }; const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const c of b) s += String.fromCharCode(c); const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; }); return { status: r.status, url: o.url, headers, body: o.binary ? btoa(s) : new TextDecoder().decode(b) }; };
      window.__relays = []; const relayOpen = async (o) => { window.__relays.push(o); return { token: `t${window.__relays.length}`, url: o.url, subs: [] }; }; const relayClose = async (o) => { window.__relays.push({ closed: o.token }); return {}; };
      if (pc) { window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => [], onTasks: () => () => {}, http: ask, cast, relayOpen, relayClose, mpvAvailable: async () => ({ available: false }) }, { get: (t, k) => (k in t ? t[k] : ['then', 'can', 'playbar', 'extPlayers', 'mpv', 'discord', 'titleBar'].includes(k) ? undefined : typeof k === 'string' && k.startsWith('on') ? () => () => {} : async () => ({})) }); return; }
      const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }), httpRequest: ask, cast: async (o) => ({ r: await cast(o) }), castAvailable: async () => ({ ok: true }), relayOpen, relayClose, siblings: async () => ({ paths: [] }), mediaSession: async (o) => { window.__session = o; } };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
    }, [lang, pc]);
    p0 = p; await p.goto(`${BASE}/#/settings/addons`); await p.waitForFunction(() => document.body.innerText.trim().length > 20, null, { timeout: 60000 });
    const settings = () => p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); Object.assign(s, { addons: ['player', 'anime', 'tv'], playerWith: 'app', onboarded: true, subLangs: ['ar', 'en'], streamPick: { streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlayNextEpisodeEnabled: true, streamAutoPlayTimeoutSeconds: 8 } }); localStorage.setItem('kt.settings', JSON.stringify(s)); }); await settings();
    await p.goto(`${BASE}/#/settings/anime`); await p.reload(); await p.waitForSelector('.repo-add input', { timeout: 60000 }); await p.waitForTimeout(600);
    // (The page may still be drawing its list anew: written again when the field was replaced.)
    const has = () => p.evaluate(() => document.body.innerText.includes('Good source'));
    for (let i = 0; i < 6 && !(await has()); i++) { await p.fill('.repo-add input', 'https://good.example.test/manifest.json'); await p.waitForTimeout(250); await p.click('.repo-add button'); await soon(has, 8000); }
    if (!(await soon(has, 20000))) throw new Error('the add-on did not go in'); await settings(); await p.reload(); await p.waitForFunction(() => document.body.innerText.trim().length > 20, null, { timeout: 60000 });
    return p;
  }
  const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(450); const f = { path: path.join(SHOTS, `${name}.png`) }; await p.screenshot(f).catch(async () => { await sleep(1500); await p.screenshot(f); }); } };
  const clean = (p) => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim, .toast').forEach((e) => e.remove()));
  const play = async (p, n = 0) => { await p.evaluate(() => { location.hash = '#/tv/series/tt0000888'; }); await p.waitForSelector('.ep-row', { timeout: 20000 }); await clean(p); await p.click(`.ep-row >> nth=${n}`); const w = p.locator('.dest-row').filter({ hasText: /^\s*(Watch now|شاهد الآن)/ }).first(); await w.waitFor(); await w.click(); };
  /** The player open with its video: the stream picked by itself, or pressed in the list of them. */
  const inPlayer = async (p) => {
    const go = '.stream-group[data-source="stremio:test.good"] .result-play';
    await p.waitForSelector(`.kt-player video.kt-video, ${go}`, { state: 'attached', timeout: 30000 }); if (await p.locator(go).count()) await p.locator(go).first().click({ timeout: 5000 }).catch(() => undefined);
    await p.waitForFunction(() => { const v = document.querySelector('.kt-player video.kt-video'); return !!v && v.duration > 30; }, null, { timeout: 30000 }).catch(async (e) => { const s = await p.evaluate(() => { const v = document.querySelector('.kt-player video'); return v ? { src: v.currentSrc, ready: v.readyState, d: v.duration, err: v.error?.message } : 'no player'; }); throw new Error(`${e.message.split('\n')[0]} ${JSON.stringify(s)}`); });
  };
  const more = async (p) => { await p.evaluate(() => document.querySelector('.kt-player').classList.remove('hide-ui')); await p.evaluate(() => document.querySelector('.kt-player [data-icon="more"]').click()); await p.waitForSelector('.sheet .menu-card .menu-row'); };
  const row = (p) => p.locator('.sheet .dest-row', { has: p.locator('.menu-val') }).filter({ hasText: /Cast to a TV|العرض على التلفاز/ });
  const bar = (p) => p.$eval('.kt-castbar', (e) => ({ title: e.querySelector('b').textContent, line: e.querySelector('small').textContent.replace(/[⁨⁩]/g, ''), buttons: [...e.querySelectorAll('.kt-mini-btns button')].filter((b) => !b.hidden).map((b) => b.getAttribute('aria-label')) })).catch(() => null);
  const line = (p, re, ms = 15000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('.kt-castbar small')?.textContent.replace(/[⁨⁩]/g, '') ?? ''), re.source, { timeout: ms }).then(() => true, () => false);

  /** One part: what breaks in it is told (and seen, with --shots) and the next part still runs. */
  let p = null; const part = async (name, f) => {
    p0 = null; try { await f(); } catch (e) { p ??= p0; ok(`${name}: ${String(e.stack).split('\n').filter((x, i) => !i || /cast\.cjs/.test(x)).join(' ')}`, false, p && !p.isClosed() ? await p.evaluate(() => document.body.innerText.slice(0, 700)).catch(() => '') : ''); if (p && !p.isClosed()) await shot(p, `broken-${name}`).catch(() => undefined); }
    if (p && !p.isClosed()) await p.context().close(); p = null;
  };

  if (process.env.KT_CAST_CLI) {
    S = await real(process.env.KT_CAST_CLI); await part('whole-way', async () => { p = await app(); await play(p); await inPlayer(p); await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 20; });
    await more(p); await row(p).click(); await p.waitForSelector('.kt-cast-row', { timeout: 15000 }); await p.click('.kt-cast-row'); ok('the whole way: it plays on the television', await line(p, /Episode 1 · On Living room/, 20000), await bar(p));
    await p.waitForFunction(() => document.querySelector('.kt-castbar [data-icon="pause"]'), null, { timeout: 15000 }); ok('…which fetched it from the engine, with the subtitle, from where it was', S.tv.fetched.length > 0 && /مرحبًا/.test(S.tv.sub || '') && S.tv.clock.now >= 18, { n: S.tv.fetched.length, sub: S.tv.sub, pos: S.tv.clock.now });
    await p.click('.kt-castbar [data-icon="pause"]'); ok('…pauses it', await soon(() => S.tv.state === 'PAUSED_PLAYBACK'), S.tv.state); await p.click('.kt-castbar [data-icon="play"]'); await sleep(1200);
    await S.call('cast.seek', { to: 72.5 }); await sleep(1700); S.tv.finish(); ok('…and the next episode follows at its end', await line(p, /Episode 2 · On Living room/, 60000), await bar(p)); await p.click('.kt-castbar [data-icon="stop"]'); ok('…stopped', await soon(async () => S.tv.state === 'STOPPED' && !(await bar(p))), S.tv.state); });
    S.end(); await br.close(); web.close(); console.log(errors.length ? `errors ${JSON.stringify(errors)}` : fails ? 'FAILED' : 'all passed'); process.exit(fails || errors.length ? 1 : 0);
  }

  // ==== a phone, in English
  await part('phone', async () => {
  p = await app(); await play(p); await inPlayer(p);
  // ---- none found
  ok('its subtitle, found by itself, is on', await soon(() => p.evaluate(() => /مرحبًا/.test(document.querySelector('.kt-player').innerText)), 40000)); S.lookMs = 3000;
  await more(p); await p.waitForTimeout(1200); ok('the row is in the More menu, naming none', (await row(p).count()) === 1 && (await row(p).locator('.menu-val').textContent()).trim() === ''); await shot(p, '01-more');
  await row(p).click(); await p.waitForSelector('.kt-cast-find .lan-wait:not([hidden])'); await shot(p, '02-looking'); await p.waitForSelector('.kt-cast-none:not([hidden])', { timeout: 15000 }); ok('nothing found: said, with what to do and «Look again»', /same Wi-Fi/.test(await p.textContent('.kt-cast-none')) && await p.isEnabled('.kt-cast-find .sheet-actions button')); await shot(p, '03-none'); S.lookMs = 700;
  // ---- found
  S.devices = [S.tv, S.cc]; await p.click('.kt-cast-find .sheet-actions button'); await p.waitForFunction(() => document.querySelectorAll('.kt-cast-row').length === 2); await p.waitForFunction(() => document.querySelector('.kt-cast-find .lan-wait').hidden); ok('two found, each with what it is', /Living room/.test(await p.textContent('.kt-cast-row >> nth=0')) && /QE55Q60/.test(await p.textContent('.kt-cast-row >> nth=0'))); await shot(p, '04-found');
  // ---- over it goes
  await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 20; }); await p.waitForTimeout(500); S.loadMs = 1500; S.slowMs = 2500; await p.click('.kt-cast-row >> nth=0'); await p.waitForSelector('.kt-castbar');
  ok('the player is closed and the bar says where it goes', !(await p.$('.kt-player')) && await line(p, /Connecting to Living room/, 3000), await bar(p)); await shot(p, '05-connecting');
  ok('it plays there', await line(p, /Episode 1 · On Living room/), await bar(p)); S.loadMs = 0; S.slowMs = 250; const l = S.loads[0]; ok('from where it was, by an address of this device', Math.abs(l.start - 20) < 2 && l.url.startsWith(BASE) && /Lighthouse/.test(l.title) && l.line === 'Episode 1', l);
  ok('with its subtitle, as text of both kinds, shown', l.subs.length === 1 && !(await p.$('.kt-cast-sheet')) && l.sub === 0 && /^WEBVTT\n\n00:00:01\.000 --> 00:01:10\.000\nمرحبًا/.test(l.subs[0].vtt) && /^1\n00:00:01,000/.test(l.subs[0].srt) && l.subs[0].lang === 'ar', l.subs);
  await p.waitForFunction(() => document.querySelector('.kt-castbar [data-icon="pause"]')); await shot(p, '06-bar'); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForTimeout(600); ok('the bar stays over the app’s other pages', !!(await bar(p))); await shot(p, '07-bar-home');
  // ---- the bar, the controls
  await p.click('.kt-castbar [data-icon="pause"]'); ok('pause', await soon(() => S.st.state === 'paused')); await p.click('.kt-castbar .kt-mini-open'); await p.waitForSelector('.kt-cast-sheet'); await p.click('.kt-cast-play'); ok('play, in the controls', await soon(() => S.st.state === 'playing'));
  await p.$eval('.kt-cast-seek input', (e) => { e.value = '500'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }); ok('seek', await soon(() => S.calls.some(([m, o]) => m === 'cast.seek' && Math.abs(o.to - 37.5) < 1)), S.calls.slice(-3)); await sleep(1200);
  await p.click('.kt-cast-jump >> nth=1'); ok('ten seconds on', await soon(() => { const [a, b] = S.calls.filter(([m]) => m === 'cast.seek').map(([, o]) => o.to); return b > a + 9 && b < a + 25; }), S.calls.slice(-3));
  await p.$eval('.kt-cast-sheet .kt-vs input', (e) => { e.value = '65'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }); ok('volume', await soon(() => S.st.volume === 0.65), S.st.volume); await sleep(1200); await shot(p, '08-controls');
  await p.click('.kt-cast-subs .pick-btn'); await p.waitForSelector('.dest-list label'); await shot(p, '09-subs'); await p.click('.dest-list label >> nth=0'); ok('the subtitle off', await soon(() => S.st.sub === -1), S.st.sub);
  const mem = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.player.memory') || '{}')); const of1 = async () => Object.entries(await mem()).find(([k]) => /tt0000888:1:1/.test(k))?.[1]; await soon(async () => (await of1())?.pos > 30); const kept = await of1(); ok('the place is kept as it plays there', kept && kept.pos > 30 && kept.duration > 70 && !kept.watched, kept);
  ok('the phone’s media controls know it, and may stay in the background', await soon(() => p.evaluate(() => !!window.__session?.on && window.__session.background === true && window.__session.duration > 70)), await p.evaluate(() => window.__session));
  await p.click('.kt-cast-sheet .sheet-head button'); await p.waitForTimeout(300);
  // ---- watched, then the next
  S.at(69); ok('marked watched past the point', await soon(async () => !!(await of1())?.watched), await of1());
  ok('at the end the next episode goes there', await line(p, /Episode 2 · On Living room/, 60000) && S.loads.length === 2 && S.loads[1].line === 'Episode 2' && /e=2/.test(S.loads[1].url) && !(await p.$('.kt-player')), { bar: await bar(p), loads: S.loads.map((x) => x.url) }); ok('…without subtitles, as they were turned off', S.loads[1].sub === -1, S.loads[1]);
  // ---- ended while the page slept, the television let go since
  await soon(() => S.st.state === 'playing'); S.at(74); S.go('ended'); S.st.open = false; const asleep = await line(p, /Next: /, 8000); await sleep(2500); ok('ended while the phone slept: the next one is offered, not started by itself', asleep && S.loads.length === 2 && /Next: .*3/.test((await bar(p))?.line ?? ''), await bar(p)); await shot(p, '09b-next');
  // ---- opened meanwhile
  await play(p, 2); ok('what is opened meanwhile goes there too', await line(p, /Episode 3 · On Living room/, 60000) && S.loads.length === 3 && !(await p.$('.kt-player')), await bar(p));
  // ---- loaded again
  await sleep(1300); await p.reload(); ok('the page loaded again: the bar is back', await line(p, /Episode 3 · On Living room/, 20000), await bar(p)); await p.waitForTimeout(500); await p.click('.kt-castbar [data-icon="pause"]'); ok('…and works', await soon(() => S.st.state === 'paused')); await p.click('.kt-castbar [data-icon="stop"]'); ok('stopped: the bar goes', await soon(async () => !(await bar(p)) && S.st.state === 'stopped'));
  });
  await part('time-up', async () => {
  // ---- parental controls: the day's time counts on a television too
  S = stand(); S.devices = [S.tv]; p = await app(); await play(p); await inPlayer(p); await more(p); await row(p).click(); await p.waitForSelector('.kt-cast-row'); await p.click('.kt-cast-row'); await line(p, /Episode 1 · On Living room/); await sleep(1300);
  await p.evaluate(() => { const d = new Date(); localStorage.setItem('kt.parental', JSON.stringify({ p1: { pin: { salt: 's', hash: 'h' }, tabs: [], limit: 30 } })); localStorage.setItem('kt.curfew.p1', JSON.stringify({ date: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, seconds: 1798, unlocked: false })); }); await p.reload();
  ok('the day’s time used up: the television is stopped and the lock shows', await soon(async () => S.st.state === 'stopped' && !(await bar(p)) && !!(await p.$('.curfew-pin')), 25000), { st: S.st?.state, bar: await bar(p) });
  });
  await part('refused', async () => {
  // ---- refused, tried again, watched here
  S = stand(); S.devices = [S.tv, S.cc]; p = await app(); S.refuse = 'refused'; await play(p); await inPlayer(p); await more(p); await p.waitForFunction(() => [...document.querySelectorAll('.sheet .dest-row .menu-val')].some((e) => e.textContent === '2')); await row(p).click(); await p.waitForSelector('.kt-cast-row'); await p.click('.kt-cast-row >> nth=0'); ok('a format it cannot play: said in the bar', await line(p, /cannot play this video/), await bar(p)); ok('with «Try again» and stop only', JSON.stringify((await bar(p)).buttons) === '["Try again","Stop casting"]', await bar(p)); await shot(p, '10-refused');
  await p.click('.kt-castbar .kt-mini-open'); await p.waitForSelector('.kt-cast-msg:not([hidden])'); await shot(p, '11-refused-sheet'); S.refuse = ''; await p.locator('.kt-cast-sheet .sheet-actions button', { hasText: 'Try again' }).click(); ok('tried again', await line(p, /On Living room/), await bar(p)); await p.waitForTimeout(1300);
  S.at(33); await sleep(1300); await p.locator('.kt-cast-sheet .sheet-actions button', { hasText: 'Watch here' }).click(); await inPlayer(p); await p.waitForFunction(() => document.querySelector('.kt-video').currentTime > 30, null, { timeout: 15000 }).catch(() => undefined); const here = await p.evaluate(() => document.querySelector('.kt-video').currentTime); ok('«Watch here» carries on in the player from there', here > 32 && here < 55 && await soon(async () => !(await bar(p)) && S.st.state === 'stopped'), { here });
  // ---- stopped with its own remote
  await more(p); await row(p).click(); await p.waitForSelector('.kt-cast-row'); await p.click('.kt-cast-row >> nth=0'); await line(p, /On Living room/); S.go('stopped'); S.st.open = false; await p.waitForSelector('.kt-castbar', { state: 'detached', timeout: 12000 }).catch(() => undefined); ok('stopped at the television: the bar goes, and it is said', !(await bar(p)) && /Casting to .*Living room.* ended/.test(await p.evaluate(() => document.body.innerText)));
  });

  {
    // ==== on a computer, where the video goes by the app's own relay; with --shots also in Arabic
    for (const [lang, pc, k] of [['ar', false, 'ar'], ['en', true, 'pc'], ['ar', true, 'pc-ar']].filter((x) => SHOTS || x[2] === 'pc')) {
      await part(k, async () => {
      S = stand(); S.devices = [S.tv, S.cc]; p = await app({ lang, pc }); await play(p); await inPlayer(p); await more(p); await p.waitForTimeout(1200); await row(p).scrollIntoViewIfNeeded(); await shot(p, `${k}-1-more`); await row(p).click(); await p.waitForSelector('.kt-cast-row >> nth=1'); await p.waitForTimeout(900); ok(`${k}: no message lies over the televisions`, !(await p.$('.toast.with-action'))); await shot(p, `${k}-2-found`);
      await p.click('.kt-cast-row >> nth=1'); await p.waitForFunction(() => document.querySelector('.kt-castbar [data-icon="pause"]'), null, { timeout: 15000 }); S.at(31); await p.waitForTimeout(1500); await shot(p, `${k}-3-bar`); await p.click('.kt-castbar .kt-mini-open'); await p.waitForSelector('.kt-cast-sheet'); await shot(p, `${k}-4-controls`);
      S.st.state = 'error'; S.st.error = 'unreached'; await p.waitForSelector('.kt-cast-msg:not([hidden])'); await shot(p, `${k}-5-error`); await p.click('.kt-cast-sheet .sheet-head button'); await shot(p, `${k}-6-error-bar`);
      if (pc) { const r = await p.evaluate(() => window.__relays); ok(`${k}: by the app’s own relay`, r.some((x) => /ep\.webm\?e=1/.test(x.url ?? '')), r); await p.click('.kt-castbar [data-icon="stop"]'); ok(`${k}: …closed when it is stopped`, await soon(async () => !(await bar(p)) && await p.evaluate(() => !!window.__relays.at(-1)?.closed))); }
      });
    }
  }
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  console.log(errors.length ? `errors ${JSON.stringify(errors)}` : fails ? 'FAILED' : 'all passed'); process.exit(fails || errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
