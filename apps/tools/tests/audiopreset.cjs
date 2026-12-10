// The player's sound presets (src/player/audioPreset.ts, audio.ts, player.ts's sound sheet, a computer's audio menu pc/audioMenu.ts): the presets' shapes and
// their mpv form (the Android engine's audio filter and volume, up to 200 %), when the audio graph is needed, the
// track and delay remembered per title. In a browser (a computer and a phone, English and Arabic): the sheet's four
// preset buttons (equal widths, none touching, tall enough, Normal pressed), no audio graph made for Normal at 100 %,
// a preset made and switched while the video plays on, Normal again → the sound straight through, the volume up to
// 200 %, the delay kept for this title and shown again on the next open; with no audio graph in the page at all a
// preset and a boost change nothing and playback goes on. Settings → Player → «While playing». Shots only with
// --shots <dir>. KR_REAL_VIDEO=<file> (local only): the presets switched while a real episode plays.
const { showGroup } = require('./playergroups.cjs');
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
  // ---- alone
  const OA = await load('player/originalAudio.ts');
  ok('original language: «xx» none, a code normalised; an anime → Japanese; the title\'s own first', OA.usableOriginalLanguage('xx') === null && OA.usableOriginalLanguage('EN') === 'en' && OA.originalLanguageForMeta({ anilistId: 5 }) === 'ja' && OA.originalLanguageForMeta({ anilistId: 5, originalLanguage: 'zh' }) === 'zh' && OA.originalLanguageForMeta({}) === null);
  ok('original language: TMDB find — a series takes the TV hit first, a film the film hit', OA.originalLanguageFromFind({ movie_results: [{ original_language: 'fr' }], tv_results: [{ original_language: 'ko' }] }, true) === 'ko' && OA.originalLanguageFromFind({ movie_results: [{ original_language: 'fr' }], tv_results: [{ original_language: 'ko' }] }, false) === 'fr' && OA.originalLanguageFromFind({ tv_results: [{ original_language: 'ko' }] }, false) === 'ko');
  ok('audio order: remembered, original, then the list (no repeats)', JSON.stringify(OA.audioLanguageOrder(['en', 'ja'], 'ar', 'ja')) === '["ar","ja","en"]' && JSON.stringify(OA.audioLanguageOrder(['en'], null, null)) === '["en"]');
  { let asked = 0; const get = async (u) => { asked++; return { status: 200, body: JSON.stringify({ movie_results: [{ original_language: 'ko' }] }), u }; };
    const a = await OA.resolveOriginalLanguage({ imdbId: 'tt123' }, 'key', get); const b = await OA.resolveOriginalLanguage({ imdbId: 'tt123' }, 'key', get); const c = await OA.resolveOriginalLanguage({ imdbId: 'tt9' }, '', get);
    ok('resolve: asked once by the IMDb id, kept; no key → none, nothing asked', a === 'ko' && b === 'ko' && asked === 1 && c === null, { a, b, c, asked }); }
  const A = await load('player/audioPreset.ts');
  ok('five presets: Normal, Voice boost, Night, Bass, Less bass', JSON.stringify(A.AUDIO_PRESETS) === '["normal","voice","night","bass","lessBass"]');
  ok('the graph: not for Normal at 100 %; for a preset, a boost, or another sound choice', !A.graphNeeded({ preset: 'normal', gain: 1, others: false }) && A.graphNeeded({ preset: 'night', gain: 1, others: false }) && A.graphNeeded({ preset: 'normal', gain: 1.2, others: false }) && A.graphNeeded({ preset: 'normal', gain: 1, others: true }));
  ok('the boost: 0…200 %; nonsense → 100 %', A.clampBoost(2.6) === 2 && A.clampBoost(-1) === 0 && A.clampBoost(NaN) === 1 && A.BOOST_MAX === 2);
  const mN = A.mpvAudio({ preset: 'normal', volume: 1.5 }); ok('mpv, Normal: no filter, the volume 150', mN.af === '' && mN.volume === 150, mN);
  const mV = A.mpvAudio({ preset: 'voice', volume: 1 }); ok('mpv, Voice boost: Harbor\'s two bands (-3 dB at 300 Hz, +5 dB at 2.8 kHz)', mV.af === 'lavfi=[equalizer=f=300:t=q:w=1:g=-3,equalizer=f=2800:t=q:w=1:g=5,alimiter=limit=0.97]' && mV.volume === 100, mV);
  const mNi = A.mpvAudio({ preset: 'night', volume: 3 }); ok('mpv, Night: Harbor\'s compressor (ratio 3 from -20 dB, 20/300 ms, makeup 4 dB); the volume kept at 200', mNi.af === 'lavfi=[acompressor=threshold=0.1:ratio=3:attack=20:release=300:makeup=1.585,alimiter=limit=0.97]' && mNi.volume === 200, mNi);
  const mB = A.mpvAudio({ preset: 'bass', volume: 0.5 }); ok('mpv, Bass: Harbor\'s shelf (+7 dB at 110 Hz, width 0.6); Less bass the same at -8 dB', mB.af === 'lavfi=[bass=g=7:f=110:w=0.6,alimiter=limit=0.97]' && A.mpvAudio({ preset: 'lessBass', volume: 1 }).af === 'lavfi=[bass=g=-8:f=110:w=0.6,alimiter=limit=0.97]' && mB.volume === 50, mB);
  ok('mpv: an unknown preset → no filter', A.mpvAudio({ preset: 'loud', volume: 1 }).af === '');
  const mO = A.mpvAudio({ preset: 'normal', volume: 1, eq: { on: true, bands: [3, 0, 0, 0, 0, 0, 0, 0, 0, -2], pre: -1 }, normalize: true, mono: true, balance: -40 });
  ok('mpv: the equaliser, loudness evened out, mono and the balance in the same graph, a limiter last', mO.af === 'lavfi=[volume=-1dB,bass=g=3:f=31,treble=g=-2:f=16000,dynaudnorm=f=250:g=15:p=0.9:m=4:b=1,aformat=channel_layouts=mono,stereotools=balance_out=-0.4,alimiter=limit=0.97]', mO);
  ok('mpv: the equaliser off → no bands', A.mpvAudio({ preset: 'normal', volume: 1, eq: { on: false, bands: [5, 5], pre: 3 } }).af === '');
  const list = [{ lang: 'jpn', label: 'Main' }, { lang: 'eng', label: 'Dub' }, { lang: 'eng', label: 'Commentary' }];
  ok('the track again: same language and name, else the language, else the place; none → -1', A.matchTrack({ lang: 'eng', label: 'Commentary', i: 0 }, list) === 2 && A.matchTrack({ lang: 'eng', label: 'Other', i: 0 }, list) === 1 && A.matchTrack({ lang: 'fre', label: '', i: 1 }, list) === 1 && A.matchTrack({ lang: 'fre', label: '', i: 7 }, list) === -1 && A.matchTrack(undefined, list) === -1);
  A.rememberTitleAudio('al:1', { delay: 0.3 }); A.rememberTitleAudio('al:1', { track: { lang: 'eng', label: 'Dub', i: 1 } });
  ok('per title: the delay and the track kept together', A.titleAudio('al:1').delay === 0.3 && A.titleAudio('al:1').track.label === 'Dub' && !A.titleAudio('al:2'));
  A.rememberTitleAudio('al:1', { delay: 0 }); ok('…a delay of 0 not kept', A.titleAudio('al:1').delay === undefined && !!A.titleAudio('al:1').track);
  for (let i = 0; i < 205; i++) { const all = JSON.parse(ls['kt.player.audioFor']); all[`t${i}`] = { at: i }; ls['kt.player.audioFor'] = JSON.stringify(all); }
  A.rememberTitleAudio('newest', { delay: 1 }); const kept = Object.keys(JSON.parse(ls['kt.player.audioFor']));
  ok('…the newest 200 titles kept', kept.length === 200 && kept.includes('newest') && !kept.includes('t0'), kept.length);
  ls['kt.player.audioFor'] = '{broken'; ok('…a broken store read as empty', A.titleAudio('x') === undefined);

  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-audiopreset-'));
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
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript(([k, l, ex]) => {
      // (How many audio graphs the page made; none at all when asked.)
      window.__acs = 0; const AC = window.AudioContext;
      if (ex.noAudio) { window.AudioContext = undefined; window.webkitAudioContext = undefined; } else window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__acs++; } };
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {} }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else { const plugin = new Proxy({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) }); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30, ...(ex.prefs || {}) })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', playerPauseOverlay: false, ...(ex.settings || {}) })); }
    }, [kind, lang, o]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    return { p, ctx };
  };
  const META = { imdbId: 'tt0000777', season: 1, episode: 1, title: 'Test Show' };
  const play = async (p, url = `${BASE}/media/clip.webm`) => {
    for (let i = 0; i < 5; i++) { await p.evaluate(([u, m]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Test Show · S01E01', meta: m } })), [url, META]); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 15000 }).catch(() => undefined);
  };
  const st = (p) => p.evaluate(() => { const v = document.querySelector('.kt-video'); const k = document.querySelector('.kt-player')?._kt; return { t: v?.currentTime ?? -1, paused: v?.paused, vol: v?.volume, boost: k?.boost, sound: k?.soundState, acs: window.__acs, delay: k?.delayNow }; });
  const sheet = async (p) => { await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); (document.querySelector('.kt-player.pcx [data-ctl="audio-menu"]') ?? document.querySelector('.kt-top [data-icon="music"]'))?.click(); }); await p.waitForSelector('.sheet .kt-presets, .pcx-pop .pcx-seg4', { timeout: 5000 }).catch(() => undefined); await sleep(300); };
  // (A computer: the Harbor audio menu — its five presets in one segmented row, the volume on the bar up to 200 %,
  // the delay in ±0.1 s steps; a phone: the sound sheet.)
  const preset = (kind, k) => (kind === 'pc' ? `.pcx-pop .pcx-seg4 [data-preset="${k}"]` : `.sheet .kt-preset[data-preset="${k}"]`);
  const playsOn = async (p) => { const a = (await st(p)).t; await sleep(1200); const b = await st(p); return b.t > a + 0.5 && !b.paused; };

  for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const ar = lang === 'ar'; const min = kind === 'pc' ? 30 : 48;
    const { p, ctx } = await page(kind, lang); await play(p);
    const s0 = await st(p); ok(`${tag}: Normal at 100 %: no audio graph made`, s0.acs === 0 && s0.sound === null, s0);
    await sheet(p);
    const row = await p.$$eval(kind === 'pc' ? '.pcx-pop .pcx-seg4 button' : '.sheet .kt-presets .btn', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, on: b.getAttribute('aria-pressed'), x: r.left, r: r.right, y: r.top, b: r.bottom, w: Math.round(r.width), h: r.height }; }));
    const names = ar ? ['العادي', 'إبراز الحوار', 'الوضع الليلي', 'تعزيز الجهير', 'جهير أقل'] : ['Normal', 'Voice boost', 'Night', 'Bass', 'Less bass'];
    ok(`${tag}: the sheet's presets — ${names.join(', ')}; Normal pressed`, row.length === 5 && row.map((x) => x.t).join() === names.join() && row[0].on === 'true' && row.slice(1).every((x) => x.on === 'false'), row);
    const widths = row.map((x) => x.w); const touching = row.some((a, i) => row.some((b, j) => i < j && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b));
    ok(`${tag}: …equal widths, none touching, at least ${min} px tall${kind === 'phone' ? ' (two rows of two)' : ' (one row)'}`, Math.max(...widths) - Math.min(...widths) <= 1 && !touching && row.every((x) => x.h >= min) && (kind === 'phone' ? new Set(row.map((x) => Math.round(x.y))).size === 2 : new Set(row.map((x) => Math.round(x.y))).size === 1), row);
    const volMax = kind === 'pc' ? await p.$eval('.pcx-vol-track', (e) => e.getAttribute('aria-valuemax')) : await p.$eval('.sheet .kt-vol-boost', (i) => i.max); ok(`${tag}: the volume goes to 200 %`, volMax === '200', volMax);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P08-audio-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) });
    await p.click(preset(kind, 'voice')); await sleep(400);
    const s1 = await st(p); ok(`${tag}: Voice boost → the graph made once, the preset kept, the video plays on`, s1.acs === 1 && /\|voice\|false$/.test(s1.sound) && JSON.parse(await p.evaluate(() => localStorage.getItem('kt.player'))).audioPreset === 'voice' && (await playsOn(p)), s1);
    await p.click(preset(kind, 'night')); await sleep(300); await p.click(preset(kind, 'bass')); await sleep(300);
    const s2 = await st(p); ok(`${tag}: Night, then Bass, while it plays: one graph still, Bass pressed, no stall`, s2.acs === 1 && /\|bass\|false$/.test(s2.sound) && (await p.$eval(preset(kind, 'bass'), (b) => b.getAttribute('aria-pressed'))) === 'true' && (await playsOn(p)), s2);
    await p.click(preset(kind, 'normal')); await sleep(300);
    const s3 = await st(p); ok(`${tag}: Normal again at 100 % → the sound straight through (bypassed)`, /\|normal\|true$/.test(s3.sound) && (await playsOn(p)), s3);
    if (kind === 'pc') await p.evaluate(() => document.querySelector('.kt-player')._kt.setVolume(1.8)); else await p.$eval('.sheet .kt-vol-boost', (i) => { i.value = '180'; i.dispatchEvent(new Event('input')); }); await sleep(300);
    const s4 = await st(p); ok(`${tag}: 180 % → the element at 100 %, the graph's gain 1.8 (not bypassed)`, Math.abs(s4.boost - 1.8) < 0.01 && s4.vol === 1 && /\|normal\|false$/.test(s4.sound), s4);
    if (kind === 'pc' && lang === 'en') {
      for (let i = 0; i < 3; i++) { await p.evaluate(() => [...document.querySelectorAll('.pcx-pop .pcx-delay-step')].find((b) => b.textContent.startsWith('+')).click()); await sleep(100); } await sleep(200);
      const store = await p.evaluate(() => [JSON.parse(localStorage.getItem('kt.player.audioFor') || '{}'), JSON.parse(localStorage.getItem('kt.player')).audioDelay]);
      ok('pc en: the delay kept for this title (the show), not as the player\'s default', store[0]['im:tt0000777']?.delay === 0.3 && !store[1], store);
      await p.keyboard.press('Escape'); await sleep(300); await p.evaluate(() => document.querySelector('.kt-player .kt-top .icon-btn')?.click()); await sleep(800);
      await play(p); const d = await st(p); await sheet(p);
      ok('pc en: the next open of the same show: the delay applied and shown again', d.delay === 0.3 && (await p.$eval('.pcx-pop .pcx-delay-v', (e) => e.textContent)) === '+0.30s', d);
    }
    await ctx.close();
  }
  { // No audio graph in this page at all: nothing breaks.
    const { p, ctx } = await page('pc', 'en', { noAudio: true }); await play(p); await sheet(p);
    await p.click(preset('pc', 'night')); await sleep(300);
    await p.evaluate(() => document.querySelector('.kt-player')._kt.setVolume(1.8)); await sleep(300);
    const s = await st(p); ok('no audio graph here: a preset and 180 % → the element\'s own volume (100 %), still playing, no error', s.sound === 'failed' && s.boost === 1 && s.vol === 1 && (await playsOn(p)), s);
    await ctx.close();
  }
  { // A preset chosen before: the graph made when the video opens, and it plays.
    const { p, ctx } = await page('pc', 'en', { prefs: { audioPreset: 'night' } }); await play(p);
    const s = await st(p); ok('Night kept from before: the graph made on open, playing', s.acs === 1 && /\|night\|false$/.test(s.sound) && (await playsOn(p)), s);
    await ctx.close();
  }
  // ---- Settings → Player → While playing
  for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const ar = lang === 'ar';
    const { p, ctx } = await page(kind, lang, { settings: { playerPauseOverlay: null } }); await p.goto(`${BASE}/#/settings/player`); await p.waitForSelector('.kt-extra-rows', { state: 'attached', timeout: 15000 }).then(() => showGroup(p, 'extra')).catch(() => undefined);
    if (await p.$('#player.collapsed')) await p.click('#player > h3').catch(() => undefined);
    const g = await p.evaluate(() => { const s = document.querySelector('.kt-extra-rows'); return s ? { text: s.innerText, sw: [...s.querySelectorAll('[data-skip] input')].map((i) => [i.closest('[data-skip]').dataset.skip, i.checked, i.type, i.getAttribute('role')]), pick: s.querySelector('.pick-btn')?.textContent ?? '' } : null; });
    ok(`${tag}: «While playing»: the sound preset (Normal), the pause overlay on${kind === 'pc' ? ', the media keys on' : ' (no media keys row on a phone)'}`, !!g && (ar ? /في أثناء التشغيل/.test(g.text) && /العادي/.test(g.pick) : /While playing/.test(g.text) && /Normal/.test(g.pick)) && JSON.stringify(g.sw.filter((x) => !/^seek(prev|bat)$/.test(x[0])).map((x) => [x[0], x[1]])) === JSON.stringify(kind === 'pc' ? [['pauseov', true], ['mediakeys', true]] : [['pauseov', true]]) && g.sw.every((x) => x[3] === 'switch'), g);
    const hs = await p.$$eval('.kt-extra-rows .switch-row, .kt-extra-rows .pick-btn', (es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(`${tag}: rows at least ${kind === 'pc' ? 40 : 48} px`, hs.length && hs.every((x) => x >= (kind === 'pc' ? 40 : 48)), hs);
    if (kind === 'pc' && lang === 'en') { await p.locator('.kt-extra-rows [data-skip="mediakeys"] input').click(); await sleep(200); ok('pc en: media keys switched off (stored)', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).playerMediaKeys)) === false); }
    if (SHOTS) { await p.locator('.kt-extra-rows').scrollIntoViewIfNeeded(); await sleep(200); await p.screenshot({ path: path.join(SHOTS, `P08-settings-extras-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) }); }
    await ctx.close();
  }
  // ---- KR_REAL_VIDEO (local only): every preset switched while a real episode plays — no stall.
  if (REAL) {
    const { p, ctx } = await page('pc', 'en'); await play(p, `${BASE}/real/episode.mkv`); await sleep(1500); await sheet(p);
    const seen = [];
    for (const k of ['voice', 'night', 'bass', 'normal']) { await p.click(preset('pc', k)); await sleep(300); const on = await playsOn(p); const s = await st(p); seen.push([k, on, s.t.toFixed(1), s.sound]); }
    console.log(`real: presets ${JSON.stringify(seen)}`);
    ok('real: each preset switched while it plays, time still running after each', seen.every((x) => x[1]), seen);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'P08-real-audio-pc1280.png') });
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors.slice(0, 5));
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); end();
})().catch((e) => { console.error(e); process.exit(1); });
