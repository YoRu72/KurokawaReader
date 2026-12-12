// node tests/musicengine.cjs [--shots <dir>] — the music engine on a computer (music/musicBar.ts over the shell's
// sound-only mpv, desktop-tauri mpvwin/music.rs, through a fake bridge), en and ar:
//   · Files: an audio file's menu has «Play as music» (a text file's has not); chosen: the folder's audio files from
//     that one on as the queue (musicPlay: the paths, its index, the volume and ReplayGain kept);
//   · the bar: the file's name, «2 of 3»; the engine's events move it (title, place, the track); play/pause, next,
//     ReplayGain (kept, sent as «audio»), the volume, the queue (the current one marked, another chosen), close (the
//     queue let go: musicStop); the transport and the place left to right in Arabic too; nothing yellow, amber or orange.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch();
  for (const [lang, on] of [['en', false], ['en', true], ['ar', true]]) {
    const T = `${lang}${on ? "" : " (music off)"}:`;
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    await ctx.route('**/*', (q) => (q.request().url().startsWith(base) ? q.continue() : q.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang, on]) => {
      if (on) window.__KT_TEST_MUSIC__ = true;
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'], lang, uiMode: 'dark' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      const E = (name, dir = false) => ({ name, path: `/m/${name}`, dir, size: dir ? 0 : 4000000, mtime: 1760000000000 });
      window.__mu = { plays: [], cmds: [], stops: 0, cb: null };
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'windows', list: async () => [], onTasks: (c) => { c([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/m', homeDir: async () => '/m',
        listDir: async () => ({ entries: [E('a.flac'), E('b.mp3'), E('c.txt'), E('d.opus')] }),
        musicPlay: async (o) => { window.__mu.plays.push(o); }, musicCommand: async (o) => { window.__mu.cmds.push(o); }, musicStop: async () => { window.__mu.stops++; return true; }, onMusic: (cb) => { window.__mu.cb = cb; return () => { window.__mu.cb = null; }; } });
    }, [lang, on]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${base}/#/`); await sleep(700);
    await p.goto(`${base}/#/files?p=${encodeURIComponent('/m')}`); await p.waitForSelector('.files-row', { timeout: 15000 }).catch(() => undefined); await sleep(500);
    const menuOf = async (name) => { await p.keyboard.press('Escape'); await sleep(200); const row = p.locator('.files-row', { hasText: name }).first(); await row.click({ button: 'right' }); await sleep(400); return p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row')].map((b) => b.textContent)); };
    if (!on) { const aud0 = await menuOf('b.mp3'); const chunks = await p.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /music/i.test(n)));
      ok(`${T} 0.27 default (music off): no «Play as music» in an audio file's menu, no music chunk, no bar`, aud0.length > 3 && !aud0.some((x) => /music/i.test(x)) && !chunks.length && !(await p.$('.kt-musicbar')), { aud0, chunks });
      ok(`${T} no page errors`, !errs.length, errs); await ctx.close(); continue; }
    const txt = await menuOf('c.txt'); const aud = await menuOf('b.mp3');
    const label = lang === 'ar' ? 'تشغيل كموسيقى' : 'Play as music';
    ok(`${T} an audio file's menu has «Play as music», a text file's has not`, !!label && aud.includes(label) && !txt.includes(label), { label, aud, txt });
    await p.locator('.sheet .dest-row', { hasText: label }).first().click(); await p.waitForSelector('.kt-musicbar', { timeout: 5000 }).catch(() => undefined); await sleep(300);
    const play = await p.evaluate(() => window.__mu.plays[0]);
    ok(`${T} the queue: the folder's audio files, from the chosen one, volume 82, ReplayGain track`, !!play && JSON.stringify(play.urls) === JSON.stringify(['/m/a.flac', '/m/b.mp3', '/m/d.opus']) && play.index === 1 && play.volume === 82 && play.replayGain === 'track', play);
    const bar = () => p.evaluate(() => { const b = document.querySelector('.kt-musicbar'); if (!b) return null; return { title: b.querySelector('.kt-mb-title').textContent, sub: b.querySelector('.kt-mb-sub').textContent, time: b.querySelector('.kt-mb-time').textContent, seek: b.querySelector('.kt-mb-seek').getAttribute('aria-valuenow'), vdir: getComputedStyle(b.querySelector('.kt-mb-volbox')).direction, rg: b.querySelector('.kt-mb-rg')?.textContent, rect: (() => { const r = b.getBoundingClientRect(); const rail = document.querySelector('.nav-rail')?.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), railEdge: rail ? Math.round(document.documentElement.dir === 'rtl' ? rail.left : rail.right) : 0, pad: getComputedStyle(document.body).paddingBottom }; })(), icons: [...b.querySelectorAll('.kt-mb-btn')].map((x) => x.querySelectorAll('svg').length), play: b.querySelector('[data-act=play]').getAttribute('aria-label'),
      dir: getComputedStyle(b).direction, tdir: getComputedStyle(b.querySelector('.kt-mb-transport')).direction, pdir: getComputedStyle(b.querySelector('.kt-mb-place')).direction, queue: [...b.querySelectorAll('.kt-mb-queue button')].map((x) => [x.textContent, x.getAttribute('aria-current')]),
      warm: [b, ...b.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]).filter((c) => /rgb/.test(c)) }; });
    const b0 = await bar(); const nd = (s) => String(s).replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
    ok(`${T} the bar: the file's name, «2 of 3»`, !!b0 && b0.title === 'b.mp3' && /2/.test(nd(b0.sub)) && /3/.test(nd(b0.sub)), b0);
    await p.evaluate(() => { const c = window.__mu.cb; c({ prop: 'pause', value: false }); c({ prop: 'playlist-pos', value: 2 }); c({ prop: 'media-title', value: 'Song C' }); c({ prop: 'duration', value: 200 }); c({ prop: 'time-pos', value: 50 }); }); await sleep(100);
    const b1 = await bar();
    ok(`${T} events: the title, «3 of 3», the place (0:50 / 3:20, a quarter), Pause offered`, b1.title === 'Song C' && /3.*3/.test(nd(b1.sub)) && nd(b1.time) === '0:50 / 3:20' && b1.seek === '25' && !!b1.play, b1);
    ok(`${T} one icon per button; clear of the rail; room kept under the page; ReplayGain: Track`, b1.icons.every((n) => n === 1) && (lang === 'ar' ? b1.rect.right <= b1.rect.railEdge : b1.rect.left >= b1.rect.railEdge) && b1.rect.pad === '96px' && /ReplayGain/.test(b1.rg) && /: /.test(b1.rg), { icons: b1.icons, rect: b1.rect, rg: b1.rg });
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `music-bar-${lang}.png`) }); }
    ok(`${T} ${lang === 'ar' ? 'right to left, the transport and the place left to right' : 'left to right'}; nothing yellow, amber or orange`, b1.dir === (lang === 'ar' ? 'rtl' : 'ltr') && b1.tdir === 'ltr' && b1.pdir === 'ltr' && b1.vdir === 'ltr' && !b1.warm.filter(warm).length, { dir: b1.dir, t: b1.tdir, p: b1.pdir, warm: b1.warm.filter(warm) });
    await p.click('.kt-musicbar [data-act=play]'); await p.click('.kt-musicbar [data-act=next]');
    await p.click('.kt-musicbar .kt-mb-rg'); await sleep(300); await p.locator('.sheet .dest-row, .sheet [role="option"], .sheet button, [role="listbox"] [role="option"], .pick-menu button', { hasText: /ReplayGain.*(Album|الألبوم)/ }).first().click(); await sleep(200);
    await p.focus('.kt-musicbar .kt-mb-vol'); await p.keyboard.press('ArrowLeft');
    await p.click('.kt-musicbar [data-act=queue]'); await sleep(150);
    const b2 = await bar(); await p.evaluate(() => document.querySelector('.kt-musicbar .kt-mb-queue button').click()); await sleep(100);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `music-bar-queue-${lang}.png`) }); }
    const cmds = await p.evaluate(() => window.__mu.cmds); const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.music') ?? '{}'));
    ok(`${T} pause, next, ReplayGain album from its pick button (kept, sent as «audio»), volume down a step to 77 (kept)`, cmds[0].op === 'pause' && cmds[0].paused === true && cmds[1].op === 'next' && cmds.some((c) => c.op === 'audio' && c.replayGain === 'album') && cmds.some((c) => c.op === 'volume' && c.volume === 77) && kept.replayGain === 'album' && kept.volume === 77, { cmds, kept });
    ok(`${T} the queue: three, the current one (the third) marked; another chosen → index`, b2.queue.length === 3 && b2.queue[2][1] === 'true' && cmds.at(-1).op === 'index' && cmds.at(-1).index === 0, { q: b2.queue, last: cmds.at(-1) });
    await p.click('.kt-musicbar [data-act=close]'); await sleep(150);
    ok(`${T} close: the bar gone, the queue let go`, !(await p.$('.kt-musicbar')) && (await p.evaluate(() => window.__mu.stops)) === 1);
    ok(`${T} no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
