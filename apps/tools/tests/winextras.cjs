// The computer's window extras against a fake Tauri bridge (no real site is contacted; a made-up clip and cover):
//  - the shell's rules (desktop-tauri/src-tauri/src/winlogic.rs, `rustc --test` when rustc is here): the graphics back
//    end's WebView2 flags, the first window fitted and a saved place on no screen, the stremio: handler's registry
//    lines, the process tree's memory, Discord's frames and activity, the watch progress, the thumbbar's glyphs;
//  - Settings → Window (views/deskWindow.ts): its switches sent to the shell, the tray's change shown at once, the
//    graphics choice («from the next start»), the stremio: switch, the memory line, Discord off until a valid ID;
//  - the player (player/winActivity.ts): paused when the window is minimised / loses the focus as chosen, played on
//    when it is back, a pause of the person's own never undone; (player/deskSession.ts) the taskbar told the state and
//    the place, its buttons and media keys act, the cover sent as the icon and taken back, Discord told «Watching»
//    with the title only when turned on, cleared when the player closes;
//  - the tray's words sent in the interface's language (downloads/power.ts).
// Usage: node tests/winextras.cjs [--shots <dir>]
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const cp = require('node:child_process');
const ROOT = path.join(__dirname, '..'); const DIST = path.join(ROOT, 'dist');
const argv = process.argv.slice(2); const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }

// ---- the shell's rules (std only)
{
  const has = cp.spawnSync('rustc', ['--version']).status === 0;
  if (has) {
    const bin = path.join(os.tmpdir(), `kt-winlogic-${process.pid}`);
    const c = cp.spawnSync('rustc', ['--edition', '2021', '--test', path.join(ROOT, 'desktop-tauri/src-tauri/src/winlogic.rs'), '-o', bin], { encoding: 'utf8' });
    const r = c.status === 0 ? cp.spawnSync(bin, [], { encoding: 'utf8' }) : c;
    ok('winlogic.rs: gfx, fit, on-screen, scheme, memory, discord, progress, glyphs (rustc --test)', r.status === 0 && /8 passed/.test(r.stdout || ''), (r.stdout || '') + (r.stderr || ''));
    try { fs.unlinkSync(bin); } catch { /* none */ }
    // (pagefail.rs asks for Tauri: its rule alone, cut out of the file.)
    const pf = fs.readFileSync(path.join(ROOT, 'desktop-tauri/src-tauri/src/pagefail.rs'), 'utf8').replace(/\r\n/g, '\n'); const cut = path.join(os.tmpdir(), `kt-pagefail-${process.pid}.rs`);
    fs.writeFileSync(cut, `${pf.match(/pub fn again[\s\S]*?\n\}/)[0]}\n${pf.slice(pf.indexOf('#[cfg(test)]'))}`); const c2 = cp.spawnSync('rustc', ['--edition', '2021', '--test', cut, '-o', bin], { encoding: 'utf8' });
    const r2 = c2.status === 0 ? cp.spawnSync(bin, [], { encoding: 'utf8' }) : c2; ok('pagefail.rs: a page that ended is opened again, once a minute', r2.status === 0 && /1 passed/.test(r2.stdout || ''), (r2.stdout || '') + (r2.stderr || ''));
    for (const f of [bin, cut]) fs.rmSync(f, { force: true });
  } else console.log('skip the Rust rules (no rustc here)');
}

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-winextras-'));
  let haveClip = true;
  try { cp.execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-f', 'lavfi', '-i', 'sine=frequency=440', '-map', '0:v', '-map', '1:a', '-t', '60', '-c:v', 'libvpx', '-b:v', '60k', '-g', '5', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'clip.webm')]);
    cp.execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x3355aa:size=200x300', '-frames:v', '1', path.join(MEDIA, 'cover.png')]); }
  catch { haveClip = false; console.log('ffmpeg not available — the player part skipped'); }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.ogg': 'audio/ogg' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  await new Promise((r) => web.once('listening', r));
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const page = async (lang, o = {}) => {
    const ctx = await br.newContext({ viewport: o.viewport ?? { width: 1258, height: 860 }, deviceScaleFactor: o.dpr ?? 1, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } }));
    await p.addInitScript(([l, ex]) => {
      // (The player part leaves the shell's name out, as tests/mediasession.cjs does: only the bridge's calls matter there.)
      if (!ex.noShell) window.__KT_SHELL__ = 'tauri';
      // (The shell as the page sees it: each call recorded; the events fired by the test.)
      const W = window.__w = { prefs: { onTop: false, pauseMin: false, pauseUnfocus: false, gfx: 'auto', gfxNow: 'auto', gfxCan: true }, calls: [], subs: {}, bar: [], art: [], discord: [], scheme: { can: true, on: false }, desk: [] };
      const sub = (n) => (cb) => { (W.subs[n] ??= []).push(cb); return () => { W.subs[n] = W.subs[n].filter((f) => f !== cb); }; };
      W.fire = (n, v) => (W.subs[n] ?? []).forEach((f) => f(v));
      const http = async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); return { status: r.status, url: o.url, headers: {}, body: await r.text() }; };
      const t = { platform: 'desktop', available: true, os: ex.noShell ? 'linux' : 'windows', list: async () => [], onTasks: () => () => {}, http, ready: async () => ({}),
        desktopPrefs: async (o) => { W.desk.push(JSON.parse(JSON.stringify(o))); return undefined; },
        winPrefs: async (o) => { W.calls.push(['winPrefs', o]); Object.assign(W.prefs, o); return { ...W.prefs }; }, onWinPrefs: sub('winPrefs'), onWindowActivity: sub('act'),
        scheme: async (o) => { W.calls.push(['scheme', o]); if (typeof o.on === 'boolean') W.scheme.on = o.on; return { ...W.scheme }; },
        procMemory: async () => ({ bytes: 734003200, count: 7 }), mpvAvailable: async () => ({ available: false }),
        playbar: async (o) => { W.bar.push(o); return {}; }, playbarArt: async (o) => { W.art.push(o.rgba ? { size: o.size, len: atob(o.rgba).length } : {}); return true; }, onPlaybar: sub('bar'),
        discord: async (o) => { W.discord.push(JSON.parse(JSON.stringify(o))); return { status: o.presence ? 'shown' : 'off' }; } };
      window.kurokawaTools = new Proxy(t, { get: (x, k) => (k in x ? x[k] : k === 'then' ? undefined : async () => undefined) });
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30, backgroundPlay: true })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', playerPauseOverlay: false, ...(ex.settings || {}) })); }
    }, [lang, o]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(700);
    return { p, ctx };
  };
  const W = (p) => p.evaluate(() => JSON.parse(JSON.stringify({ prefs: window.__w.prefs, calls: window.__w.calls, bar: window.__w.bar, art: window.__w.art, discord: window.__w.discord, scheme: window.__w.scheme, desk: window.__w.desk })));

  // ---- Settings → Window
  for (const lang of process.env.WX_ONLY === 'player' ? [] : ['en', 'ar']) {
    const { p, ctx } = await page(lang);
    await p.goto(`${BASE}/#/settings/window`); await p.waitForSelector('#window [data-win="onTop"]', { timeout: 15000 }).catch(() => undefined);
    const has = await p.$('#window [data-win="onTop"]'); ok(`${lang}: Settings → Window is there on the computer's shell`, !!has);
    if (!has) { await ctx.close(); continue; }
    await p.waitForSelector('#window [data-win="stremio"]', { timeout: 5000 }).catch(() => undefined);
    const rows = await p.$$eval('#window .switch-row input', (els) => els.map((e) => e.getAttribute('data-win')));
    ok(`${lang}: switches — on top, pause minimised, pause unfocused, cover icon, stremio, Discord`, ['onTop', 'pauseMin', 'pauseUnfocus', 'art', 'stremio', 'discord'].every((k) => rows.includes(k)), rows);
    ok(`${lang}: switches, not check boxes`, await p.$$eval('#window input[type=checkbox]', (els) => els.every((e) => e.getAttribute('role') === 'switch')));
    await p.click('#window [data-win="onTop"]'); await p.click('#window [data-win="pauseUnfocus"]'); await sleep(300);
    let w = await W(p); ok(`${lang}: on top and «pause in the background» sent to the shell`, w.prefs.onTop === true && w.prefs.pauseUnfocus === true && w.calls.some((c) => c[0] === 'winPrefs' && c[1].onTop === true), w.calls);
    // (The tray flips «pause when minimised»: the switch follows.)
    await p.evaluate(() => { window.__w.prefs.pauseMin = true; window.__w.fire('winPrefs', { ...window.__w.prefs }); }); await sleep(200);
    ok(`${lang}: a tray change shown at once`, await p.$eval('#window [data-win="pauseMin"]', (e) => e.checked));
    const mem = await p.$eval('#window .win-mem-value', (e) => e.textContent); ok(`${lang}: the memory line (700 MB in 7 processes, in the interface's digits)`, /700/.test(mem) || /٧٠٠/.test(mem), mem);
    // (Graphics: a choice made says it waits for the next start.)
    await p.click('#window [data-row="gfx"] .pick-btn'); await sleep(300);
    const opt = await p.$$('.dest-row'); let picked = false;
    for (const b of opt) { const tx = await b.textContent(); if (/OpenGL/.test(tx)) { await b.click(); picked = true; break; } }
    await sleep(300); w = await W(p);
    ok(`${lang}: graphics → OpenGL sent; «restart» said`, picked && w.prefs.gfx === 'opengl' && /(Restart|أعد)/.test(await p.$eval('#window [data-row="gfx"]', (e) => e.textContent)), [picked, w.prefs]);
    await p.click('#window [data-win="stremio"]'); await sleep(300); w = await W(p); ok(`${lang}: stremio: links taken on`, w.scheme.on === true && w.calls.some((c) => c[0] === 'scheme' && c[1].on === true), w.calls);
    // (Discord: no ID → the switch refuses; a bad ID refused; a good one lets it on, its four options shown.)
    await p.click('#window [data-win="discord"]'); await sleep(300);
    ok(`${lang}: Discord stays off without an ID`, !(await p.$eval('#window [data-win="discord"]', (e) => e.checked)) && !(await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).discord?.on)));
    await p.fill('#window .discord-id', '12ab'); await p.dispatchEvent('#window .discord-id', 'change'); await sleep(200);
    ok(`${lang}: a malformed ID refused`, !(await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).discord?.appId)));
    await p.fill('#window .discord-id', '112233445566778899'); await p.dispatchEvent('#window .discord-id', 'change'); await sleep(200);
    await p.click('#window [data-win="discord"]'); await sleep(400);
    const dset = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).discord);
    const opts = await p.$$eval('#window input[role=switch][data-win^="discord"]', (els) => els.map((e) => e.getAttribute('data-win')));
    ok(`${lang}: a valid ID → Discord on; hide title, keep paused, cover, time offered`, dset?.on === true && dset.appId === '112233445566778899' && ['discordHideTitle', 'discordShowPaused', 'discordPoster', 'discordTime'].every((k) => opts.includes(k)), [dset, opts]);
    const dir = await p.evaluate(() => document.documentElement.dir); ok(`${lang}: the page's direction`, dir === (lang === 'ar' ? 'rtl' : 'ltr'), dir);
    if (lang === 'en') {
      const sent = w.desk.find((d) => d.labels)?.labels ?? {}; ok('en: the tray\'s window words sent with the labels', sent.winOnTop === 'Always on top' && !!sent.winPauseMin && !!sent.winPauseUnfocus, Object.keys(sent).filter((k) => /^win/.test(k)));
    }
    if (SHOTS) {
      await p.evaluate(() => window.__w.fire('winPrefs', { ...window.__w.prefs, gfx: 'auto' })); await sleep(300);
      await p.$eval('#window', (e) => e.scrollIntoView({ block: 'start' })); await sleep(2600);
      await p.screenshot({ path: path.join(SHOTS, `window-settings-pc-${lang}.png`) });
    }
    await ctx.close();
  }
  if (SHOTS && process.env.WX_ONLY !== 'player') {
    // (The window at its narrowest — 420 px is the shell's smallest — and a phone-width view of the same card.)
    for (const [wd, name] of [[390, 'phone'], [420, 'narrow']]) {
      const { p, ctx } = await page('en', { viewport: { width: wd, height: 844 }, dpr: 2, settings: { discord: { on: true, appId: '112233445566778899' } } });
      await p.goto(`${BASE}/#/settings/window`); await p.waitForSelector('#window [data-win="discordTime"]', { timeout: 15000 }).catch(() => undefined); await sleep(400);
      await p.$eval('#window', (e) => e.scrollIntoView({ block: 'start' })).catch(() => undefined); await sleep(200);
      await p.screenshot({ path: path.join(SHOTS, `window-settings-${name}-en.png`) }); await ctx.close();
    }
  }

  // ---- the player
  if (haveClip && process.env.WX_ONLY !== 'settings') {
    const { p, ctx } = await page('en', { noShell: true, settings: { discord: { on: true, appId: '112233445566778899' } } });
    for (let i = 0; i < 6; i++) { await p.evaluate(([u, c]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Made-up Show · S01E02', meta: { imdbId: 'tt0000777', season: 1, episode: 2, title: 'Made-up Show', cover: c } } })), [`${BASE}/media/clip.webm`, `${BASE}/media/cover.png`]); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.5, null, { timeout: 20000 }).catch(() => undefined);
    await sleep(900);
    if (!(await p.$('.kt-video'))) console.log('(no player:', JSON.stringify(errors), await p.evaluate(() => location.hash + ' ' + document.body.innerText.slice(0, 300)), ')');
    const vt = () => p.evaluate(() => { const v = document.querySelector('.kt-video'); return v ? { t: v.currentTime, paused: v.paused, muted: v.muted } : null; });
    let w = await W(p); const b0 = w.bar[w.bar.length - 1] ?? {};
    ok('player: the taskbar told it plays, its title, the length and the buttons\' words', b0.active === true && b0.playing === true && Math.abs(b0.dur - 60) < 1 && /Made-up Show/.test(b0.title) && b0.words?.next === 'Next episode' && b0.hasNext === true && b0.mpv === false, b0);
    ok('player: the cover sent as the window\'s icon (64×64 RGBA)', w.art.some((a) => a.size === 64 && a.len === 64 * 64 * 4), w.art);
    // (Discord: «Made-up Show», «Episode 2», the time; no cover — it is not https.)
    const d0 = w.discord.filter((x) => x.presence).pop();
    ok('player: Discord told the show, the episode and the time left', d0 && d0.appId === '112233445566778899' && d0.presence.details === 'Made-up Show' && d0.presence.state === 'Episode 2' && d0.presence.end - d0.presence.start === 60 && d0.presence.image === '', d0);
    // (Window activity: «pause in the background» on, «when minimised» off.)
    const act = (o) => p.evaluate((o) => window.__w.fire('act', o), o);
    await act({ focused: false, minimized: true, pauseMin: false, pauseUnfocus: true }); await sleep(300);
    ok('player: minimised with «pause when minimised» off → plays on', !(await vt()).paused);
    await act({ focused: false, minimized: false, pauseMin: false, pauseUnfocus: true }); await sleep(300);
    ok('player: the focus lost, «in the background» on → paused', (await vt()).paused);
    w = await W(p); ok('player: the taskbar shows it paused', w.bar[w.bar.length - 1].playing === false);
    await act({ focused: true, minimized: false, pauseMin: false, pauseUnfocus: true }); await sleep(500);
    ok('player: the window back → plays on', !(await vt()).paused);
    // (A pause of the person's own is never undone.)
    await p.evaluate(() => document.querySelector('.kt-video').pause()); await sleep(200);
    await act({ focused: false, minimized: false, pauseMin: false, pauseUnfocus: true }); await sleep(200); await act({ focused: true, minimized: false, pauseMin: false, pauseUnfocus: true }); await sleep(400);
    ok('player: paused by the person → still paused when the window is back', (await vt()).paused);
    // (Picture in picture: the main window losing the focus to the floating one is the point — no pause.)
    await p.evaluate(() => { document.querySelector('.kt-video').play(); document.querySelector('.kt-player').classList.add('kt-pip'); }); await sleep(400);
    await act({ focused: false, minimized: false, pauseMin: true, pauseUnfocus: true }); await sleep(300);
    ok('player: picture in picture, the focus lost → plays on', !(await vt()).paused);
    await act({ focused: false, minimized: true, pauseMin: true, pauseUnfocus: true }); await sleep(300);
    ok('player: picture in picture, minimised → plays on', !(await vt()).paused);
    await p.evaluate(() => document.querySelector('.kt-player').classList.remove('kt-pip')); await act({ focused: true, minimized: false, pauseMin: true, pauseUnfocus: true }); await sleep(300);
    // (Minimised: the page hidden first and its own «left the app» pause — background play off here — still played on after.)
    await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.play(); }); await sleep(400);
    await p.evaluate(() => { localStorage.setItem('kt.player', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.player')), backgroundPlay: false })); });
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); document.querySelector('.kt-video').pause(); });
    await act({ focused: false, minimized: true, pauseMin: true, pauseUnfocus: false }); await sleep(200);
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await act({ focused: true, minimized: false, pauseMin: true, pauseUnfocus: false }); await sleep(500);
    ok('player: minimised (paused as the page hid) → plays on when restored', !(await vt()).paused);
    // (The taskbar's buttons and the media keys.)
    const btn = (o) => p.evaluate((o) => window.__w.fire('bar', o), o);
    await btn({ action: 'toggle' }); await sleep(300); ok('player: the thumbnail\'s play/pause → paused', (await vt()).paused);
    await btn({ action: 'play' }); await sleep(400); ok('player: a media key\'s play → playing', !(await vt()).paused);
    await btn({ action: 'seek', to: 30 }); await sleep(700); ok('player: the system\'s timeline to 30 s → there', Math.abs((await vt()).t - 30) < 1.5, await vt());
    const t1 = (await vt()).t; await btn({ action: 'forward' }); await sleep(600); const t2 = (await vt()).t; ok('player: forward → the player\'s step on', t2 - t1 > 5, [t1, t2]);
    await btn({ action: 'mute' }); await sleep(300); w = await W(p); ok('player: mute → muted; the taskbar told', (await vt()).muted && w.bar[w.bar.length - 1].muted === true);
    // (Closed: the taskbar let go, the icon back, Discord cleared.)
    await p.keyboard.press('Escape'); await sleep(300);
    await btn({ action: 'stop' }); await sleep(900); w = await W(p);
    ok('player: closed → the taskbar let go, the icon back, Discord cleared', !(await p.$('.kt-player')) && w.bar[w.bar.length - 1].active === false && JSON.stringify(w.art[w.art.length - 1]) === '{}' && w.discord[w.discord.length - 1].presence === null, [w.bar.slice(-1), w.art.slice(-1), w.discord.slice(-1)]);
    await ctx.close();
    // (Discord off: nothing sent.)
    const o2 = await page('en', { noShell: true }); for (let i = 0; i < 6; i++) { await o2.p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Clip' } })), `${BASE}/media/clip.webm`); if (await o2.p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await o2.p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 20000 }).catch(() => undefined); await sleep(600);
    const w2 = await W(o2.p); ok('player: Discord off → never told', w2.discord.length === 0 && w2.bar.length > 0, w2.discord); await o2.ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
  await br.close(); web.close(); end();
})().catch((e) => { console.error(e); process.exit(1); });
