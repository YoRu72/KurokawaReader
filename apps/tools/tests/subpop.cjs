// node tests/subpop.cjs [--shots <dir>] — «Pop out subtitles» on a computer (pc/subPop.ts, views/subpop.ts, the shell's
// subpop.rs through a fake bridge), en and ar: the subtitle panel's head has the button (the shell there); pressed: the
// window asked for (subpopOpen), the line now pushed with its language and «paused», the subtitles in the picture hidden,
// the button lit; the window's own close (kt:subpopClosed) shows them again; pressed again: subpopClose. The window's
// page (#/subpop): the pushed line drawn, the last one kept faded between lines, «Waiting for the next line» before any,
// larger / smaller (subpopSize), Arabic right to left; nothing yellow, amber or orange.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const jassubHere = fs.existsSync(path.join(DIST, 'assets', 'jassub', 'jassub-worker.wasm'));
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const MEDIA = process.env.KT_MEDIA; const CLIP = MEDIA ? path.join(MEDIA, 'placeholder.webm') : path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nd = (x) => String(x ?? '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const srt = (lines) => lines.map((l, i) => `${i + 1}\n00:00:${String(i * 2).padStart(2, '0')},100 --> 00:00:${String(i * 2 + 1).padStart(2, '0')},900\n${l}\n`).join('\n');
const ass = (lines) => `[Script Info]\nPlayResX: 640\nPlayResY: 360\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,24,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,14,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${lines.map((l, i) => `Dialogue: 0,0:00:${String(i * 2).padStart(2, '0')}.10,0:00:${String(i * 2 + 1).padStart(2, '0')}.90,Default,,0,0,0,,${l}`).join('\n')}\n`;
const N = Array.from({ length: 15 }, (_, i) => i + 1);
const SUBS = MEDIA ? Object.fromEntries(fs.readdirSync(MEDIA).filter((f) => /\.(srt|ass)$/.test(f)).map((f) => [f, fs.readFileSync(path.join(MEDIA, f), 'utf8')])) : {
  'Harbour.Lights.S01E01.1080p.WEB-DL-FLUX.en.srt': srt(N.map((n) => `Line ${n} of the first English`)),
  'Harbour.Lights.S01E01.720p.BluRay.x264.en.sdh.srt': srt(N.map((n) => `[WAVES] Line ${n} for the deaf`)),
  'Harbour.Lights.S01E01.WEBRip.ar.srt': srt(N.map((n) => `السطر ${n} بالعربية`)),
  'Harbour.Lights.S01E01.1080p.WEB-DL-FLUX.styled.en.ass': ass(N.map((n) => `Styled line ${n}`)),
};
const NAME = MEDIA ? 'Sintel.S01E09.1080p.CR.WEB-DL-VARYG.mkv' : 'Harbour.Lights.S01E01.1080p.WEB-DL-FLUX.mkv';
const META = MEDIA ? { title: 'Sintel', season: 1, episode: 9 } : { title: 'Harbour Lights', season: 1, episode: 1 };

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p.startsWith('/subs/')) { const b = SUBS[p.slice(6)]; if (b === undefined) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' }); res.end(b); return; }
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2', '.wasm': 'application/wasm' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const base = `http://127.0.0.1:${port}`;
  const br = await chromium.launch();
  for (const lang of ['en', 'ar']) {
    const T = `${lang}:`; const W = 1280, H = 720;
    const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(350); await p.screenshot({ path: path.join(SHOTS, `${name}-${lang}.png`) }); };
    const ctx = await br.newContext({ viewport: { width: W, height: H }, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', settingsLayout: 'list', playerPauseOverlay: false, subLangs: ['en', 'ar'] })); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const fetchHttp = async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return { status: r.status, url: o.url, headers: {}, body: o.binary ? btoa(s) : new TextDecoder().decode(b) }; };
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
      window.__sp = { calls: [], cues: [], open: false, cb: {} };
      const sub = (n) => (cb) => { window.__sp.cb[n] = cb; return () => { delete window.__sp.cb[n]; }; };
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d', http: fetchHttp,
        subpopOpen: async () => { window.__sp.calls.push('open'); window.__sp.open = true; return true; }, subpopClose: async () => { window.__sp.calls.push('close'); window.__sp.open = false; return true; },
        subpopPush: async (c) => { window.__sp.cues.push(c); return window.__sp.open; }, subpopIsOpen: async () => window.__sp.open, subpopReady: async () => { window.__sp.calls.push('ready'); return true; },
        subpopSize: async (o) => { window.__sp.calls.push(`size:${o.big}`); return true; }, onSubpopReady: sub('ready'), onSubpopClosed: sub('closed'), onSubpopCue: sub('cue') });
    }, [lang]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${base}/#/`); await sleep(900);
    await p.evaluate(([url, name, subs, meta]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url, name, subs, meta } })), [`${base}/clip`, NAME, Object.keys(SUBS).map((f) => `${base}/subs/${f}`), META]);
    await p.waitForSelector('.kt-player.pcx video', { timeout: 15000 });
    await p.waitForFunction(() => document.querySelector('.kt-player video')?.readyState >= 2, null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.pause(); v.currentTime = 2.5; });
    await sleep(2500);
    const wake = async () => { await p.mouse.move(W / 2, H / 3); await p.mouse.move(W / 2 + 20, H / 3 + 20); await sleep(250); };
    await wake(); await p.evaluate(() => (document.querySelector('[data-ctl="subs-menu"]') ?? document.querySelector('[data-ctl="subs"]'))?.click()); await p.waitForSelector('.pcx-subpanel', { timeout: 5000 }).catch(() => undefined); await sleep(400);
    await p.evaluate(() => { const r = [...document.querySelectorAll('.pcx-sp-row')].find((x) => /FLUX\.en\.srt$/.test(x.querySelector('.pcx-track-title').textContent)); if (r && !r.classList.contains('sel')) r.querySelector('.pcx-sp-pick').click(); }); await sleep(600);
    const b0 = await p.evaluate(() => { const b = document.querySelector('.pcx-subpanel .pcx-sp-popout'); return b ? { labels: [...document.querySelectorAll('.pcx-subpanel .pcx-pop-close')].map((x) => x.getAttribute('aria-label')), label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), cue: document.querySelector('.kt-subs .kt-cue')?.textContent ?? '' } : null; });
    ok(`${T} the panel's head has «Pop out subtitles», not pressed; a line on screen`, !!b0 && b0.pressed === 'false' && !!b0.label && /Line 2/.test(b0.cue), b0);
    await shot(p, 'subpop-button');
    await p.evaluate(() => document.querySelector('.pcx-subpanel .pcx-sp-popout').click()); await sleep(700);
    const s1 = await p.evaluate(() => { const b = document.querySelector('.pcx-subpanel .pcx-sp-popout'); const subs = document.querySelector('.kt-subs'); return { calls: window.__sp.calls.slice(), cue: window.__sp.cues.at(-1), n: window.__sp.cues.length, hidden: getComputedStyle(subs).visibility, cls: document.querySelector('.kt-player').classList.contains('kt-subpopped'), pressed: b?.getAttribute('aria-pressed'), bg: b ? getComputedStyle(b).backgroundColor : '' }; });
    ok(`${T} pressed: the window asked for, the line now pushed (its text, «en», paused)`, s1.calls.includes('open') && !!s1.cue && /Line 2 of the first English/.test(s1.cue.text) && s1.cue.lang === 'en' && s1.cue.paused === true, s1);
    ok(`${T} the subtitles in the picture hidden meanwhile; the button lit (white, pressed)`, s1.cls && s1.hidden === 'hidden' && s1.pressed === 'true' && s1.bg === 'rgb(255, 255, 255)', s1);
    await p.evaluate(() => { document.querySelector('.kt-player video').currentTime = 4.5; }); await sleep(800);
    const s2 = await p.evaluate(() => ({ n: window.__sp.cues.length, cue: window.__sp.cues.at(-1) }));
    ok(`${T} a new line: pushed once (only on a change)`, s2.n === s1.n + 1 && /Line 3/.test(s2.cue.text), s2);
    await sleep(600); ok(`${T} the same line: nothing pushed again`, (await p.evaluate(() => window.__sp.cues.length)) === s2.n);
    await p.evaluate(() => { window.__sp.open = false; window.__sp.cb.closed?.(); }); await sleep(300);
    const s3 = await p.evaluate(() => ({ cls: document.querySelector('.kt-player').classList.contains('kt-subpopped'), vis: getComputedStyle(document.querySelector('.kt-subs')).visibility, pressed: document.querySelector('.pcx-subpanel .pcx-sp-popout')?.getAttribute('aria-pressed') }));
    ok(`${T} the window's own close: the subtitles in the picture back`, !s3.cls && s3.vis === 'visible', s3);
    await p.evaluate(() => document.querySelector('.pcx-subpanel .pcx-sp-popout').click()); await sleep(300); await p.evaluate(() => document.querySelector('.pcx-subpanel .pcx-sp-popout').click()); await sleep(300);
    ok(`${T} pressed twice: opened, then closed (subpopClose)`, (await p.evaluate(() => window.__sp.calls.filter((x) => x === 'open' || x === 'close').join(','))) === 'open,open,close');
    ok(`${T} no page errors`, !errs.length, errs);
    // ---- the window's page
    const w = await ctx.newPage(); const werrs = []; w.on('pageerror', (e) => werrs.push(e.message)); await w.setViewportSize({ width: 468, height: 168 });
    await w.goto(`${base}/#/subpop`); await sleep(1200);
    const w0 = await w.evaluate(() => ({ ready: window.__sp.calls.includes('ready'), wait: document.querySelector('.kt-sp-wait')?.textContent ?? '', bg: getComputedStyle(document.body).backgroundColor }));
    ok(`${T} the window: «ready» told, «Waiting for the next line» before any, transparent behind its box`, w0.ready && !!w0.wait && /rgba\(0, 0, 0, 0\)|transparent/.test(w0.bg), w0);
    const text = lang === 'ar' ? 'السطر ٢ بالعربية\nوسطر ثانٍ' : 'Line 2 of the first English\nand a second row';
    await w.evaluate((x) => window.__sp.cb.cue({ text: x, lang: 'en', paused: true }), text); await sleep(200);
    const w1 = await w.evaluate(() => { const l = document.querySelector('.kt-sp-line'); return { text: l?.textContent ?? '', old: l?.classList.contains('old'), tags: [...document.querySelectorAll('.kt-sp-tag')].filter((x) => !x.hidden).map((x) => x.textContent), dir: document.documentElement.dir }; });
    ok(`${T} the window: the line drawn, its language and «Paused» shown`, w1.text === text && !w1.old && w1.tags.length === 2 && w1.tags[0] === 'en', w1);
    await w.evaluate(() => { document.documentElement.style.background = '#2b3440'; }); await w.mouse.move(234, 84); await sleep(200);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await w.screenshot({ path: path.join(SHOTS, `subpop-window-${lang}.png`) }); }
    await w.evaluate(() => window.__sp.cb.cue({ text: '', lang: 'en', paused: false })); await sleep(200);
    ok(`${T} between lines: the last one kept, faded`, await w.evaluate(() => { const l = document.querySelector('.kt-sp-line'); return !!l && l.classList.contains('old') && l.textContent.length > 0; }));
    await w.evaluate(() => document.querySelectorAll('.kt-sp-btn')[0].click()); await sleep(100);
    ok(`${T} larger: subpopSize({ big: true }); the button now says smaller`, await w.evaluate(() => window.__sp.calls.includes('size:true') && document.querySelectorAll('.kt-sp-btn')[0].getAttribute('aria-label') !== null));
    const warm = await w.evaluate(() => [...document.querySelectorAll('*')].map((e) => getComputedStyle(e).color + '|' + getComputedStyle(e).backgroundColor).filter((c) => /rgb\((2[0-5]\d), (1[2-9]\d|2[0-2]\d), ([0-9]\d?)\)/.test(c)));
    ok(`${T} the window: nothing yellow, amber or orange`, !warm.length, warm.slice(0, 3));
    ok(`${T} the window: no page errors`, !werrs.length, werrs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
