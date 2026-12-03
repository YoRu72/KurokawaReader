// Which engine plays a source on Android (src/player/engineRule.ts, views/player.ts, the player's Decoder sheet,
// recoverHost.ts). The rule table alone: a container the web view cannot open → mpv; HDR or Dolby Vision in a name
// changes nothing (such files follow the container and codec rules); a codec it usually cannot play → mpv; anime (an anime catalogue's
// id, the genre, animation from Japan) → mpv; a file or a download → mpv; an online stream → the web view; whole
// words only. The title's own choice: kept, used before the rule and the setting, given back by Automatic, the
// newest 200 kept. Then on a stubbed phone through the mpv fake: Automatic plays an MKV download on mpv; the Decoder
// sheet's «Browser's player» reopens it there at the same place and is remembered for the next open; Automatic
// again gives mpv back; the setting «Browser's player» is followed; mpv failing to start switches to the web view
// once, with a quiet toast; with switching off, the failure screen instead.
const path = require('node:path'); const fs = require('node:fs'); const http = require('node:http'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true }); // (Screenshots only with --shots <dir>.)
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };

(async () => {
  const out = await esb.build({ entryPoints: [path.join(SRC, 'player/engineRule.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
  const E = (() => { const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; })();
  const r = (texts, o = {}) => E.autoEngine({ texts, section: 'online', ...o });
  const TABLE = [
    ['HDR in an online MP4: no rule of its own → the section (web view)', r(['Show.S01E02.2160p.HDR.mp4']), 'web', 'default'],
    ['HDR in a downloaded MP4: no rule of its own → the section (mpv)', r(['Show.S01E02.2160p.HDR.mp4'], { section: 'downloads' }), 'mpv', 'section'],
    ['HDR10+ with HEVC named → the codec rule', r(['Film 2160p HDR10+ WEB HEVC']), 'mpv', 'codec'],
    ['DV.mkv → mpv (the container)', r(['Film.2160p.DV.mkv']), 'mpv', 'container'],
    ['MKV → mpv', r(['Film.mkv']), 'mpv', 'container'],
    ['an address with a query: .ts? → mpv', r(['https://cdn.test/seg/film.ts?token=1']), 'mpv', 'container'],
    ['x265 10bit in an MP4 → mpv', r(['Film.1080p.x265.10bit.mp4']), 'mpv', 'codec'],
    ['E-AC-3 named → mpv', r(['Film 1080p WEB E-AC-3']), 'mpv', 'codec'],
    ['DTS-HD named → mpv', r(['Film BluRay DTS-HD MA']), 'mpv', 'codec'],
    ['the show\'s anime id → mpv', r(['ep.mp4'], { anilistId: 5 }), 'mpv', 'anime'],
    ['an anime catalogue\'s video id prefix → mpv', r(['ep.mp4'], { videoId: 'kitsu:12:3' }), 'mpv', 'anime'],
    ['the genre «Anime» → mpv', r(['ep.mp4'], { genres: ['Action', 'Anime'] }), 'mpv', 'anime'],
    ['animation from «Japan, US» → mpv', r(['ep.mp4'], { genres: ['Animation'], country: 'Japan, US' }), 'mpv', 'anime'],
    ['animation from «JP» → mpv', r(['ep.mp4'], { genres: ['animation'], country: 'jp' }), 'mpv', 'anime'],
    ['animation from France → the section (online: web view)', r(['ep.mp4'], { genres: ['Animation'], country: 'France' }), 'web', 'default'],
    ['a file on the phone → mpv', r(['clip.mp4'], { section: 'files' }), 'mpv', 'section'],
    ['a download → mpv', r(['clip.mp4'], { section: 'downloads' }), 'mpv', 'section'],
    ['an online MP4 → web view', r(['https://cdn.test/film.mp4']), 'web', 'default'],
    ['«AC3» inside a word is not a codec', r(['Film.mac3pro.mp4']), 'web', 'default'],
  ];
  for (const [what, got, engine, rule] of TABLE) ok(`rule: ${what}`, got.engine === engine && got.rule === rule, got);
  ok('sections: a download, an anime episode, a file, an online stream', E.sectionOf({ task: {} }) === 'downloads' && E.sectionOf({ meta: { anilistId: 1 } }) === 'anime' && E.sectionOf({ localPath: '/a.mp4' }) === 'files' && E.sectionOf({}) === 'online');
  const hints = E.hintsOf({ url: 'https://cdn.test/v.mp4?sig=1', name: 'Film', meta: { filename: 'Film.2160p.HDR.mp4' } });
  ok('hints: the stream\'s file name read (an MKV file name behind an MP4 address → mpv)', E.autoEngine(E.hintsOf({ url: 'https://cdn.test/v.mp4?sig=1', name: 'Film', meta: { filename: 'Film.2160p.mkv' } })).rule === 'container', hints);
  // The title's own choice.
  ok('no choice kept: the setting (mpv) is followed', eq(E.chooseEngine('mpv', 'al:1', hints), { engine: 'mpv', rule: 'setting' }));
  E.setEngineOverride('al:1', 'web');
  ok('a choice kept is used before the rule', eq(E.chooseEngine('auto', 'al:1', E.hintsOf({ url: 'x', name: 'Film.mkv' })), { engine: 'web', rule: 'override' }));
  ok('…and before the setting', E.chooseEngine('mpv', 'al:1', hints).engine === 'web');
  ok('another title is not touched', E.engineOverride('al:2') === null);
  E.setEngineOverride('al:1', null); ok('Automatic gives it back to the rule', E.engineOverride('al:1') === null && E.chooseEngine('auto', 'al:1', E.hintsOf({ url: 'x', name: 'Film.mkv' })).rule === 'container');
  for (let i = 0; i < 230; i++) { ls['kt.player.engineFor'] = JSON.stringify({ ...JSON.parse(ls['kt.player.engineFor'] || '{}'), [`t${i}`]: { e: 'mpv', at: i } }); }
  E.setEngineOverride('newest', 'web'); const kept = Object.keys(JSON.parse(ls['kt.player.engineFor']));
  ok('the newest 200 kept', kept.length === 200 && kept.includes('newest') && !kept.includes('t0'), kept.length);
  ls['kt.player.engineFor'] = '{broken'; ok('a broken store is read as empty', E.engineOverride('x') === null);

  // ---- on a stubbed phone, through the mpv fake
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch(); const errors = [];
  const phone = async (settings) => {
    const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/raw\.githubusercontent\.com|api\.github\.com/, (rr) => rr.fulfill({ status: 404, body: '' }));
    await p.addInitScript((st) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__toasts = [];
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
      const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      const plugin = new Proxy({ addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; }, list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); if (window.__mpvRefuse) throw new Error('libmpv: cannot open'); },
        mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); },
        localUrl: async () => ({ url: 'http://127.0.0.1:9/nothing.mkv' }) },
      { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', ...st })); }
    }, settings);
    await p.goto(base + '#/'); await p.waitForSelector('.task-card', { timeout: 15000 });
    return { p, ctx };
  };
  const play = async (p) => { await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary'); await p.waitForSelector('.kt-player', { timeout: 15000 }); await p.waitForTimeout(400); };
  const engineNow = (p) => p.evaluate(() => (document.querySelector('.kt-player .kt-mpv-video') ? 'mpv' : document.querySelector('.kt-player video.kt-video') ? 'web' : 'none'));
  const leave = async (p) => { await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close'))); await p.waitForSelector('.kt-player', { state: 'detached', timeout: 5000 }).catch(() => undefined); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .toast').forEach((x) => x.remove())); };
  {
    const { p, ctx } = await phone({});
    await play(p); ok('phone, Automatic: an MKV download plays on mpv', (await engineNow(p)) === 'mpv');
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 33 }); });
    await p.waitForTimeout(300);
    await p.click('.kt-player button[aria-label="Tools"]'); await p.click('.sheet button:has-text("Decoder")');
    await p.waitForSelector('.sheet .chip:has-text("Browser\'s player")', { timeout: 4000 });
    const chips = await p.$$eval('.sheet .chips[aria-label="Engine for this title"] .chip', (es) => es.map((e) => `${e.textContent}${e.classList.contains('on') ? '*' : ''}`));
    ok('the Decoder sheet: the engine for this title, Automatic chosen', chips.join('|') === 'Automatic*|mpv|Browser\'s player', chips);
    await p.waitForTimeout(800); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'P06-engine-title-phone412.png') });
    await p.click('.sheet .chip:has-text("Browser\'s player")'); await p.waitForTimeout(800);
    ok('chosen: reopened on the web view', (await engineNow(p)) === 'web');
    const st = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player.engineFor') || '{}'));
    ok('the choice kept for this title', Object.values(st).some((x) => x.e === 'web'), st);
    await leave(p); await play(p); ok('opened again: the title\'s choice (web view) used', (await engineNow(p)) === 'web');
    await p.click('.kt-player button[aria-label="Tools"]'); await p.click('.sheet button:has-text("Decoder")'); await p.click('.sheet .chip:has-text("Automatic")'); await p.waitForTimeout(800);
    ok('Automatic again: back on mpv by the rule', (await engineNow(p)) === 'mpv');
    ok('…and nothing kept for the title', Object.keys(await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player.engineFor') || '{}'))).length === 0);
    await leave(p); await ctx.close();
  }
  {
    const { p, ctx } = await phone({ playerEngine: 'web' });
    await play(p); ok('phone, the setting «Browser\'s player»: the web view', (await engineNow(p)) === 'web'); await leave(p);
    await p.goto(base + '#/settings/player'); await p.waitForSelector('.settings-body', { timeout: 10000 }); await p.waitForTimeout(800);
    const txt = await p.$eval('.settings-body', (e) => e.textContent);
    ok('Settings → Player (phone): Playback engine with Automatic among its choices, and switching after an error', /Playback engine/.test(txt) && /Switch engine after an error/.test(txt), txt.slice(0, 400));
    await ctx.close();
  }
  {
    const { p, ctx } = await phone({});
    await p.evaluate(() => { window.__mpvRefuse = true; });
    await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForTimeout(2000); const toasts = await p.evaluate(() => window.__toasts);
    ok('mpv cannot start: switched to the web view once', (await engineNow(p)) === 'web', await engineNow(p));
    ok('…with a quiet toast saying so', toasts.some((x) => /switched to Browser's player/.test(x)), toasts);
    await leave(p); await ctx.close();
  }
  {
    const { p, ctx } = await phone({ engineSwitchOnError: false });
    await p.evaluate(() => { window.__mpvRefuse = true; });
    await play(p); await p.waitForSelector('.sheet .kt-fail', { timeout: 6000 }).catch(() => undefined);
    const sheet = await p.$eval('.sheet', (e) => e.innerText).catch(() => '');
    ok('switching off: the failure screen, which names mpv as tried', /Couldn't play this/.test(sheet) && /Played with mpv/.test(sheet) && /libmpv/.test(sheet), sheet);
    await ctx.close();
  }
  await br.close(); web.close();
  ok('no page errors', errors.length === 0, errors);
  end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
