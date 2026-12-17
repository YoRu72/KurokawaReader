// node tests/fontnetui.cjs [en|ar] [phone|pc] [--shots <dir>] — online fonts, the screens (src/player/fontNet/ui.ts).
// The player's Fonts list (the «Details» of «Fonts for this subtitle»), on a stubbed phone (412) and a computer-wide
// window: a styled track asking for one font found in the video and seven found nowhere; the first source answered
// here by its paths only (nothing leaves the test) — one family fetched for real, one not found; the others' states
// told by the engine's test hook (searching, needs you, too big, offline). Each row shows its
// state; a state told while the list is open redraws it; «Search again» asks again though the day's miss is kept; the
// switch turned off → no request, no «Search again»; opened and closed 10× → the engine's listeners and the window's
// listeners as before. Settings → Player → Subtitles → «Online fonts» (phone and computer): the switch, three sources
// moved up/down, «Test» on one, a section's switch, then every source the app has by folded section (one opened scrolls in its own box, each row with its switch, scripts and «Test»; the last moved up stays in view; the search finds one), «Wi-Fi only» on the phone only, nothing phone-worded on a computer, the fetched fonts listed with the
// cache line, «Clear» empties them, the switch off hides the rest. No page errors. Made-up font names only.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const KINDS = argv.includes('phone') ? ['phone'] : argv.includes('pc') ? ['pc'] : ['phone', 'pc'];
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 480000).unref();

/** A made-up tiny font: an sfnt with only a name table. */
function makeFont(family, pad = 64) {
  const names = [[1, family], [4, family], [6, family.replace(/\s+/g, '')]]; const strs = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const nameLen = 6 + names.length * 12 + strs.reduce((a, b) => a + b.length, 0); const buf = Buffer.alloc(12 + 16 + nameLen + pad);
  buf.writeUInt32BE(0x00010000, 0); buf.writeUInt16BE(1, 4); buf.write('name', 12, 'latin1'); buf.writeUInt32BE(28, 20); buf.writeUInt32BE(nameLen, 24);
  const t = 28; buf.writeUInt16BE(0, t); buf.writeUInt16BE(names.length, t + 2); buf.writeUInt16BE(6 + names.length * 12, t + 4); let off = 0;
  names.forEach(([id], i) => { const r = t + 6 + i * 12; buf.writeUInt16BE(3, r); buf.writeUInt16BE(1, r + 2); buf.writeUInt16BE(0x409, r + 4); buf.writeUInt16BE(id, r + 6); buf.writeUInt16BE(strs[i].length, r + 8); buf.writeUInt16BE(off, r + 10); off += strs[i].length; });
  let p = t + 6 + names.length * 12; for (const s of strs) { s.copy(buf, p); p += s.length; } return buf;
}
const MISSING = ['Alder Made Up', 'Birch Made Up', 'Cedar Made Up', 'Dune Made Up', 'Elm Made Up', 'Fern Made Up', 'Gale Made Up'];
const FETCHABLE = ['Alder Made Up', 'Hazel Made Up', 'Ivy Made Up'];
const fonts64 = Object.fromEntries(FETCHABLE.map((f) => [f, makeFont(f, 4000).toString('base64')]));
const HEAD = `[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Caladea,60,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,40,1\n${MISSING.map((f, i) => `Style: S${i},${f},50,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,1,8,10,10,40,1\n`).join('')}\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.50,0:00:01.50,Default,,0,0,0,,Hello\n`;
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; if (p.startsWith('/ass/')) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(HEAD); return; } const f = p.startsWith('/font/') ? FONT : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

/** The page's side: the test hook asked for, window listeners counted, the first source answered by its paths. */
function init([port, lang, kind, fonts64, settings]) {
  window.__ktFontNetTest = true; window.__http = [];
  const cnt = {}; window.__listeners = cnt; const add = window.addEventListener.bind(window); const rem = window.removeEventListener.bind(window); const seen = new WeakMap();
  window.addEventListener = (ty, fn, o) => { const k = `${ty}|${!!(o === true || (o && o.capture))}`; let s = seen.get(fn); if (!s) seen.set(fn, (s = new Set())); if (!s.has(k)) { s.add(k); cnt[ty] = (cnt[ty] || 0) + 1; } return add(ty, fn, o); };
  window.removeEventListener = (ty, fn, o) => { const k = `${ty}|${!!(o === true || (o && o.capture))}`; const s = seen.get(fn); if (s && s.has(k)) { s.delete(k); cnt[ty]--; } return rem(ty, fn, o); };
  const slugOf = (f) => f.toLowerCase().replace(/\s+/g, '-'); const bySlug = Object.fromEntries(Object.keys(fonts64).map((f) => [slugOf(f), f]));
  const httpStub = async (o) => {
    const pth = decodeURIComponent(new URL(o.url).pathname); window.__http.push(pth);
    if (pth.startsWith('/search/')) { const fam = pth.slice(8); const hit = fonts64[fam]; return { status: 200, url: o.url, headers: {}, body: `<html><body>${hit ? `<a href="/${slugOf(fam)}-font-download.html">${fam}</a>` : '<p>Nothing</p>'}</body></html>` }; }
    let m = /^\/(.+)-font-download\.html$/.exec(pth); if (m && bySlug[m[1]]) return { status: 200, url: o.url, headers: {}, body: `<html><body><p>Free for personal use</p><a href="/wp-content/fonts/x/${m[1]}.ttf">Download</a></body></html>` };
    m = /^\/wp-content\/fonts\/x\/(.+)\.ttf$/.exec(pth); if (m && bySlug[m[1]]) return { status: 200, url: o.url, headers: {}, body: fonts64[bySlug[m[1]]] };
    return { status: 404, url: o.url, headers: {}, body: '' };
  };
  const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
  const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  const DIR = '/data/app/files/subfonts';
  if (kind === 'pcset') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'win32', list: async () => [], onTasks: () => () => {}, http: httpStub, fontDirs: async () => [], fontIndex: async () => [] });
  else {
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => window.__calls.push(['open', o.url]), mpvSet: async () => undefined, mpvCommand: async () => undefined, mpvClose: async () => undefined, mpvGet: async () => ({ value: null }),
      fontsPut: async (o) => ({ path: `${DIR}/kt-${o.name}`, dir: DIR }),
      ffprobe: async () => ({ json: JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'h264' }, { index: 1, codec_type: 'subtitle', codec_name: 'ass', tags: { language: 'eng' } }, { index: 2, codec_type: 'attachment', codec_name: 'ttf', tags: { filename: 'Caladea-Bold.ttf', mimetype: 'font/ttf' } }] }) }),
      ffmpeg: async () => ({ code: 0, log: '' }), writeTemp: async (o) => ({ path: `/cache/${o.name}` }),
      localUrl: async (o) => ({ url: /\.ttf$/.test(o.path) ? `http://127.0.0.1:${port}/font/x.ttf` : /\.ass$/.test(o.path) ? `http://127.0.0.1:${port}/ass/h.ass` : 'http://127.0.0.1:9/file' }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
      httpRequest: httpStub,
    }) } };
  }
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['en'], lang, uiMode: 'dark', ...settings })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1');
}
const ctxOf = (br, kind) => br.newContext({ ...(kind === 'phone' ? { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' } : { viewport: { width: 1280, height: 860 }, colorScheme: 'dark' }), ...(SHOTS ? { deviceScaleFactor: 2 } : {}) });
/** Controls closer than 8 px, overlapping, or smaller than the target, inside `sel`. */
const layoutCheck = (p, sel, min) => p.evaluate(([sel, min]) => {
  const root = document.querySelector(sel); if (!root) return ['no ' + sel];
  // (A control scrolled out of its own box — the sources list scrolls in one — is not on screen: left out.)
  const shown = (e, r) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { if (!/(auto|scroll|hidden)/.test(getComputedStyle(a).overflowY)) continue; const q = a.getBoundingClientRect(); if (r.bottom <= q.top + 1 || r.top >= q.bottom - 1) return false; } return true; };
  const els = [...root.querySelectorAll('button, input, [role="button"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && shown(e, r); });
  const bad = []; const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
  for (const e of els) { const b = box(e); const big = e.matches('input[type=checkbox]') ? b.h >= 28 : b.h >= min - 0.5 && b.w >= min - 0.5; if (!big) bad.push(`small ${e.className || e.tagName} ${Math.round(b.w)}x${Math.round(b.h)}`); }
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = box(els[i]), c = box(els[j]); const gx = Math.max(c.l - a.r, a.l - c.r), gy = Math.max(c.t - a.b, a.t - c.b); if (Math.max(gx, gy) < 8) bad.push(`close ${els[i].className || els[i].tagName} / ${els[j].className || els[j].tagName} ${Math.round(Math.max(gx, gy))}`); }
  for (const e of root.querySelectorAll('.kt-fontdet-name, .kt-fontdet-where, .kt-fontdet-net, .kt-fn-font-name, .src, .btn')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' && !(getComputedStyle(e).textOverflow === 'ellipsis' && e.title)) bad.push(`clipped ${e.className}`);
  return bad;
}, [sel, min]);

async function player(br, port, lang, kind) {
  const L = `${kind} ${lang} list:`; const T = (en, ar) => (lang === 'ar' ? ar : en);
  // (Only the first source on: it is answered by its paths alone, so «not found» comes once it has answered.)
  const ctx = await ctxOf(br, kind); await ctx.addInitScript(init, [port, lang, kind, fonts64, { onlineFonts: { sources: SOURCE_IDS.map((id) => ({ id, on: id === 's1' })) } }]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
  await p.evaluate((lbl) => document.querySelector(`.task-card button[aria-label="${lbl}"]`).click(), T('Play', 'تشغيل')); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 8000 }).catch(() => undefined);
  await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'ass', title: 'Styled', selected: true }]) }); e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 30 }); let t = 30; window.__tick = setInterval(() => { t += 0.5; e('mpv', { prop: 'time-pos', value: t }); }, 500); });
  // (The engine's first pass: Alder fetched, the others not found — then the hook is there.)
  await p.waitForFunction((fams) => window.__ktFontNet && fams.every((f) => { const s = window.__ktFontNet.stateOf(f)?.state; return s && s !== 'searching'; }), MISSING, { timeout: 60000 }).catch(() => undefined);
  await p.waitForTimeout(1500);
  ok(`${L} the engine's first pass (Alder ${await p.evaluate(() => window.__ktFontNet?.stateOf('Alder Made Up')?.state)}, Gale ${await p.evaluate(() => window.__ktFontNet?.stateOf('Gale Made Up')?.state)})`, await p.evaluate(() => window.__ktFontNet?.stateOf('Alder Made Up')?.state === 'saved' && window.__ktFontNet.stateOf('Gale Made Up')?.state === 'notFound'));
  // The other states, told as the engine would.
  await p.evaluate(() => { const N = window.__ktFontNet; N._tell({ family: 'Birch Made Up', state: 'searching', tried: [] }); N._tell({ family: 'Cedar Made Up', state: 'needsUser', host: 'source.invalid', tried: [] }); N._tell({ family: 'Elm Made Up', state: 'tooBig', tried: [] }); N._tell({ family: 'Fern Made Up', state: 'offline', tried: [] }); });
  const settings = async () => {
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.__close ? x.__close() : x.remove()));
    await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle|الترجمات/i.test(x.getAttribute('aria-label') || ''))?.click());
    await p.waitForSelector('.sheet .kt-subtab[data-tab="type"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="type"]').click()); await p.waitForSelector('.sheet [data-act="font-details"]', { timeout: 8000 });
  };
  // (A computer: the subtitles panel → «Subtitle appearance» → the font menu → «Fonts list».)
  const pcList = async () => {
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.__close ? x.__close() : x.remove()));
    if (!(await p.$('.pcx-sb-font'))) {
    await p.evaluate(() => document.querySelector('[data-ctl="subs-menu"]').click());
    await p.waitForSelector('.pcx-pop-close[aria-label="Subtitle appearance"], .pcx-pop-close[aria-label="مظهر الترجمة"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.pcx-pop-close[aria-label="Subtitle appearance"], .pcx-pop-close[aria-label="مظهر الترجمة"]').click());
    }
    await p.waitForSelector('.pcx-sb-font', { state: 'attached', timeout: 5000 }); await p.evaluate(() => document.querySelector('.pcx-sb-font').click());
    await p.waitForSelector('.pcx-sb-fonts', { state: 'attached', timeout: 5000 }); await p.evaluate(() => document.querySelector('.pcx-sb-fonts').click());
  };
  const openList = async () => { if (kind === 'pc') await pcList(); else { await settings(); await p.evaluate(() => document.querySelector('[data-act="font-details"]').click()); } await p.waitForSelector('.kt-fn-sheet .kt-fontdet-row', { timeout: 5000 }); await p.waitForTimeout(400); };
  const rows = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.kt-fn-sheet .kt-fontdet-row')].map((r) => [r.dataset.family, { place: r.dataset.place, net: r.dataset.net || '', where: r.querySelector('.kt-fontdet-where')?.textContent, line: r.querySelector('.kt-fontdet-net')?.textContent || '', act: r.querySelector('.kt-fontdet-act button')?.dataset.act || '', ring: !!r.querySelector('.kt-fn-ring'), spinner: !!r.querySelector('progress, .spinner') }])));
  await openList();
  let R = await rows();
  ok(`${L} one row per family (${Object.keys(R).length})`, Object.keys(R).length === 8, Object.keys(R));
  ok(`${L} in the video`, R['Caladea']?.place === 'file' && R['Caladea'].act === '' && (lang !== 'en' || R['Caladea'].where === 'In the video'), R['Caladea']);
  // (The first source named by its own label, as its definition gives it.)
  const S1 = await p.evaluate(() => window.__ktFontNet.sourceDefs().find((x) => x.id === 's1').label);
  ok(`${L} fetched: its source (no licence word), «Remove»`, R['Alder Made Up']?.net === 'saved' && R['Alder Made Up'].act === 'fn-remove' && (lang !== 'en' || (R['Alder Made Up'].where.includes(`Fetched · ${S1}`) && !/Personal|Licence|Free/.test(R['Alder Made Up'].where))) && !!S1 && R['Alder Made Up'].where.includes(S1), R['Alder Made Up']);
  ok(`${L} searching: the app's ring, no native spinner, no button`, R['Birch Made Up']?.net === 'searching' && R['Birch Made Up'].ring && !R['Birch Made Up'].spinner && R['Birch Made Up'].act === '', R['Birch Made Up']);
  ok(`${L} needs you, with «Open the check»`, R['Cedar Made Up']?.net === 'needsUser' && R['Cedar Made Up'].act === 'fn-check' && (lang !== 'en' || /Needs you/.test(R['Cedar Made Up'].line)), R['Cedar Made Up']);
  ok(`${L} too big`, R['Elm Made Up']?.net === 'tooBig' && (lang !== 'en' || /Too big/.test(R['Elm Made Up'].line)), R['Elm Made Up']);
  ok(`${L} offline`, R['Fern Made Up']?.net === 'offline' && (lang !== 'en' || /Offline/.test(R['Fern Made Up'].line)), R['Fern Made Up']);
  ok(`${L} not found, replaced by the fallback`, R['Gale Made Up']?.net === 'notFound' && R['Gale Made Up'].act === 'fn-again' && (lang !== 'en' || (/Not found online/.test(R['Gale Made Up'].line) && /^Missing — drawn in /.test(R['Gale Made Up'].where))), R['Gale Made Up']);
  const bad = await layoutCheck(p, '.kt-fn-sheet', kind === 'phone' ? 48 : 40); ok(`${L} no small, touching or clipped controls`, !bad.length, bad);
  if (SHOTS) { await p.evaluate(() => { const b = document.querySelector('.kt-fn-sheet .sheet-body'); if (b) b.scrollTop = 0; }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `fonts-list-${kind === 'phone' ? 'p412' : 'pc'}-${lang}.png`) }); }
  // Live: a state told while the list is open.
  await p.evaluate(() => window.__ktFontNet._tell({ family: 'Birch Made Up', state: 'notFound', tried: [] })); await p.waitForTimeout(300); R = await rows();
  ok(`${L} a state told while open redraws the row`, R['Birch Made Up']?.net === 'notFound' && R['Birch Made Up'].act === 'fn-again', R['Birch Made Up']);
  const look = await p.evaluate(() => [...document.querySelectorAll('.kt-fn-sheet .kt-fontdet-row')].map((r) => ({ f: r.dataset.family, bg: getComputedStyle(r).backgroundColor, lines: Math.round(r.querySelector('.kt-fontdet-lines').getBoundingClientRect().height / parseFloat(getComputedStyle(r.querySelector('.kt-fontdet-where')).lineHeight || '18')), act: (() => { const b = r.querySelector('.kt-fontdet-act'); if (!b) return 0; const a = b.getBoundingClientRect(), q = r.getBoundingClientRect(); return Math.abs((a.top + a.bottom) / 2 - (q.top + q.bottom) / 2); })() })));
  ok(`${L} no full-colour error rows (one background for all)`, new Set(look.map((x) => x.bg)).size === 1, look.map((x) => x.bg));
  if (kind === 'pc') { ok(`${L} computer: each row's text at most two lines under the name, buttons centred`, look.every((x) => x.lines <= 2 && x.act < 3), look); }
  // «Open the check»: the user is asked; only his «yes» asks the host again.
  const h0 = await p.evaluate(() => window.__http.filter((x) => x === '/search/Cedar Made Up').length);
  await p.evaluate(() => document.querySelector('.kt-fn-sheet [data-family="Cedar Made Up"] [data-act="fn-check"]').click()); await p.waitForSelector('.confirm-sheet', { timeout: 5000 });
  await p.evaluate(() => document.querySelector('.confirm-sheet .sheet-head .icon-btn').click()); await p.waitForTimeout(600);
  ok(`${L} «Open the check», answered no: nothing asked`, (await p.evaluate(() => window.__http.filter((x) => x === '/search/Cedar Made Up').length)) === h0);
  await p.evaluate(() => document.querySelector('.kt-fn-sheet [data-family="Cedar Made Up"] [data-act="fn-check"]').click()); await p.waitForSelector('.confirm-sheet .btn.primary', { timeout: 5000 });
  await p.evaluate(() => document.querySelector('.confirm-sheet .btn.primary').click());
  await p.waitForFunction((n) => window.__http.filter((x) => x === '/search/Cedar Made Up').length > n, h0, { timeout: 8000 }).catch(() => undefined);
  ok(`${L} …answered yes: that host asked again`, (await p.evaluate(() => window.__http.filter((x) => x === '/search/Cedar Made Up').length)) > h0);
  // Back online: the offline families asked again by themselves.
  // (A family that went offline before any answer: no miss kept for it.)
  await p.evaluate(() => window.__ktFontNet._tell({ family: 'Jade Made Up', state: 'offline', tried: [] }));
  const f0 = await p.evaluate(() => window.__http.filter((x) => x === '/search/Jade Made Up').length);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await p.waitForFunction((n) => window.__http.filter((x) => x === '/search/Jade Made Up').length > n, f0, { timeout: 8000 }).catch(() => undefined);
  ok(`${L} back online: the offline family asked again`, (await p.evaluate(() => window.__http.filter((x) => x === '/search/Jade Made Up').length)) > f0);
  await p.waitForTimeout(1200);
  // «Search again»: asked though the miss is kept a day.
  const before = await p.evaluate(() => window.__http.filter((x) => x === '/search/Gale Made Up').length);
  await p.evaluate(() => document.querySelector('.kt-fn-sheet [data-family="Gale Made Up"] [data-act="fn-again"]').click());
  await p.waitForFunction((n) => window.__http.filter((x) => x === '/search/Gale Made Up').length > n, before, { timeout: 8000 }).catch(() => undefined);
  ok(`${L} «Search again» asks again (forced past the day's miss)`, (await p.evaluate(() => window.__http.filter((x) => x === '/search/Gale Made Up').length)) > before);
  await p.waitForTimeout(600);
  // The switch off: no «Search again», and no request.
  await p.evaluate(() => document.querySelector('.kt-fn-sheet [data-fn="enabled"] input').click()); await p.waitForTimeout(400);
  const off = await p.evaluate(() => ({ set: JSON.parse(localStorage.getItem('kt.settings')).onlineFonts, again: document.querySelectorAll('.kt-fn-sheet [data-act="fn-again"]').length }));
  const n0 = await p.evaluate(() => window.__http.length); await p.evaluate(() => window.__ktFontNet.ensureFonts(['Hazel Made Up'], { force: true })); await p.waitForTimeout(1500);
  ok(`${L} switch off: setting saved, no «Search again», no request`, off.set?.enabled === false && off.again === 0 && (await p.evaluate(() => window.__http.length)) === n0, [off, n0]);
  await p.evaluate(() => document.querySelector('.kt-fn-sheet [data-fn="enabled"] input').click()); await p.waitForTimeout(400);
  // Open and close 10×: listeners as before.
  const counts = () => p.evaluate(() => { window.dispatchEvent(new CustomEvent('kt-fontreport')); window.dispatchEvent(new CustomEvent('kt-subslots')); return new Promise((r) => setTimeout(() => r({ subs: window.__ktFontNet._subCount(), win: Object.values(window.__listeners).reduce((a, b) => a + b, 0), rep: window.__listeners['kt-fontreport'] || 0, hold: window.__ktFontNet.retryHolders(), by: { ...window.__listeners } }), 200)); });
  // (One round first: what the app installs once — on first use, not per sheet — is in the count before.)
  await p.evaluate(() => document.querySelectorAll('.sheet').forEach((x) => x.__close?.())); for (let i = 0; i < 2; i++) { await openList(); await p.evaluate(() => document.querySelector('.kt-fn-sheet .sheet-head .icon-btn')?.click()); await p.waitForFunction(() => !document.querySelector('.kt-fn-sheet'), null, { timeout: 3000 }).catch(() => undefined); } await p.waitForTimeout(300); const c0 = await counts();   // (two rounds, closed as below: a computer's style bar, opened on the way, stays open as it does in the loop)
  const trail = [];
  for (let i = 0; i < 10; i++) { await openList(); trail.push(await p.evaluate(() => [...document.querySelectorAll('.sheet')].map((x) => x.className).join('+'))); await p.evaluate(() => document.querySelector('.kt-fn-sheet .sheet-head .icon-btn')?.click()); await p.waitForFunction(() => !document.querySelector('.kt-fn-sheet'), null, { timeout: 3000 }).catch(() => undefined); }
  if (trail.some((x) => !/kt-fn-sheet/.test(x))) console.log('     sheets seen:', trail.join(' | '));
  await p.waitForTimeout(400); const c1 = await counts();
  const diff = Object.entries(c1.by).filter(([k, v]) => v !== (c0.by[k] || 0)); delete c0.by; delete c1.by;
  ok(`${L} open/close 10×: listeners unchanged (${JSON.stringify(c0)} → ${JSON.stringify(c1)} ${JSON.stringify(diff)})`, c1.subs === c0.subs && c1.win === c0.win && c1.rep === c0.rep && c1.hold === c0.hold && c0.hold === 1, [c0, c1]);
  ok(`${L} no page errors`, !errs.length, errs);
  await ctx.close();
}

async function settingsGroup(br, port, lang, kind) {
  const L = `${kind} ${lang} settings:`;
  const ctx = await ctxOf(br, kind); await ctx.addInitScript(init, [port, lang, kind === 'pc' ? 'pcset' : 'phone', fonts64, {}]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const go = async () => {
    await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForSelector('#player .set-subs', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(400);
    const open = await p.evaluate(() => document.querySelector('.set-sub[data-sub="subtitles"]')?.classList.contains('open')); if (!open) await p.evaluate(() => document.querySelector('.set-sub-head[data-sub="subtitles"]').click());
    await p.waitForSelector('.kt-fn-group .kt-fn-sec', { state: 'attached', timeout: 8000 }); await p.waitForTimeout(300);
  };
  await go();
  // Two fonts fetched (the first source, answered here), three sources defined.
  await p.waitForFunction(() => !!window.__ktFontNet, null, { timeout: 8000 }).catch(() => undefined);
  const got = await p.evaluate(() => window.__ktFontNet.ensureFonts(['Hazel Made Up', 'Ivy Made Up']));
  ok(`${L} two made-up fonts fetched for the list`, got['Hazel Made Up'] === 'saved' && got['Ivy Made Up'] === 'saved', got);
  await p.evaluate(() => { const N = window.__ktFontNet; window.__realDefs = N.sourceDefs(); const s1 = N.sourceDefs().find((x) => x.id === 's1'); N._configure({ sources: [s1, { ...s1, id: 's2', label: 'Source 2' }, { ...s1, id: 's3', label: 'Source 3' }] }); });
  // (Turned off and on: the group drawn again from the engine as it is now.)
  for (let i = 0; i < 2; i++) { await p.evaluate(() => document.querySelector('.kt-fn-group [data-fn="enabled"] input').click()); await p.waitForTimeout(300); }
  // (The sources come folded by section: the one section here opened.)
  await p.evaluate(() => document.querySelector('.kt-fn-sec [data-act="fn-group"]').click()); await p.waitForTimeout(200);
  await p.waitForFunction(() => document.querySelectorAll('.kt-fn-group .kt-fn-src').length === 3 && document.querySelectorAll('.kt-fn-group .kt-fn-font').length === 2, null, { timeout: 8000 }).catch(() => undefined);
  const g = await p.evaluate(() => { const b = document.querySelector('.kt-fn-group'); return { text: b.innerText, srcs: [...b.querySelectorAll('.kt-fn-src')].map((x) => x.dataset.src), fonts: b.querySelectorAll('.kt-fn-font').length, wifi: !!b.querySelector('[data-fn="wifi"]'), skip: !!b.querySelector('[data-fn="skip"]'), keep: b.querySelector('[data-fn="keep"] input')?.checked, on: b.querySelector('[data-fn="enabled"] input')?.checked, cache: b.querySelector('.kt-fn-cache-text')?.textContent, switches: b.querySelectorAll('input[type=checkbox][role=switch]').length, boxes: [...b.querySelectorAll('input[type=checkbox]')].filter((x) => getComputedStyle(x).appearance !== 'none').length }; });
  ok(`${L} on, three sources in order, no licence switch, «keep» off by default where it is offered`, g.on && !g.skip && g.keep !== true && g.srcs.join() === 's1,s2,s3', g);
  ok(`${L} switches, never plain check boxes (${g.switches})`, g.switches >= (kind === 'phone' ? 5 : 4) && g.boxes === 0, g);
  ok(`${L} «Wi-Fi only» ${kind === 'phone' ? 'on the phone' : 'not on a computer'}`, g.wifi === (kind === 'phone'), g.wifi);
  if (kind === 'pc') ok(`${L} nothing phone-worded`, !/\btap\b|mobile data|بيانات الجوال/i.test(g.text), g.text);
  ok(`${L} the cache line and the fetched fonts (${g.cache})`, g.fonts === 2 && (lang !== 'en' || /^Fetched fonts: 2 · .+ of \u2066?500 MB\u2069?$/.test(g.cache)), g);
  const bad = await layoutCheck(p, '.kt-fn-group', kind === 'phone' ? 48 : 40); ok(`${L} no small, touching or clipped controls`, !bad.length, bad);
  if (SHOTS) {
    if (kind === 'phone') { await p.evaluate(() => { const g = document.querySelector('.kt-fn-group'); g.scrollIntoView({ block: 'start' }); let sc = g.parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; (sc || document.scrollingElement).scrollTop -= 230; }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `settings-group-p412-${lang}.png`) }); }
    else {
      // (A computer's settings pane scrolls by its own means: its sub-group shot whole, the online group cut out of it.)
      await p.waitForTimeout(450); const buf = await p.locator('.set-sub[data-sub="subtitles"]').first().screenshot();
      const box = await p.evaluate(() => { const a = document.querySelector('.set-sub[data-sub="subtitles"]').getBoundingClientRect(); const b = document.querySelector('.kt-fn-group').getBoundingClientRect(); const k = devicePixelRatio; return { left: Math.max(0, Math.round((b.left - a.left) * k)), top: Math.max(0, Math.round((b.top - a.top - 8) * k)), width: Math.round(b.width * k), height: Math.round((b.height + 16) * k) }; });
      let sharp = null; try { sharp = require('sharp'); } catch { /* not installed: the group shot alone */ }
      if (sharp) await sharp(buf).extract(box).toFile(path.join(SHOTS, `settings-group-pc-${lang}.png`)); else { await p.evaluate(() => document.querySelector('.kt-fn-group').scrollIntoView({ block: 'start', behavior: 'instant' })); await p.waitForTimeout(500); const clip = await p.evaluate(() => { const e = document.querySelector('.kt-fn-group'); const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: r.width + 16, height: Math.min(r.height + 16, innerHeight - Math.max(0, r.top - 8)) }; }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `settings-group-pc-${lang}.png`), clip }); }
    }
  }
  // Moved: the first source down.
  await p.evaluate(() => document.querySelector('.kt-fn-src[data-src="s1"] [data-act="fn-down"]').click()); await p.waitForTimeout(400);
  const ord = await p.evaluate(() => ({ dom: [...document.querySelectorAll('.kt-fn-src')].map((x) => x.dataset.src).join(), saved: (JSON.parse(localStorage.getItem('kt.settings')).onlineFonts?.sources ?? []).map((x) => x.id).join() }));
  ok(`${L} «Move down»: order saved (${ord.saved})`, ord.dom === 's2,s1,s3' && ord.saved === 's2,s1,s3', ord);
  await p.evaluate(() => document.querySelector('.kt-fn-src[data-src="s3"] input').click()); await p.waitForTimeout(300);
  ok(`${L} a source switched off is saved`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).onlineFonts.sources.find((x) => x.id === 's3')?.on === false));
  // «Test» on one source (answered by this test's stub): its result in its row; the rest of the row as it was.
  await p.evaluate(() => document.querySelector('.kt-fn-src[data-src="s2"] [data-act="fn-test"]').click());
  await p.waitForFunction(() => { const l = document.querySelector('.kt-fn-src[data-src="s2"] .kt-fn-src-last'); return l && !l.querySelector('.kt-fn-ring') && /\S/.test(l.textContent); }, null, { timeout: 8000 }).catch(() => undefined);
  const tl = await p.evaluate(() => ({ line: document.querySelector('.kt-fn-src[data-src="s2"] .kt-fn-src-last')?.textContent ?? '', stat: window.__ktFontNet.sourceStats?.().s2?.test?.r }));
  ok(`${L} «Test» on a source: its result in its row (${tl.line})`, !!tl.line && !!tl.stat, tl);
  // The section's own switch (one of the three is off, so it shows off): all of it on, then all off; saved.
  const flip = async () => { await p.evaluate(() => document.querySelector('.kt-fn-sec .kt-fn-gsw input').click()); await p.waitForTimeout(400); return p.evaluate(() => ({ sw: document.querySelector('.kt-fn-sec .kt-fn-gsw input').checked, saved: (JSON.parse(localStorage.getItem('kt.settings')).onlineFonts.sources ?? []).filter((x) => ['s1', 's2', 's3'].includes(x.id)).map((x) => x.on) })); };
  const f1 = await flip(); const f2 = await flip();
  ok(`${L} a section's switch turns all of it on, then off (saved)`, f1.sw && f1.saved.length === 3 && f1.saved.every((x) => x === true) && !f2.sw && f2.saved.every((x) => x === false), [f1, f2]);
  await flip();
  // Every source the app has: by section, each folded with its count; one opened scrolls in its own box, each row with
  // its switch and the scripts it covers; the last moved up stays in view, saved; the search finds a source by its name.
  // (The app's own definitions: their names and scripts as the user sees them; nothing is asked of them here.)
  const ids = await p.evaluate(() => { window.__ktFontNet._configure({ sources: window.__realDefs }); return window.__realDefs.map((x) => x.id); });
  for (let i = 0; i < 2; i++) { await p.evaluate(() => document.querySelector('.kt-fn-group [data-fn="enabled"] input').click()); await p.waitForTimeout(300); }
  await p.waitForFunction(() => document.querySelectorAll('.kt-fn-group .kt-fn-sec').length === 5, null, { timeout: 8000 }).catch(() => undefined);
  const secs = await p.evaluate(() => [...document.querySelectorAll('.kt-fn-sec')].map((x) => ({ g: x.dataset.group, rows: x.querySelectorAll('.kt-fn-src').length, head: x.querySelector('.kt-fn-gname small')?.textContent })));
  const total = await p.evaluate(() => document.querySelector('.kt-fn-total')?.textContent ?? '');
  ok(`${L} ${ids.length} sources in five sections, each with its count (${total}); only the one opened before shows its rows`, ids.length >= 120 && secs.length === 5 && secs.every((x) => (x.g === 'arabic' || x.rows === 0) && /\S/.test(x.head || '')), secs);
  await p.evaluate(() => document.querySelector('.kt-fn-sec[data-group="latin"] [data-act="fn-group"]').click()); await p.waitForTimeout(400);
  const ten = await p.evaluate(() => { const box = document.querySelector('.kt-fn-srcs'); const rows = [...box.querySelectorAll('.kt-fn-sec[data-group="latin"] .kt-fn-src')]; return { n: rows.length, scrolls: box.scrollHeight > box.clientHeight + 8 && /(auto|scroll)/.test(getComputedStyle(box).overflowY), switches: rows.filter((r) => r.querySelector('input[role="switch"]')).length, covers: rows.filter((r) => r.querySelector('.kt-fn-src-covers')?.textContent).length, tests: rows.filter((r) => r.querySelector('[data-act="fn-test"]')).length, h: box.clientHeight }; });
  ok(`${L} the Latin section opened: ${ten.n} rows scroll in their box (${ten.h}px), each with its switch, scripts and «Test»`, ten.n >= 30 && ten.scrolls && ten.switches === ten.n && ten.covers === ten.n && ten.tests === ten.n, ten);
  // The sources' head (name, count, search) held at the top while the page scrolls through the list, nothing over it.
  { const st = await p.evaluate(async () => { const head = document.querySelector('.kt-fn-srchead'); if (!head) return { missing: true }; const box = document.querySelector('.kt-fn-srcs'); let sc = head.parentElement; while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement; sc = sc || document.scrollingElement;
      // (A pane that does not scroll by itself here — the computer's fixture lets the page grow — has nothing to pin to: the head's own rule checked.)
      if (sc.scrollHeight <= sc.clientHeight + 1) { const c = getComputedStyle(head); return { unbounded: true, sticky: c.position === 'sticky' && c.top === '0px', solid: (/rgba?\(([^)]+)\)/.exec(c.backgroundColor)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number)[3] ?? 1) >= 0.95, bg: c.backgroundColor }; }
      const top0 = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top; sc.scrollTop += box.getBoundingClientRect().top - top0 + 120; await new Promise((r) => setTimeout(r, 300));
      const h = head.getBoundingClientRect(); const q = document.querySelector('.kt-fn-q').getBoundingClientRect(); const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      const bg = getComputedStyle(head).backgroundColor; const clips = []; for (let e = head.parentElement; e && e !== sc; e = e.parentElement) { const c = getComputedStyle(e); if (c.overflowY !== 'visible' || c.overflowX !== 'visible') clips.push(`${e.tagName}.${[...e.classList].join('.')} ${c.overflowX}/${c.overflowY}`); }
      return { clips, scroller: `${sc.tagName}.${[...(sc.classList || [])].join('.')}`, pinned: Math.abs(h.top - Math.max(top0, 0)) <= 8, onTop: hit?.classList.contains('kt-fn-q') ?? false, solid: !/rgba\([^)]*,\s*0(\.\d+)?\)$|transparent/.test(bg) || /,\s*0?\.9\d*\)$/.test(bg), bg, top: Math.round(h.top), top0: Math.round(top0) }; });
    ok(`${L} the sources' head stays at the top over the scrolling list, nothing drawn over its search`, ((st.pinned && st.onTop) || (st.unbounded && st.sticky)) && st.solid, st);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `settings-srchead-${kind}-${lang}.png`) }); }
  if (SHOTS) { await p.evaluate(() => document.querySelector('.kt-fn-sources').scrollIntoView({ block: 'center', behavior: 'instant' })); await p.waitForTimeout(500); const clip = await p.evaluate(() => { const e = document.querySelector('.kt-fn-sources'); const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: r.width + 16, height: Math.min(r.height + 16, innerHeight - Math.max(0, r.top - 8)) }; }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `sources-${kind === 'phone' ? 'p412' : 'pc'}-${lang}.png`), clip }); }
  await p.evaluate(() => { const b = document.querySelector('.kt-fn-srcs'); b.scrollTop = b.scrollHeight; }); await p.waitForTimeout(200);
  const sel = '.kt-fn-sec[data-group="latin"] .kt-fn-src';
  const last = await p.evaluate((q) => [...document.querySelectorAll(q)].at(-1).dataset.src, sel); const prev = await p.evaluate((q) => [...document.querySelectorAll(q)].at(-2).dataset.src, sel);
  await p.evaluate((id) => document.querySelector(`.kt-fn-src[data-src="${id}"] [data-act="fn-up"]`).click(), last); await p.waitForTimeout(500);
  const mv = await p.evaluate(([id, prev, q]) => { const box = document.querySelector('.kt-fn-srcs'); const row = box.querySelector(`.kt-fn-src[data-src="${id}"]`); const a = box.getBoundingClientRect(), b = row.getBoundingClientRect(); const saved = (JSON.parse(localStorage.getItem('kt.settings')).onlineFonts?.sources ?? []).map((x) => x.id); return { dom: [...box.querySelectorAll(q)].map((x) => x.dataset.src).slice(-2).join(), saved: saved.indexOf(id) < saved.indexOf(prev), inView: b.top >= a.top - 1 && b.bottom <= a.bottom + 1, focus: document.activeElement?.closest('.kt-fn-src')?.dataset.src }; }, [last, prev, sel]);
  ok(`${L} the section's last moved up — saved, still in view in its box, focus kept on it`, mv.dom === `${last},${prev}` && mv.saved && mv.inView && mv.focus === last, mv);
  const label = await p.evaluate(() => document.querySelector('.kt-fn-sec[data-group="cjk"]') && [...document.querySelectorAll('.kt-fn-sec')].length && window.__realDefs.find((d) => d.id === 'm86')?.label);
  await p.fill('.kt-fn-q', label.slice(0, 6)); await p.waitForTimeout(300);
  const found = await p.evaluate(() => [...document.querySelectorAll('.kt-fn-src')].map((x) => x.dataset.src));
  await p.fill('.kt-fn-q', 'zzqq-none'); await p.waitForTimeout(300); const nothing = await p.evaluate(() => !!document.querySelector('.kt-fn-srcs .kt-fn-none') && !document.querySelector('.kt-fn-src'));
  await p.fill('.kt-fn-q', ''); await p.waitForTimeout(300);
  ok(`${L} the search: a source found by part of its name, its section opened (${found.join(' ')}); nothing for a made-up word`, found.includes('m86') && found.length < 10 && nothing, { found, nothing });
  // Clear: asked, then empty.
  await p.evaluate(() => document.querySelector('[data-act="fn-clear"]').click()); await p.waitForSelector('.confirm-sheet .btn.primary', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.confirm-sheet .btn.primary').click());
  await p.waitForFunction(() => document.querySelectorAll('.kt-fn-group .kt-fn-font').length === 0, null, { timeout: 5000 }).catch(() => undefined);
  const after = await p.evaluate(async () => ({ rows: document.querySelectorAll('.kt-fn-group .kt-fn-font').length, kept: (await window.__ktFontNet.fetchedFonts()).length, none: !!document.querySelector('.kt-fn-none'), cache: document.querySelector('.kt-fn-cache-text')?.textContent }));
  ok(`${L} «Clear» empties the cache (${after.cache})`, after.rows === 0 && after.kept === 0 && after.none, after);
  // The switch off hides the rest; saved.
  await p.evaluate(() => document.querySelector('.kt-fn-group [data-fn="enabled"] input').click()); await p.waitForTimeout(300);
  ok(`${L} switched off: the rest hidden, saved`, await p.evaluate(() => document.querySelector('.kt-fn-rest').hidden && JSON.parse(localStorage.getItem('kt.settings')).onlineFonts.enabled === false));
  ok(`${L} no page errors`, !errs.length, errs);
  await ctx.close();
}

/** The ids of the app's sources (read from its definitions: their names are never written here). */
let SOURCE_IDS = [];
(async () => {
  { const out = require('esbuild').buildSync({ stdin: { contents: "export { SOURCES } from './sources';", resolveDir: path.join(__dirname, '..', 'src', 'player', 'fontNet'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty' } }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); SOURCE_IDS = m.exports.SOURCES.map((d) => d.id); }
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const lang of LANGS) for (const kind of KINDS) { await player(br, port, lang, kind); await settingsGroup(br, port, lang, kind); }
  await br.close(); web.close();
  console.log(`\nfontnetui: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
