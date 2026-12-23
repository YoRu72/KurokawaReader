// node tests/nextrules.cjs [--shots <dir>]
// The next-episode rules (src/player/nextRules.ts, nextHost.ts, streams/nextUp.ts, streams/preload.ts, skipRows.ts).
// The rules alone: the defaults (99 %, 2 min, «Still watching?» off after 3) and their ranges; when the card shows
// with no outro (the share, the minutes), with an outro running to the end (its start), with a scene a source names
// after it (the scene's end), with a guessed scene (the share, or the very end), on a short clip (20 s before its
// end); a film's post-play point (credits, else 96 %); «watched» at 90 % or at the outro's start; the preload once the
// card or the end is within the lead (10–30 s), and asked only once per episode however often it is called (the
// stream search stubbed); a kept place not used near the start, near the end, or past 90 % once watched; the
// «Still watching?» count. In a browser (clips made here by ffmpeg, the catalogue answered here, a computer at 1280 and
// a phone at 412, English and Arabic): the card at the outro's start and not before; with no outro at 99 %; the
// countdown («Starts in 10 s») stopped by a key, nothing started; «Still watching?» after N episodes in a row, Keep
// watching → the countdown; «watched» kept at 90 % / at the outro; a film's post-play screen (Watch again goes back to
// the start); the post-play card over no phone control (sideways and upright), its buttons one height, its X clear,
// one turn button on the phone's bars; Settings → Player's «Skipping» and «Next episode» groups (defaults off/empty, the computer's key hint
// only on a computer, rows tall enough, a value typed past its range kept at the edge). Shots only with --shots <dir>.
const { showGroup } = require('./playergroups.cjs');
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
// (A real episode for a local check only: KR_REAL_VIDEO=<file>; read where it is, never copied; the tests pass without it.)
const REAL = process.env.KR_REAL_VIDEO || '';
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = async (f, plugins = []) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', plugins, loader: { '.ttf': 'empty', '.woff2': 'empty', '.wasm': 'empty' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  // ---- the rules alone
  const N = await load('player/nextRules.ts');
  const D = N.NEXT_DEFAULTS; ok('defaults: the share, 99 %, 2 min, «Still watching?» off, after 3', D.mode === 'percent' && D.percent === 99 && D.minutes === 2 && D.stillWatching === false && D.stillWatchingAfter === 3);
  const c = N.clampNext({ mode: 'minutes', percent: 50, minutes: 9, stillWatchingAfter: 99, stillWatching: 'yes' });
  ok('ranges: the share 97–100, minutes 0–3.5, after 1–10; nonsense → the defaults', c.percent === 97 && c.minutes === 3.5 && c.stillWatchingAfter === 10 && c.stillWatching === false && N.clampNext({ percent: 'x' }).percent === 99);
  const seg = (kind, start, end, o = {}) => ({ kind, start, end, source: 'chapters', confidence: 0.9, ...o });
  const P = N.clampNext({}); const M = N.clampNext({ mode: 'minutes', minutes: 2 }); const dur = 1420;
  ok('card, no outro: at 99 % (ceil 1405.8 → 1406)', N.cardAt(dur, [], P) === 1406);
  ok('card, no outro, minutes: 2 min before the end', N.cardAt(dur, [], M) === 1300);
  ok('card, an outro running to the end: at its start', N.cardAt(dur, [seg('outro', 1330, 1418)], P) === 1330);
  ok('card, a mixed outro counts as one', N.cardAt(dur, [seg('mixed', 1330, 1418, { of: 'outro' })], P) === 1330);
  ok('card, a scene named after the credits: at the scene\'s end (or the share if later)', N.cardAt(dur, [seg('outro', 1300, 1380), seg('post', 1385, 1400)], P) === 1406 && N.cardAt(dur, [seg('outro', 1300, 1380), seg('post', 1385, 1400)], M) === 1400);
  ok('card, credits ending 60 s early (a guessed scene, longer than the 14 s window): the share', N.cardAt(dur, [seg('outro', 1270, 1360)], P) === 1406);
  ok('card, credits ending 8 s early (a guessed scene shorter than the window): the very end', N.cardAt(dur, [seg('outro', 1320, 1412)], P) === 1420);
  ok('card, a 75 s clip: 20 s before its end', N.cardAt(75, [], P) === 55);
  ok('card due: before / at / the natural end', !N.cardDue(1329, dur, [seg('outro', 1330, 1418)], P) && N.cardDue(1330, dur, [seg('outro', 1330, 1418)], P) && N.cardDue(10, dur, [], P, true));
  ok('film post-play: at the credits\' start; none known → 96 %', N.postPlayAt(7200, [seg('outro', 6700, 7150)]) === 6700 && N.postPlayAt(7200, []) === 6912);
  ok('watched: 90 %; at the outro\'s start when known (past the middle)', N.watchedAt(dur, []) === 1278 && N.watchedAt(dur, [seg('outro', 1200, 1290)]) === 1200 && N.watchedAt(dur, [seg('outro', 100, 190)]) === 1278);
  ok('preload due: the end within the lead; the card within it', !N.preloadDue(1300, dur, 1406, 10) && N.preloadDue(1411, dur, 1406, 10) && N.preloadDue(1335, dur, 1340, 10) && !N.preloadDue(1325, dur, 1340, 10));
  ok('preload due: never before the last 90 s (a card or lead earlier waits), then at once', N.PRELOAD_GATE_S === 90 && !N.preloadDue(1200, dur, 1205, 10) && !N.preloadDue(1300, dur, 1290, 30) && N.preloadDue(1331, dur, 1290, 30) && !N.preloadDue(dur - 91, dur, dur - 100, 30) && N.preloadDue(dur - 90, dur, dur - 100, 30));
  ok('resume: not in the first 5 s, not in the last 10 s, not past 90 % once watched', !N.resumeAllowed(4, dur) && N.resumeAllowed(300, dur) && !N.resumeAllowed(1415, dur) && N.resumeAllowed(1300, dur) && !N.resumeAllowed(1300, dur, true));
  ok('a film: no episode and a known title', N.isFilm({ imdbId: 'tt1' }) && !N.isFilm({ imdbId: 'tt1', episode: 2 }) && !N.isFilm({}));
  { let v = null; const W = new N.StillWatching({ get: () => v, set: (x) => { v = x; } }); const on = N.clampNext({ stillWatching: true, stillWatchingAfter: 2 });
    W.noteAuto(); const a = W.due(on); W.noteAuto(); const b = W.due(on); const off = W.due(N.clampNext({ stillWatchingAfter: 2 })); W.noteInput();
    ok('«Still watching?»: asked after N episodes started by themselves in a row; any input starts the count again; off → never', !a && b && !off && W.count === 0 && !W.due(on)); }

  // ---- the preload: asked once per episode (the stream search and the catalogue stubbed)
  const gathered = [];
  const stub = { name: 'stubs', setup(b) {
    b.onResolve({ filter: /^\.\/gather$|^\.\/pick$|^\.\/resolve$|^\.\/ahead$|^\.\.\/tv\/cinemeta$|^\.\.\/settings$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ loader: 'js', contents: a.path === './gather' ? 'exports.gather = async (t) => { globalThis.__gathered.push(t); return {}; };'
      : a.path === './pick' ? 'exports.pickPrefs = () => ({ preloadNextEpisodeSources: true, streamAutoPlayTimeoutSeconds: 3, streamDebridCached: true });'
      : a.path === './resolve' ? 'exports.warmSession = async () => {};' : a.path === './ahead' ? 'exports.warm = async (id, s, e) => { (globalThis.__warmed ||= []).push([id, s, e]); return globalThis.__inBatch === true; };' : a.path === '../settings' ? 'exports.getSettings = () => ({ addons: globalThis.__addons || [] });'
      : 'exports.meta = async () => { if (globalThis.__metaFail) { globalThis.__metaFail = false; throw new Error("blip"); } return ({ id: "tt9", videos: [1, 2, 3].map((e) => ({ id: "tt9:1:" + e, season: 1, episode: e })) }); }; exports.aired = () => true;' })); } };
  globalThis.__gathered = gathered;
  const PL = await load('streams/preload.ts', [stub]);
  ok('preload lead: the wait × 1000, at least 10 s, at most 30 s', PL.leadMs(3) === 10000 && PL.leadMs(20) === 20000 && PL.leadMs(60) === 30000);
  ok('preload lead: streaming through debrid, 90 s before the end (the debrid warm-up), whatever the wait', PL.leadMs(3, true) === 90000 && PL.leadMs(60, true) === 90000 && (globalThis.__addons = ['debrid'], PL.leadMs(3)) === 90000 && (globalThis.__addons = [], PL.leadMs(3)) === 10000);
  await Promise.all([PL.preloadNextSources({ imdbId: 'tt9', season: 1, episode: 1 }), PL.preloadNextSources({ imdbId: 'tt9', season: 1, episode: 1 })]); await PL.preloadNextSources({ imdbId: 'tt9', season: 1, episode: 1 });
  ok('preload: called three times for one episode → the next one\'s streams asked once (S01E02)', gathered.length === 1 && gathered[0].episode === 2 && gathered[0].season === 1, gathered);
  await PL.preloadNextSources({ imdbId: 'tt9', season: 1, episode: 3 }); ok('…the last episode: nothing to preload', gathered.length === 1);
  globalThis.__metaFail = true; await PL.preloadNextSources({ imdbId: 'tt9', season: 1, episode: 2 }).catch(() => undefined); const nFail = gathered.length;
  await PL.preloadNextSources({ imdbId: 'tt9', season: 1, episode: 2 });
  ok('…the title\'s request failing once: tried again the next time (S01E03 asked then)', nFail === 1 && gathered.length === 2 && gathered[1].episode === 3, gathered);
  globalThis.__inBatch = true; const PB = await load('streams/preload.ts', [stub]); globalThis.__warmed = []; await PB.preloadNextSources({ imdbId: 'tt9', season: 1, episode: 1 });
  ok('preload: the batch in use holds the next episode → its link made ready, no other source asked', gathered.length === 2 && JSON.stringify(globalThis.__warmed) === JSON.stringify([['tt9', 1, 2]]), [gathered.length, globalThis.__warmed]);

  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-nextrules-')); let PROBE;
  try {
    fs.writeFileSync(path.join(MEDIA, 'meta.txt'), ';FFMETADATA1\n' + [[0, 5, 'Cold open'], [5, 35, 'Opening'], [35, 120, 'Part A'], [120, 147, 'Ending'], [147, 150, 'Part C']].map(([a, b, tt]) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${a * 1000}\nEND=${b * 1000}\ntitle=${tt}\n`).join(''));
    const enc = ['-map', '0:v', '-map', '1:a', '-t', '150', '-c:v', 'libvpx', '-b:v', '60k', '-g', '5', '-c:a', 'libopus', '-b:a', '16k'];
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-f', 'lavfi', '-i', 'sine=frequency=440', '-i', path.join(MEDIA, 'meta.txt'), '-map_metadata', '2', '-map_chapters', '2', ...enc, path.join(MEDIA, 'ep.webm')]);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-f', 'lavfi', '-i', 'sine=frequency=440', ...enc, path.join(MEDIA, 'plain.webm')]);
    PROBE = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_chapters', '-show_format', path.join(MEDIA, 'ep.webm')]).toString());
  } catch { console.log('ffmpeg not available — skipped the browser part'); end(); return; }
  const MIME = { '.mkv': 'video/x-matroska', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : REAL && p === '/real/episode.mkv' ? REAL : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`; const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const page = async (kind, lang, o = {}) => {
    const ctx = await br.newContext({ viewport: o.viewport ?? (kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }), deviceScaleFactor: o.dpr ?? 1, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
      const u = new URL(r.request().url());
      if (/\/meta\/series\/tt0000888\.json$/.test(u.pathname)) return r.fulfill({ headers: cors, json: { meta: { id: 'tt0000888', imdb_id: 'tt0000888', type: 'series', name: 'Test Show', videos: [1, 2, 3].map((e) => ({ id: `tt0000888:1:${e}`, season: 1, episode: e, name: `Part ${e}`, released: `2020-01-0${e}T00:00:00.000Z` })) } } });
      if (/\/stream\//.test(u.pathname)) return r.fulfill({ headers: cors, json: { streams: [] } });
      return r.fulfill({ status: 404, body: '', headers: cors });
    });
    await p.addInitScript(([k, l, ex, probe]) => {
      const http = async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); const tx = await r.text(); return { status: r.status, url: o.url, headers: {}, body: o.binary ? btoa(unescape(encodeURIComponent(tx))) : tx }; };
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffprobe: async (pp) => (/ep\.webm$/.test(pp) ? probe : null), http }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else {
        const plugin = new Proxy({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }), mpvAvailable: async () => ({ available: false }), ffprobe: async (o) => ({ json: /ep\.webm$/.test(o.path) ? JSON.stringify(probe) : '{}' }), httpRequest: http },
          { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); if (ex.still) sessionStorage.setItem('kt.stillwatch', String(ex.still)); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 2, ...(ex.player || {}) })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', ...(ex.settings || {}) })); }
    }, [kind, lang, o, PROBE]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    return { p, ctx };
  };
  const EP = { imdbId: 'tt0000888', season: 1, episode: 1, title: 'Test Show' };
  const play = async (p, file, meta, segs) => {
    for (let i = 0; i < 5; i++) { await p.evaluate(([b, f, m]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `${b}/media/${f}`, name: 'Test Show · S01E01', path: `/shows/${f}`, meta: m } })), [BASE, file, meta]); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction((n) => (document.querySelector('.kt-player')?.dataset.segments ?? '') === String(n), segs, { timeout: 15000 }).catch(() => undefined);
    await p.waitForFunction(() => document.querySelector('.kt-video')?.duration > 0, null, { timeout: 10000 }).catch(() => undefined);
  };
  const seek = (p, s) => p.evaluate((x) => { const v = document.querySelector('.kt-video'); v.currentTime = x; void v.play(); }, s);
  const card = (p) => p.evaluate(() => { const c = document.querySelector('.kt-next'); return c ? { cls: c.className, text: c.innerText.replace(/\s+/g, ' ') } : null; });
  const clean = (p) => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  const watched = (p) => p.evaluate(() => Object.values(JSON.parse(localStorage.getItem('kt.player.memory') || '{}')).some((m) => m.watched));
  const AUTO = { streamPick: { streamAutoPlayMode: 'FIRST_STREAM', streamAutoPlayNextEpisodeEnabled: true, streamAutoPlayTimeoutSeconds: 1 } };

  for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const ar = lang === 'ar';
    const { p, ctx } = await page(kind, lang, { settings: AUTO }); await play(p, 'ep.webm', EP, 2);
    await seek(p, 116); await sleep(2000); const before = await card(p);
    ok(`${tag}: with an outro (120 s): no card at 118 s`, !before, before);
    await sleep(3000); const c1 = await card(p);
    ok(`${tag}: …the card at the outro's start, naming S01E02, counting down`, !!c1 && /auto/.test(c1.cls) && /S01E02/.test(c1.text) && (ar ? /يبدأ بعد/.test(c1.text) : /Starts in \d+ s/i.test(c1.text)), c1);
    ok(`${tag}: «watched» kept at the outro's start (80 %, before 90 %)`, await watched(p));
    const bw = await p.$$eval('.kt-next .kt-next-actions button', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.top)]; }));
    ok(`${tag}: one «Play now» pill (its X cancels)`, bw.length === 1 && bw[0][0] > 60, bw);
    await clean(p); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P08-nextcard-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) });
    const n0 = await p.$eval('.kt-next-count', (e) => e.textContent).catch(() => '');
    await p.keyboard.press('t'); await sleep(2300);
    const c2 = await p.evaluate(() => { const c = document.querySelector('.kt-next'); return c ? { stopped: c.classList.contains('stopped'), count: c.querySelector('.kt-next-count')?.hidden, playing: !!document.querySelector('.kt-player:not(.kt-start) video.kt-video') } : null; });
    ok(`${tag}: any key stops the countdown; the card stays, nothing starts`, c2 && c2.stopped && c2.count === true && c2.playing && !(await p.$('.kt-start')), { n0, c2 });
    // (Compact, at the end side, never over the whole picture; its X closes it, the player stays.)
    const geo = await p.evaluate(() => { const c = document.querySelector('.kt-next').getBoundingClientRect(); const x = document.querySelector('.kt-next .kt-next-close').getBoundingClientRect(); return { w: c.width, hh: c.height / innerHeight, l: c.left, r: innerWidth - c.right, xh: x.height, xw: x.width }; });
    ok(`${tag}: the card small (≤ 400 px wide, ≤ a third of the height), at the end side, its X ≥ ${kind === 'pc' ? 40 : 48} px`, geo.hh <= 0.34 && geo.w <= 401 && (ar ? geo.l < geo.r : geo.r < geo.l) && geo.xh >= (kind === 'pc' ? 40 : 48) && geo.xw >= (kind === 'pc' ? 40 : 48), geo);
    await p.$eval('.kt-next-close', (b) => b.click()); await sleep(300);
    ok(`${tag}: its X closes it; the player stays, nothing starts`, !(await card(p)) && !!(await p.$('.kt-player video.kt-video')) && !(await p.$('.kt-start')));
    if (lang === 'en') { // (Closed: the controls' «Next episode» button is still there — on a phone in the centre group.)
      const nb = await p.evaluate((nm) => [...document.querySelectorAll('.kt-bottom button, .kt-ctr button')].some((b) => b.getAttribute('aria-label') === nm && !b.hidden), 'Next episode');
      ok(`${tag}: …the controls' «Next episode» button left for the next one`, nb); }
    await ctx.close();
  }
  { // No outro: the card at 99 % (149 s of 150), not at 140.
    const { p, ctx } = await page('pc', 'en', { settings: AUTO }); await play(p, 'plain.webm', EP, 0);
    await seek(p, 140); await sleep(2500); ok('no outro: no card at 142 s', !(await card(p)));
    await seek(p, 147.5); await p.waitForSelector('.kt-next', { timeout: 6000 }).catch(() => undefined); const at = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
    ok('no outro: the card at 99 % (≥ 149 s)', !!(await card(p)) && at >= 148.9, at);
    await ctx.close(); }
  { // Watched at 90 % with no outro.
    const { p, ctx } = await page('pc', 'en'); await play(p, 'plain.webm', { ...EP, episode: 2 }, 0);
    await seek(p, 131); await sleep(2200); const a = await watched(p); await seek(p, 136); await sleep(1500); const b = await watched(p);
    ok('no outro: not watched at 88 %, watched at 90 %', !a && b, [a, b]);
    await ctx.close(); }
  { // «Still watching?» after 3 in a row.
    const { p, ctx } = await page('phone', 'en', { settings: { ...AUTO, playerNext: { stillWatching: true, stillWatchingAfter: 3 } }, still: 3 }); await play(p, 'ep.webm', EP, 2);
    await seek(p, 120.5); await p.waitForSelector('.kt-next', { timeout: 6000 }).catch(() => undefined);
    const s = await p.evaluate(() => { const c = document.querySelector('.kt-next'); return c ? { ask: c.classList.contains('ask'), text: c.innerText.replace(/\s+/g, ' '), count: !!c.querySelector('.kt-next-count') } : null; });
    ok('3 episodes in a row on their own: «Still watching?» instead of the countdown (Keep watching, Stop, stops in 60 s)', s && s.ask && /Still watching\?/.test(s.text) && /Keep watching/.test(s.text) && /Stop/.test(s.text) && /Stops in (60|59|58) s/i.test(s.text) && !s.count, s);
    await clean(p); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'P07-stillwatching-phone412-en.png') });
    await p.$eval('.kt-still-yes', (b) => b.click()); await sleep(1300);
    const s2 = await p.evaluate(() => ({ text: document.querySelector('.kt-next')?.innerText ?? '', n: sessionStorage.getItem('kt.stillwatch') }));
    ok('Keep watching → the countdown, and the count starts again', /Starts in \d+ s/i.test(s2.text) && s2.n === '0', s2);
    await ctx.close(); }
  for (const kind of ['pc', 'phone']) { // «Still watching?» put away: Esc (computer) / its X (phone); the player stays.
    const { p, ctx } = await page(kind, 'en', { settings: { ...AUTO, playerNext: { stillWatching: true, stillWatchingAfter: 3 } }, still: 3 }); await play(p, 'ep.webm', EP, 2);
    await seek(p, 120.5); await p.waitForSelector('.kt-next.ask', { timeout: 6000 }).catch(() => undefined);
    if (kind === 'pc') await p.keyboard.press('Escape'); else await p.$eval('.kt-next.ask .kt-next-close', (b) => b.click()).catch(() => undefined);
    await sleep(1500); ok(`${kind} en: «Still watching?» ${kind === 'pc' ? 'Esc' : 'X'} → gone, the player stays, no countdown`, !(await card(p)) && !!(await p.$('.kt-player video.kt-video')) && !(await p.$('.kt-start')));
    await ctx.close(); }
  { // Under the count: no question.
    const { p, ctx } = await page('pc', 'en', { settings: { ...AUTO, playerNext: { stillWatching: true, stillWatchingAfter: 3 } }, still: 2 }); await play(p, 'ep.webm', EP, 2);
    await seek(p, 120.5); await p.waitForSelector('.kt-next', { timeout: 6000 }).catch(() => undefined);
    ok('2 in a row (under 3): the countdown, no question', !!(await p.$('.kt-next.auto:not(.ask) .kt-next-count')));
    await ctx.close(); }
  for (const [kind, lang] of [['pc', 'en'], ['phone', 'ar']]) { // A film: the post-play screen at its credits.
    const { p, ctx } = await page(kind, lang); await play(p, 'ep.webm', { imdbId: 'tt0000999', title: 'A Film' }, 2);
    await seek(p, 118); await sleep(1200); ok(`${kind} ${lang}: a film, before its credits: nothing`, !(await card(p)));
    await sleep(2500); const pp = await p.evaluate(() => { const c = document.querySelector('.kt-postplay'); return c ? { text: c.innerText.replace(/\s+/g, ' '), buttons: [...c.querySelectorAll('.kt-next-actions button')].map((b) => b.textContent), x: !!c.querySelector('.kt-next-close') } : null; });
    const want = lang === 'ar' ? ['مشاهدة شارة النهاية', 'إعادة المشاهدة', 'إغلاق المشغّل'] : ['Watch the credits', 'Watch again', 'Close the player'];
    ok(`${kind} ${lang}: …at the credits the post-play card, with its X (no next-episode card)`, pp && pp.x && JSON.stringify(pp.buttons) === JSON.stringify(want) && (lang === 'ar' ? /النهاية: A Film/.test(pp.text) : /The end: A Film/.test(pp.text)) && !(await p.$('.kt-next:not(.kt-postplay)')), pp);
    const sizes = await p.$$eval('.kt-postplay button', (bs) => bs.map((b) => b.getBoundingClientRect().height)); ok(`${kind} ${lang}: its buttons ≥ ${kind === 'pc' ? 40 : 48} px`, sizes.every((x) => x >= (kind === 'pc' ? 40 : 48)), sizes);
    const pw = await p.$$eval('.kt-postplay .kt-next-actions button', (bs) => bs.map((b) => Math.round(b.getBoundingClientRect().width))); const cw = await p.$eval('.kt-postplay', (c) => c.getBoundingClientRect().width); ok(`${kind} ${lang}: its pills fit a card ≤ 360 px`, pw.length === 3 && cw <= 361, { pw, cw });
    await clean(p); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P07-postplay-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) });
    await p.$eval('.kt-post-again', (b) => b.click()); await sleep(800); const at = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
    ok(`${kind} ${lang}: Watch again → back to the start`, at < 3 && !(await p.$('.kt-postplay')), at);
    // (At the very end: the card again; Esc (computer) / Back (phone) closes the card, not the player; the last frame stays.)
    await seek(p, 148); await p.waitForFunction(() => document.querySelector('.kt-video').ended, null, { timeout: 8000 }).catch(() => undefined); await p.waitForSelector('.kt-postplay', { timeout: 3000 }).catch(() => undefined);
    const upAtEnd = !!(await p.$('.kt-postplay'));
    if (kind === 'pc') await p.keyboard.press('Escape'); else await p.evaluate(() => window.dispatchEvent(new Event('kt:back')));
    await sleep(500); ok(`${kind} ${lang}: at the end, ${kind === 'pc' ? 'Esc' : 'Back'} closes the post-play card, not the player`, upAtEnd && !(await p.$('.kt-postplay')) && !!(await p.$('.kt-player video.kt-video')));
    await ctx.close(); }

  // A film's post-play card over the phone's controls, as a phone shows them at the credits (sideways 800×360, 915×412;
  // upright 360×800, 412×915; English and Arabic; the bar of an older install: the screen's turn and the lock on it as
  // tools too, the skip chip, the chapter pill): the card over no control (the centre's previous · play · next, the skip
  // chip, the chapter pill, the top and bottom capsules, the seek row); its three buttons one height, the words centred;
  // its X 48 px, over no button. The phone's bars: one turn button (the fixed one), no picture twice.
  const FIT = SHOTS;
  for (const [w, hh] of [[800, 360], [915, 412], [360, 800], [412, 915]]) for (const lang of ['en', 'ar']) {
    const tag = `phone ${w}×${hh} ${lang}`;
    const { p, ctx } = await page('phone', lang, { viewport: { width: w, height: hh }, dpr: FIT ? 2 : 1, player: { bar: ['skip', 'speed', 'rotation', 'lock', 'frames', 'cut', 'aspect', 'shot', 'pip'], barAdded: ['frames', 'rotation', 'pip', 'fab'], skipAmount: 85 } });
    await play(p, 'ep.webm', { imdbId: 'tt0000999', title: 'Fool Night' }, 2);
    await seek(p, 121); await p.waitForSelector('.kt-postplay', { timeout: 6000 }).catch(() => undefined); await sleep(400);
    const g = await p.evaluate(() => {
      const root = document.querySelector('.kt-player'); root.classList.remove('hide-ui');
      // (The centre at its widest, as in a playlist: previous · play · next — a film alone shows only play.)
      const ctr = document.querySelector('.kt-ctr'); for (const b of ctr.querySelectorAll('button[hidden]')) b.hidden = false;
      if (ctr.children.length < 3) ctr.prepend(ctr.lastElementChild.cloneNode(true)); document.body.offsetWidth;
      const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
      const shown = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
      const cross = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5;
      const c = document.querySelector('.kt-postplay'); if (!c) return null; const card = R(c);
      const ctl = [...document.querySelectorAll('.kt-top .kt-cap, .kt-ctr > button, .kt-ph-chips .kt-chap, .kt-ph-skip > *, .kt-bottom .kt-ph-cap, .kt-bottom .kt-row:not(.buttons)')].filter(shown);
      const over = ctl.filter((e) => cross(card, R(e))).map((e) => e.className || e.tagName);
      const btns = [...c.querySelectorAll('.kt-next-actions button')]; const pills = btns.map((b) => R(b.querySelector('.kt-next-pill')));
      const off = btns.map((b) => { const pr = R(b.querySelector('.kt-next-pill')), lr = R(b.querySelector('.kt-next-pill > span')); return Math.round(Math.abs((lr.l + lr.r) / 2 - (pr.l + pr.r) / 2)); });
      const x = R(c.querySelector('.kt-next-close')); const xOver = btns.filter((b) => cross(x, R(b))).length;
      const bar = [...document.querySelectorAll('.kt-top.kt-phc button, .kt-bottom.kt-phc button:not(.kt-chap)')].filter(shown).map((b) => b.querySelector('svg')?.innerHTML ?? '').filter(Boolean);
      const turn = document.querySelector('.kt-bottom [data-act="rotate"] svg')?.innerHTML;
      return { over, n: ctl.length, card, hs: btns.map((b) => Math.round(b.getBoundingClientRect().height)), ph: pills.map((r) => Math.round(r.h)), off, x: { w: x.w, h: x.h }, xOver,
        stack: [...document.querySelector('.kt-pillstack').children].map((e) => e.className), turns: bar.filter((s) => s === turn).length, twice: bar.length - new Set(bar).size, skip: !!document.querySelector('.kt-ph-skip > *') };
    });
    ok(`${tag}: the post-play card over no control (centre, skip chip, chapter pill, capsules, seek row)`, g && g.n >= 6 && g.skip && g.over.length === 0, g && { over: g.over, card: g.card, n: g.n, stack: g.stack });
    ok(`${tag}: its three buttons one height, the words centred`, g && g.hs.length === 3 && new Set(g.hs).size === 1 && new Set(g.ph).size === 1 && g.off.every((d) => d <= 1), g && { hs: g.hs, ph: g.ph, off: g.off });
    ok(`${tag}: its X 48 px, over no button`, g && g.x.w >= 48 && g.x.h >= 48 && g.xOver === 0, g && g.x);
    ok(`${tag}: one turn button on the bars, no picture twice`, g && g.turns === 1 && g.twice === 0, g && { turns: g.turns, twice: g.twice });
    await clean(p); await p.evaluate(() => document.querySelector('.kt-player').classList.remove('hide-ui'));
    if (FIT && (lang === 'en' || hh < w)) await p.screenshot({ path: path.join(FIT, `postplay-${w}x${hh}-${lang}.png`) });
    if (FIT && w === 915 && lang === 'en') await p.screenshot({ path: path.join(FIT, 'bottombar-915x412-en.png'), clip: { x: 0, y: hh - 150, width: w, height: 150 } });
    await ctx.close(); }

  // ---- Settings → Player: Skipping and Next episode
  for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const ar = lang === 'ar';
    const { p, ctx } = await page(kind, lang); await p.goto(`${BASE}/#/settings/player`); await p.waitForSelector('.kt-skip-rows', { state: 'attached', timeout: 15000 }).catch(() => undefined); await showGroup(p, 'skip');
    const g = await p.evaluate(() => { const s = document.querySelector('.kt-skip-rows'); const n = document.querySelector('.kt-next-rows'); return s && n ? { s: s.innerText, n: n.innerText, autos: [...s.querySelectorAll('[data-skip] input')].map((i) => [i.closest('[data-skip]').dataset.skip, i.checked]), addr: s.querySelector('.kt-seg-addr').value, key: s.querySelector('.kt-seg-key-in')?.value, keyType: s.querySelector('.kt-seg-key-in')?.type, ph: s.querySelector('.kt-seg-addr').placeholder } : null; });
    ok(`${tag}: both groups there`, !!g && (ar ? /التخطي/.test(g.s) && /الحلقة التالية/.test(g.n) : /Skipping/.test(g.s) && /Next episode/.test(g.n)), g);
    if (!g) { await ctx.close(); continue; }
    ok(`${tag}: defaults — the buttons on, every auto-skip off, the shared skip-times source on, its address field empty (placeholder «Built-in address»; no address shown), the TV and film services on with no key`, JSON.stringify(g.autos.filter((x) => x[0] !== 'sound')) === JSON.stringify([['buttons', true], ['intro', false], ['recap', false], ['outro', false], ['preview', false], ['shared', true], ['services', true]]) && g.addr === '' && g.key === '' && g.keyType === 'password' && g.ph === (ar ? 'العنوان المدمج' : 'Built-in address') && !/https?:|\{episode\}/.test(g.s), g);
    ok(`${tag}: the key hint is the ${kind === 'pc' ? 'computer\'s (Enter)' : 'phone\'s (a gamepad only)'}`, kind === 'pc' ? /Enter/.test(g.s) : !/Enter/.test(g.s) && (ar ? /يد التحكم/.test(g.s) : /gamepad/.test(g.s)), g.s);
    ok(`${tag}: «Next episode»: the share 99 %, «Still watching?» off`, /99/.test(await p.$eval('.kt-next-rows .kt-buf-num', (i) => i.value)) && !(await p.$eval('.kt-next-rows [data-skip="still"] input', (i) => i.checked)));
    // (Skipping and Up next are two pages: each read while it is shown.)
    const sizes = async (sel, boxSel) => { const hs = await p.$$eval(sel, (es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
      const boxes = await p.$$eval(boxSel, (es) => es.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; }));
      return { hs, boxes, touch: boxes.some((a, i) => boxes.some((b, j) => j > i && !(a[1] + 4 <= b[0] || b[1] + 4 <= a[0] || a[3] + 4 <= b[2] || b[3] + 4 <= a[2]))) }; };
    const sk = await sizes('.kt-skip-rows .switch-row, .kt-seg-addr, .kt-seg-key-in', '.kt-skip-rows input'); await showGroup(p, 'next');
    const nx = await sizes('.kt-next-rows .switch-row, .kt-next-rows .kt-buf-num, .kt-next-rows .pick-btn', '.kt-next-rows input, .kt-next-rows .pick-btn');
    ok(`${tag}: rows and fields ≥ ${kind === 'pc' ? 40 : 48} px`, [...sk.hs, ...nx.hs].every((x) => x >= (kind === 'pc' ? 40 : 48)), [sk.hs, nx.hs]);
    ok(`${tag}: no controls touching`, !sk.touch && !nx.touch, [sk.boxes, nx.boxes]);
    if (kind === 'pc' && lang === 'en') {
      const pct = p.locator('.kt-next-rows .kt-buf-num').first(); await pct.fill('50'); await pct.dispatchEvent('change'); await sleep(300);
      ok('pc en: a share typed below 97 kept at 97', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).playerNext?.percent)) === 97);
      ok('pc en: the redraw keeps «Up next» shown (the page and its group)', await p.evaluate(() => !!document.querySelector('.kt-next-rows')?.offsetParent && /#\/settings\/player\/upnext$/.test(location.hash)));
      await showGroup(p, 'skip'); await p.locator('.kt-skip-rows [data-skip="intro"] input').click(); await sleep(200);
      ok('pc en: auto-skip of intros switched on (stored)', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).playerSkip?.auto?.intro)) === true);
      const st = () => p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).playerSkip ?? {});
      const addr = p.locator('.kt-seg-addr'); await addr.fill('ftp://nope'); await addr.dispatchEvent('change'); await sleep(200);
      ok('pc en: an address that is not http(s) is not kept (the field empty again: the built-in one)', (await st()).base === undefined && (await p.$eval('.kt-seg-addr', (i) => i.value)) === '' && (await p.$eval('.kt-seg-reset', (b) => b.disabled)));
      await p.locator('.kt-seg-addr').fill('http://127.0.0.1:9/own/{episode}'); await p.locator('.kt-seg-addr').dispatchEvent('change'); await sleep(200);
      ok('pc en: an address of one\'s own kept and shown; Reset enabled', (await st()).base === 'http://127.0.0.1:9/own/{episode}' && (await p.$eval('.kt-seg-addr', (i) => i.value)) === 'http://127.0.0.1:9/own/{episode}' && !(await p.$eval('.kt-seg-reset', (b) => b.disabled)));
      await p.click('.kt-seg-reset'); await sleep(300);
      ok('pc en: Reset → the field empty (the built-in address); the source still on', (await st()).base === undefined && (await st()).shared !== false && (await p.$eval('.kt-seg-addr', (i) => i.value)) === '');
      await p.locator('.kt-seg-addr').fill(''); await p.locator('.kt-seg-addr').dispatchEvent('change'); await sleep(200);
      ok('pc en: an emptied field does not switch the source off', (await st()).shared !== false && (await st()).base === undefined);
      const keyIn = p.locator('.kt-seg-key-in'); await keyIn.fill('  my-own-key  '); await keyIn.dispatchEvent('change'); await sleep(200);
      ok('pc en: a key of one\'s own for the TV and film services kept (trimmed), shown hidden', (await st()).introDbKey === 'my-own-key' && (await p.$eval('.kt-seg-key-in', (i) => i.type)) === 'password');
      await p.locator('.kt-seg-key-in').fill(''); await p.locator('.kt-seg-key-in').dispatchEvent('change'); await sleep(200);
      ok('pc en: the key emptied → none kept', (await st()).introDbKey === undefined);
      await p.locator('.kt-skip-rows [data-skip="services"] input').click(); await sleep(300);
      ok('pc en: the TV and film services switched off (stored; the key field gone)', (await st()).services === false && !(await p.$('.kt-seg-key-in')));
      await p.locator('.kt-skip-rows [data-skip="services"] input').click(); await sleep(300);
      await p.locator('.kt-skip-rows [data-skip="shared"] input').click(); await sleep(300);
      ok('pc en: the shared source switched off (stored; the address greyed)', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).playerSkip?.shared)) === false && (await p.$eval('.kt-seg-addr', (i) => i.disabled)));
    }
    await showGroup(p, 'skip'); await p.locator('.kt-skip-rows').scrollIntoViewIfNeeded(); await sleep(200);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P07-settings-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) });
    if (SHOTS) { await showGroup(p, 'next'); await p.locator('.kt-next-rows').scrollIntoViewIfNeeded(); await sleep(200); await p.screenshot({ path: path.join(SHOTS, `P07-settings-next-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) }); }
    await ctx.close();
  }
  // ---- KR_REAL_VIDEO=<a real episode> (local only; never part of CI): its own chapters read and classified, the rules
  // on its real length, and the file played in the test player on a computer and a phone — the first frame or what
  // the player did instead, timed (the start watchdog must not misfire), the card / «watched» points by its length.
  if (REAL) {
    const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_chapters', '-show_format', '-show_streams', REAL]).toString());
    const dur = Number(pr.format.duration); const chs = (pr.chapters || []).map((x) => ({ start: Number(x.start_time), end: Number(x.end_time), title: x.tags?.title ?? '' }));
    const CK = await load('player/chapterKinds.ts'); const G = await load('player/segments.ts');
    console.log(`real: length ${dur.toFixed(3)} s; video ${pr.streams.filter((x) => x.codec_type === 'video').map((x) => `${x.codec_name} ${x.width}x${x.height}`).join()}; chapters ${chs.length}`);
    for (const ch of chs) console.log(`real: chapter ${ch.start.toFixed(3)}–${ch.end.toFixed(3)} «${ch.title}» → ${CK.chapterKind(ch.title) ?? '(none)'}`);
    const segsReal = G.merge([CK.chapterSegments(chs, dur)], dur); const P0 = N.clampNext({});
    console.log(`real: segments ${JSON.stringify(segsReal.map((x) => [x.kind, +x.start.toFixed(1), +x.end.toFixed(1)]))}`);
    console.log(`real: card at ${N.cardAt(dur, segsReal, P0)} s (99 %); chapters ignored ${N.cardAt(dur, [], P0)} s; minutes (2) ${N.cardAt(dur, [], N.clampNext({ mode: 'minutes' }))} s; watched at ${N.watchedAt(dur, segsReal).toFixed(1)} s; preload from ${(dur - 10).toFixed(1)} s or the card − 10 s`);
    ok('real: a length past the real-content minimum (the rules apply)', dur >= 121);
    for (const kind of ['pc', 'phone']) {
      const { p, ctx } = await page(kind, 'en', { settings: AUTO }); const t0 = Date.now();
      await p.evaluate((b) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `${b}/real/episode.mkv`, name: 'Real episode', meta: { imdbId: 'tt0000888', season: 1, episode: 1, title: 'Test Show' } } })), BASE);
      const r = await p.waitForFunction(() => { const v = document.querySelector('.kt-player video.kt-video'); if (v && v.readyState >= 2 && v.currentTime > 0.2) return { what: 'frame', w: v.videoWidth }; const sh = document.querySelector('.sheet'); if (sh) return { what: 'sheet', text: sh.innerText.slice(0, 160) }; if (v?.error) return { what: 'error', code: v.error.code }; return null; }, null, { timeout: 45000, polling: 250 }).then((h) => h.jsonValue(), () => ({ what: 'nothing in 45 s' }));
      const secs = (Date.now() - t0) / 1000; const fail = !!(await p.$('.sheet .kt-fail'));
      console.log(`real ${kind}: after ${secs.toFixed(1)} s → ${JSON.stringify(r)}; recovery's failure screen: ${fail}`);
      ok(`real ${kind}: the player answered within 35 s (a frame, or a sheet saying why) — no endless spinner`, r.what !== 'nothing in 45 s' && secs <= 35, r);
      if (r.what === 'frame') {
        await seek(p, 1400); await sleep(2500); const early = !!(await card(p)); await seek(p, Math.ceil(dur * 0.99) - 0.5); await p.waitForSelector('.kt-next', { timeout: 6000 }).catch(() => undefined);
        const at = await p.evaluate(() => document.querySelector('.kt-video').currentTime); ok(`real ${kind}: no card at 1402 s; the card at 99 % (${at.toFixed(1)} s)`, !early && !!(await card(p)), { early, at });
        // (P15: put away without a choice — Esc on the computer, a swipe down on the phone —; the player stays.)
        if (kind === 'pc') await p.keyboard.press('Escape');
        else await p.evaluate(() => { const c = document.querySelector('.kt-next'); if (!c) return; const b = c.querySelector('.kt-next-text').getBoundingClientRect(); const x = b.left + 10, y = b.top + 5; const ev = (type, yy) => c.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: x, clientY: yy })); ev('pointerdown', y); for (let i = 1; i <= 6; i++) ev('pointermove', y + i * 18); ev('pointerup', y + 108); });
        await sleep(500); ok(`real ${kind}: ${kind === 'pc' ? 'Esc' : 'a swipe down'} puts the card away, the player stays`, !(await card(p)) && !!(await p.$('.kt-player')));
      }
      if (SHOTS) { await p.screenshot({ path: path.join(SHOTS, `P07-real-${kind === 'pc' ? 'pc1280' : 'phone412'}.png`) }); }
      await ctx.close();
    }
    // (No chapters of its own here? Then a stand-in timestamp service on this machine names an intro and an outro for it —
    // made-up times, the real file's length —: the button, auto-skip with Undo, the card from the outro, «watched».)
    const svc = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify({ duration: dur, segments: [{ kind: 'intro', start: 90, end: 180 }, { kind: 'outro', start: 1330, end: 1418 }] })); }).listen(0);
    for (const kind of ['pc', 'phone']) {
      const { p, ctx } = await page(kind, 'en', { settings: { ...AUTO, playerSkip: { base: `http://127.0.0.1:${svc.address().port}`, auto: { intro: true } } } });
      await p.evaluate((b) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `${b}/real/episode.mkv`, name: 'Real episode', meta: { anilistId: 4242, imdbId: 'tt0000888', season: 1, episode: 1, title: 'Test Show' } } })), BASE);
      await p.waitForFunction(() => document.querySelector('.kt-player')?.dataset.segments === '2', null, { timeout: 20000 }).catch(() => undefined);
      await seek(p, 88.5); await sleep(2600); const a1 = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
      const toastT = await p.$$eval('.toast', (es) => es.map((e) => e.innerText.replace(/\s+/g, ' ')));
      ok(`real ${kind} (stand-in service): auto-skip of the intro at 90 s → 180 s, «Skipped the intro · Undo»`, a1 >= 179.5 && toastT.some((x) => /Skipped the intro/.test(x) && /Undo/.test(x)), { a1, toastT });
      if (SHOTS && kind === 'pc') { await clean(p); await p.screenshot({ path: path.join(SHOTS, 'P07-real-autoskip-pc1280.png') }); }
      await p.$eval('.toast .toast-act', (b) => b.click()).catch(() => undefined); await sleep(1500); const a2 = await p.evaluate(() => document.querySelector('.kt-video').currentTime);
      ok(`real ${kind}: Undo → 90 s, the button «Skip intro» offered, not skipped again`, a2 >= 90 && a2 < 95 && (await p.$eval('.kt-skipseg', (b) => !b.hidden && b.textContent === 'Skip intro').catch(() => false)), a2);
      if (SHOTS) { await clean(p); await p.screenshot({ path: path.join(SHOTS, `P07-real-skip-${kind === 'pc' ? 'pc1280' : 'phone412'}.png`) }); }
      await seek(p, 1326); await p.waitForFunction(() => document.querySelector('.kt-video').currentTime >= 1327, null, { timeout: 30000 }).catch(() => undefined); await sleep(500); const before = !!(await card(p)); const w0 = await watched(p);
      // (A seek this far into a real 1080p file takes a moment to play on: waited for 1292 s, as played. Credits ending 40 s early would be a guessed scene: the card at 99 % then — the rule.)
      await p.waitForFunction(() => document.querySelector('.kt-video').currentTime >= 1332, null, { timeout: 30000 }).catch(() => undefined); await p.waitForSelector('.kt-next', { timeout: 10000 }).catch(() => undefined); const c = await card(p); const w1 = await watched(p);
      ok(`real ${kind}: no card at 1328 s; the card from the outro's start (1330 s, credits to the end; the series' list asked beside the anime one, which is unreachable here); «watched» at the outro, not before`, !before && !!c && !w0 && w1, { before, c, w0, w1 });
      const sk = await p.$eval('.kt-skipseg', (b) => (b.hidden ? null : b.textContent)).catch(() => null);
      ok(`real ${kind}: the credits' button gives way to the card`, sk === null, sk);
      if (SHOTS) { await clean(p); await p.screenshot({ path: path.join(SHOTS, `P07-real-card-${kind === 'pc' ? 'pc1280' : 'phone412'}.png`) }); }
      await ctx.close();
    }
    svc.close();
    { // «watched» at 90 % on the real file with no parts known.
      const { p, ctx } = await page('pc', 'en'); await p.evaluate((b) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `${b}/real/episode.mkv`, name: 'Real episode', meta: { imdbId: 'tt0000888', season: 1, episode: 2 } } })), BASE);
      await p.waitForFunction(() => document.querySelector('.kt-video')?.duration > 0, null, { timeout: 15000 }).catch(() => undefined);
      await seek(p, 1274); await sleep(2000); const a = await watched(p); await seek(p, 1279); await sleep(2000); const b = await watched(p);
      ok('real pc: no parts known: not watched at 1276 s (89.9 %), watched past 1278.1 s (90 %)', !a && b, [a, b]); await ctx.close();
    }
  }
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  ok('no page errors', errors.length === 0, errors);
  end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
