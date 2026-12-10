// node tests/engineauto.cjs [--shots <dir>] — the engine on Android (views/player.ts, mpv.ts mpvProbe, recoverHost.ts,
// decodingRows.ts), with fakes only. mpv ships in the APK and is the only player there: a shell whose plugin says so
// (mpvAvailable → bundled) plays on mpv whatever an old setting or a title's old choice said; the Decoder sheet and
// Settings offer no engine; mpv's files missing → the repair pack's card starts at once and mpv plays when it is in;
// no pack to fetch → a message and nothing plays (never the web view); mpv refusing a file → the failure screen, not
// the web view. A shell without that word (the dev shell, the browser tests' fakes) keeps the web view as before.
// Settings → Player → Video & decoder (en, ar): mpv's line (ready / missing with Download); switches only; nothing
// yellow, amber or orange; Arabic right to left.
const path = require('node:path'); const fs = require('node:fs'); const http = require('node:http');
const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
/** A colour in the yellow-to-orange band (hue 20–65°, saturated enough to read as such). */
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); process.exit(0); }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
  // (The release's packs file stands in at /KurokawaTools-packs.json: the mpv repair pack for this phone.)
  const PACKS = { version: 'x', versions: { mpv: '2026-09-17' }, packs: { mpv: { 'arm64-v8a': { file: 'KurokawaTools-pack-mpv-2026-09-17-arm64-v8a.zip', size: 14000000, sha256: 'ab'.repeat(32) } } } };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/KurokawaTools-packs.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(PACKS)); return; } if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch(); const errors = [];
  /** A phone. mpv: 'here' (the APK's), 'missing' (repair pack offered), 'gone' (no pack to fetch), 'dev' (no «bundled»: the old fakes). */
  const phone = async (mpv, o = {}) => {
    const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/raw\.githubusercontent\.com|api\.github\.com|github\.com/, (rr) => rr.fulfill({ status: 404, body: '' }));
    await p.addInitScript(([mpv, lang, base]) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__toasts = [];
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
      if (mpv === 'missing') window.__KT_TEST_PACKS_BASE__ = base;
      const task = { id: 't1', kind: 'http', name: 'Film.mp4', source: { url: 'https://x/f.mp4' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mp4', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      const api = { addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; }, list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        mpvOpen: async (o) => { window.__calls.push(['open', o.url]); if (window.__mpvRefuse) throw new Error('libmpv: cannot open'); },
        mpvSet: async () => undefined, mpvCommand: async () => undefined, mpvClose: async () => undefined, localUrl: async () => ({ url: 'http://127.0.0.1:9/nothing.mp4' }),
        httpRequest: async (o) => { const r = await fetch(o.url); return { status: r.status, headers: {}, body: await r.text(), url: o.url }; },
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: null, size: 0 }, mpv: { version: window.__mpvIn ? '2026-09-17' : null, size: 0 }, gif: { version: null, size: 0 }, abi: 'arm64-v8a' }),
        packInstall: async (o) => { window.__calls.push(['pack', o.name, o.url, o.sha256]); (listeners.packProgress || []).forEach((f) => f({ name: o.name, done: 14000000, total: 14000000 })); window.__mpvIn = true; } };
      if (mpv !== 'dev') api.mpvAvailable = async () => ({ available: mpv === 'here' || !!window.__mpvIn, bundled: true, ...(mpv === 'here' || window.__mpvIn ? {} : { reason: 'libmpv.so is not in this APK' }) });
      const plugin = new Proxy(api, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.player.hint', '1');
        // (A choice of before 0.27: the browser's player, by the setting and for every title — ignored now.)
        localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerEngine: 'web', engineSwitchOnError: true }));
        localStorage.setItem('kt.player.engineFor', JSON.stringify({ 'Film': { e: 'web', at: 1 }, 'Film.mp4': { e: 'web', at: 1 } })); }
    }, [mpv, o.lang ?? 'en', base]);
    await p.goto(base + '#/'); await p.waitForSelector('.task-card', { timeout: 15000 });
    return { p, ctx };
  };
  const tapPlay = async (p) => { await p.click('.task-card button[aria-label="Play"], .task-card button[aria-label="تشغيل"]'); };
  const engineNow = (p) => p.evaluate(() => (document.querySelector('.kt-player .kt-mpv-video') ? 'mpv' : document.querySelector('.kt-player video.kt-video') ? 'web' : 'none'));
  const decSec = async (p) => { await p.goto(base + '#/settings/player/decoding'); await p.waitForSelector('#player .set-sub[data-sub="decoding"]', { timeout: 15000 }); await p.waitForTimeout(900);
    if (SHOTS) { const head = await p.$('#player .set-sub[data-sub="decoding"] > .set-sub-head'); if (head && !(await p.$eval('#player .set-sub[data-sub="decoding"] .kt-pc-engine-pack', (e) => e.getBoundingClientRect().height > 0).catch(() => false))) await head.click(); await p.waitForTimeout(500); await p.evaluate(() => { document.querySelectorAll('.toast').forEach((x) => x.remove()); const l = document.querySelector('#player .set-sub[data-sub="decoding"] .kt-pc-engine-pack'); l?.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(300); }
    return p.evaluate(() => { const sec = document.querySelector('#player .set-sub[data-sub="decoding"]'); const line = sec?.querySelector('.kt-pc-engine-pack'); const play = document.querySelector('#player .set-sub[data-sub="playback"]');
      return { text: (sec?.textContent ?? '') + (play?.textContent ?? ''), line: line?.dataset.state, get: !!line && !line.querySelector('[data-act="get-mpv"]').hidden, first: sec?.querySelector('.row') === line,
        notSwitch: [...sec.querySelectorAll('input[type=checkbox]')].filter((i) => i.getAttribute('role') !== 'switch').length, cols: [...sec.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]), rtl: getComputedStyle(sec).direction === 'rtl' }; }); };

  // ---- the shell with mpv in the APK
  {
    const { p, ctx } = await phone('here');
    await tapPlay(p); await p.waitForSelector('.kt-player', { timeout: 15000 }); await p.waitForTimeout(500);
    ok('APK with mpv: an MP4 download plays on mpv — the old setting and the title\'s old choice (browser\'s player) ignored', (await engineNow(p)) === 'mpv' && (await p.evaluate(() => window.__calls.filter((c) => c[0] === 'open').length)) === 1);
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 3 }); }); await p.waitForTimeout(300);
    await p.click('.kt-player button[aria-label="Tools"]'); await p.click('.sheet button:has-text("Decoder")'); await p.waitForTimeout(500);
    const sheet = await p.$eval('.sheet', (e) => e.innerText).catch(() => '');
    ok('the Decoder sheet: the decoder only, no engine for this title', /Hardware/.test(sheet) && !/Engine for this title|Browser's player|Automatic/.test(sheet) && !(await p.$('.sheet .chips')), sheet);
    await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close'))); await p.waitForTimeout(400);
    const r = await decSec(p);
    ok('Settings → Player: no engine choice, no switching after an error; mpv\'s line «Ready» first', !/Playback engine|Switch engine|Browser's player|HTML5/.test(r.text) && r.line === 'ready' && !r.get && r.first, r.text.slice(0, 300));
    await ctx.close();
  }
  for (const lang of ['en', 'ar']) {
    const { p, ctx } = await phone('here', { lang }); const r = await decSec(p);
    ok(`settings ${lang}: every on/off a switch; nothing yellow, amber or orange; ${lang === 'ar' ? 'right to left' : 'left to right'}`, !r.notSwitch && !r.cols.filter(warm).length && r.rtl === (lang === 'ar'), { ...r, text: undefined, cols: r.cols.filter(warm) });
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `settings-decoding-phone-${lang}.png`) });
    await ctx.close();
  }
  // ---- mpv's files missing: the repair pack's card at once, then mpv
  {
    const { p, ctx } = await phone('missing');
    await tapPlay(p); await p.waitForSelector('.get-card', { timeout: 8000 }).catch(() => undefined);
    const card = await p.$eval('.get-card', (e) => e.textContent).catch(() => '');
    ok('missing: the repair card, started by itself, saying why', /missing or damaged on this phone/.test(card), card);
    await p.waitForSelector('.kt-player', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500);
    const calls = await p.evaluate(() => window.__calls);
    ok('…the pinned pack fetched (its address and SHA-256 from the release\'s file), then played on mpv', calls.some((c) => c[0] === 'pack' && c[1] === 'mpv' && /pack-mpv-2026-09-17-arm64-v8a\.zip$/.test(c[2]) && c[3] === 'ab'.repeat(32)) && (await engineNow(p)) === 'mpv', calls);
    await ctx.close();
  }
  // ---- no pack to fetch (offline, no release file): a message, and nothing plays — never the web view
  for (const lang of ['en', 'ar']) {
    const { p, ctx } = await phone('gone', { lang });
    await tapPlay(p); await p.waitForTimeout(2500);
    const toasts = await p.evaluate(() => window.__toasts);
    if (lang === 'en') ok('gone: «mpv\'s files are missing» said; no player, no <video>', toasts.some((x) => /mpv's files are missing/.test(x)) && (await engineNow(p)) === 'none' && !(await p.$('video.kt-video')), { toasts, e: await engineNow(p) });
    else ok('gone (ar): the message in Arabic; no <video>', toasts.some((x) => /ملفات mpv مفقودة/.test(x)) && !(await p.$('video.kt-video')), toasts);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `mpv-missing-toast-phone-${lang}.png`) });
    const r = await decSec(p);
    ok(`gone ${lang}: Settings shows mpv's line not downloaded, with Download`, r.line === 'none' && r.get, r.line);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `mpv-missing-settings-phone-${lang}.png`) });
    await ctx.close();
  }
  // ---- mpv refusing the file: the failure screen (mpv named), not the web view
  {
    const { p, ctx } = await phone('here'); await p.evaluate(() => { window.__mpvRefuse = true; });
    await tapPlay(p); await p.waitForSelector('.sheet .kt-fail', { timeout: 8000 }).catch(() => undefined);
    const sheet = await p.$eval('.sheet', (e) => e.innerText).catch(() => '');
    ok('mpv refuses: the failure screen naming mpv; never switched to the web view', /Couldn't play this/.test(sheet) && /Played with mpv/.test(sheet) && !/Switched to/.test(sheet) && !(await p.$('video.kt-video')), sheet);
    await ctx.close();
  }
  // ---- a shell without «bundled» (the dev shell, the older fakes): the web view, as before
  {
    const { p, ctx } = await phone('dev');
    await tapPlay(p); await p.waitForSelector('.kt-player', { timeout: 15000 }); await p.waitForTimeout(400);
    ok('no mpv plugin: the web view\'s <video>, as before', (await engineNow(p)) === 'web');
    await ctx.close();
  }
  await br.close(); web.close();
  ok('no page errors', errors.length === 0, errors);
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
