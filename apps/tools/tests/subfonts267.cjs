// node tests/subfonts267.cjs — Tools 0.26.7: subtitle fonts on the phone's mpv, at the level of the exact calls the page
// makes (a stubbed phone; the native side is not run here). Alone (node): the open options and the writes of a font
// change in their order; the «Fonts for this subtitle» rows. On the phone: a local MKV with an ASS track and a font
// attachment — the open options keep the ASS track's own fonts (no style override), the track's head is read, its
// fonts reported (found in the video / missing), the found ones put in mpv's fonts folder and the renderer rebuilt
// once; «Fonts for this subtitle: 1 found of 2 used» and «Details» in the subtitle settings, with the hint saying why a
// new font does not show on a styled track; a font change with «Use my style» off writes no override, with
// it on writes FontName=…, the rebuild always last and the track untouched; the fonts folder copied AFTER the open →
// one rebuild after the copy finished; an SRT track → the font written and rebuilt, no report; a font added to the app
// while playing is put in mpv's folder BEFORE its family is written; reopened with the switch on → the override in the
// open options. Made-up files only.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf'); const SRC = process.env.KT_SRC || path.join(__dirname, '..', 'src');
const HEAD = '[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Caladea,60,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,40,1\nStyle: Sign,Made Up Missing Face,50,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,1,8,10,10,40,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.50,0:00:01.50,Default,,0,0,0,,Hello\n';
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p.startsWith('/ass/')) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(HEAD); return; }
  const f = p.startsWith('/font/') ? FONT : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(f); res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 700))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const LANG = process.env.KT_LANG || 'en'; const SHOTS = process.env.KT_SHOTS || '';
const DIR = '/data/app/files/subfonts'; const UTHMAN = 'KFGQPC Uthman Taha Naskh';
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  // ---- alone
  try {
    const E = await load('player/subEngine.ts');
    const o1 = E.fontOpenOptions('Caladea', DIR, false), o2 = E.fontOpenOptions('Caladea', DIR, true);
    ok('open, switch off: folder + family, no style override (the ASS keeps its fonts)', o1['sub-fonts-dir'] === DIR && o1['sub-font'] === 'Caladea' && o1['sub-ass-style-overrides'] === 'Encoding=-1', o1);
    ok('open, «Use my style»: every style takes the font (FontName=…)', o2['sub-ass-style-overrides'] === 'Encoding=-1,FontName=Caladea', o2);
    // (Each line in the direction of its first strong letter: libass does that only with Encoding -1 — the override for
    // every track, our own generated ASS, and the page's renderer / the burn by rewriting the styles.)
    const RA = await load('player/runAss.ts');
    ok('generated ASS (mixed scripts): its style says Encoding -1', /\nStyle: Default,[^\n]*,-1\n/.test(RA.cuesToRunAss([{ start: 0, end: 1, text: 'قال لي Hello 2010' }])));
    const SAMPLE = HEAD.replace(/(\nStyle: [^\n]*,)-?\d+(?=\r?\n)/g, '$11') + 'Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,0,,\u202bنعم، "ناروكو" {\\fnX}3\n';
    const fixed = RA.autoBaseDir(SAMPLE); const notStyle = (t) => t.split('\n').filter((l) => !l.startsWith('Style:')).join('\n');
    ok('autoBaseDir: every style Encoding -1, the lines (their RLE marks, tags) untouched', /\nStyle: [^\n]*,1\n/.test(SAMPLE) && fixed.split('\n').filter((l) => l.startsWith('Style:')).every((l) => l.endsWith(',-1')) && notStyle(fixed) === notStyle(SAMPLE), fixed);
    const w = E.fontChangeWrites('Caladea', DIR, false); const names = w.map((x) => x[0]);
    ok('font change: family, override, then the rebuild LAST', names[0] === 'sub-font' && names.indexOf('sub-ass-style-overrides') > 0 && names[names.length - 1] === 'sub-fonts-dir' && w[w.length - 1][1] === `${DIR}/`, w);
    ok('fonts ready: only the rebuild', JSON.stringify(E.fontsReadyWrites?.(DIR)) === JSON.stringify([['sub-fonts-dir', `${DIR}/`]]), E.fontsReadyWrites?.(DIR));
    const R = await load('player/fontResolve.ts');
    const rep = R.resolveFonts(['Caladea', 'Made Up Missing Face', 'caladea'], [{ kind: 'file', names: ['Caladea'], ref: 'url:x' }]);
    ok('details rows: each asked font once, its place or missing', JSON.stringify(R.fontRowsOf?.(rep)) === JSON.stringify([{ name: 'Caladea', place: 'file' }, { name: 'Made Up Missing Face', place: 'missing' }]), R.fontRowsOf?.(rep));
    ok('«1 found of 2 used»', JSON.stringify(R.foundOf?.(rep)) === JSON.stringify({ found: 1, used: 2 }), R.foundOf?.(rep));
  } catch (e) { ok('alone: modules load', false, String(e.message)); }

  // ---- the phone
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(([port, DIR, LANG]) => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = JSON.parse(sessionStorage.getItem('calls') || '[]');
    const push = (x) => { window.__calls.push(x); sessionStorage.setItem('calls', JSON.stringify(window.__calls)); };
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    const file = { name: 'Caladea-Bold.ttf', path: `${DIR}/Caladea-Bold.ttf`, dir: false, size: 1000, mtime: 1 };
    window.__syncDelay = 0;
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }),
      mpvOpen: async (o) => push(['open', o.url, o.options]), mpvSet: async (o) => push(['set', o.name, o.value]), mpvCommand: async (o) => push(['cmd', ...o.args]), mpvClose: async () => push(['close']),
      mpvGet: async () => ({ value: null }),
      fontsPut: async (o) => { push(['put', o.name]); return { path: `${DIR}/kt-${o.name}`, dir: DIR }; },
      pickDir: async () => ({ dir: 'content://p/tree/primary%3AFonts', uri: 'content://p/tree/primary%3AFonts', name: 'Fonts' }),
      fontsSync: async () => { await new Promise((r) => setTimeout(r, window.__syncDelay)); push(['synced']); return { dir: DIR, files: [{ path: file.path, size: 1000, mtime: 1 }], dropped: 0, droppedBytes: 0, archives: 0, name: 'Fonts', skipped: {}, seen: 1, authority: 'p', sdk: 34 }; },
      listDir: async (o) => ({ entries: o.path === DIR ? [file] : [] }),
      // (The video's facts: one ASS track, one SRT, one font attachment; ffmpeg «writes» the head and the font.)
      ffprobe: async () => ({ json: JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'h264' }, { index: 1, codec_type: 'subtitle', codec_name: 'ass', tags: { language: 'eng' } }, { index: 2, codec_type: 'subtitle', codec_name: 'subrip', tags: { language: 'eng' } }, { index: 3, codec_type: 'attachment', codec_name: 'ttf', tags: { filename: 'Caladea-Bold.ttf', mimetype: 'font/ttf' } }] }) }),
      ffmpeg: async (o) => { push(['ffmpeg', o.args.join(' ')]); return { code: 0, log: '' }; },
      writeTemp: async (o) => ({ path: `/cache/${o.name}` }),
      localUrl: async (o) => ({ url: /\.ttf$/.test(o.path) ? `http://127.0.0.1:${port}/font/x.ttf` : /\.ass$/.test(o.path) ? `http://127.0.0.1:${port}/ass/h.ass` : 'http://127.0.0.1:9/file' }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['en'], lang: LANG, uiMode: 'dark' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  }, [port, DIR, LANG]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const calls = () => p.evaluate(() => window.__calls); const clear = () => p.evaluate(() => { window.__calls = []; sessionStorage.setItem('calls', '[]'); });
  // The fonts folder chosen first (one font, «Caladea»).
  await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForFunction(() => { const b = document.querySelector('.kt-fontdir button'); if (!b) return false; b.click(); return true; }, null, { timeout: 15000 });
  await p.waitForFunction(() => /Fonts found: 1/.test(document.querySelector('.kt-fontdir')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => undefined);
  const TRACKS = JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'ass', title: 'Styled', selected: true }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'Plain' }]);
  const play = async (syncDelay = 0) => {
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 }); await clear(); await p.evaluate((d) => { window.__syncDelay = d; }, syncDelay);
    await p.click(LANG === 'en' ? '.task-card button[aria-label="Play"]' : '.task-card button[aria-label="تشغيل"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 8000 }).catch(() => undefined);
    await p.evaluate((tl) => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: tl }); e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 30 }); }, TRACKS);
  };
  const settings = async () => {
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
    await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle|الترجمات/i.test(x.getAttribute('aria-label') || ''))?.click());
    await p.waitForSelector('.sheet .kt-subtab[data-tab="type"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="type"]').click()); await p.waitForSelector('.sheet [data-row="subfont"]', { timeout: 5000 }); await p.waitForTimeout(300);
  };
  const vis = (sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return ''; const r = e.getBoundingClientRect(); return !e.hidden && r.width > 0 && r.height > 0 ? e.textContent.trim() : ''; }, sel);

  // 1. open: a local MKV with its ASS track and a font attachment (the folder copy slow: it finishes after the open)
  await play(2500);
  let c = await calls(); const open = c.find((x) => x[0] === 'open');
  ok('open: fonts folder and the real default family before the load', open && open[2]['sub-fonts-dir'] === DIR && open[2]['sub-font'] === UTHMAN, open && open[2]);
  ok('open: the ASS track keeps its own fonts (no style override)', open && open[2]['sub-ass-style-overrides'] === 'Encoding=-1' && open[2]['sub-ass-override'] !== 'force', open && open[2]);
  await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'put' && /^sub-caladea/.test(x[1])), null, { timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(400);
  c = await calls();
  ok('the ASS track\'s head read from the start of the file (ffmpeg, its first subtitle stream, 2 s)', c.some((x) => x[0] === 'ffmpeg' && /-map 0:s:0 -t 2 -c:s ass/.test(x[1])), c.filter((x) => x[0] === 'ffmpeg'));
  const iPut = c.findIndex((x) => x[0] === 'put' && /^sub-caladea/.test(x[1])); const iRe = c.findIndex((x, i) => i > iPut && x[0] === 'set' && x[1] === 'sub-fonts-dir');
  ok('its found font put in mpv\'s fonts folder, then the renderer rebuilt once', iPut >= 0 && iRe > iPut, c.filter((x) => x[0] !== 'ffmpeg'));
  ok('…the track untouched (no sid write, no sub-add)', !c.some((x) => (x[0] === 'set' && x[1] === 'sid') || (x[0] === 'cmd' && x[1] === 'sub-add')), c);
  // 2. the folder copy finishes after the open: one rebuild after it
  // (A1: never while the file opens — the folder is listed again 10 s after the player started, not at once.)
  const tOpen = Date.now(); ok('the fonts folder not copied in the first seconds of playback', !(await calls()).some((x) => x[0] === 'synced'));
  await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'synced'), null, { timeout: 16000 }).catch(() => undefined); await p.waitForTimeout(500);
  ok('…but some 10 s after the open', Date.now() - tOpen >= 5000);
  c = await calls(); const iSync = c.findIndex((x) => x[0] === 'synced'); const after = c.filter((x, i) => i > iSync && x[0] === 'set' && x[1] === 'sub-fonts-dir');
  ok(`the fonts folder copied after the open: the renderer rebuilt after the copy finished (${after.length})`, iSync >= 0 && after.length >= 1, c.filter((x) => x[0] !== 'ffmpeg'));
  // 3. the subtitle settings: the fonts line, Details, the hint
  await settings();
  if (SHOTS) { await p.evaluate(() => document.querySelector('.kt-fontdiag')?.scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(SHOTS, `fonts-settings-${LANG}-412.png`) }); }
  if (LANG !== 'en') { await p.evaluate(() => document.querySelector('[data-act="font-details"]')?.click()); await p.waitForTimeout(500); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `fonts-details-${LANG}-412.png`) }); await br.close(); web.close(); console.log('shots only'); process.exit(0); }
  const line = await vis('.kt-fontdiag-text'); ok(`«${line}»`, /Fonts for this subtitle: 1 found of 2 used/.test(line), line);
  const why = await vis('.kt-font-why'); ok('the hint: a styled subtitle keeps its own fonts (switch off)', /keeps its own fonts/.test(why), why);
  await p.evaluate(() => document.querySelector('[data-act="font-details"]').click()); await p.waitForSelector('.kt-fontdetails .kt-fontdet-row', { timeout: 5000 });
  const det = await p.evaluate(() => [...document.querySelectorAll('.kt-fontdet-row')].map((r) => `${r.querySelector('.kt-fontdet-name').textContent} = ${r.querySelector('.kt-fontdet-where').textContent}`));
  ok('Details: each font and where it was found, or missing with the fallback', det.length === 2 && det[0] === 'Caladea = In the video' && /^Made Up Missing Face = Missing — drawn in /.test(det[1]), det);
  // 4. a font chosen while the ASS track shows, switch off
  await settings(); await clear();
  await p.evaluate(() => document.querySelector('.sheet [data-row="subfont"]').click());
  await p.waitForFunction(() => [...document.querySelectorAll('.sub-font-row')].some((x) => /Caladea/.test(x.textContent)), null, { timeout: 5000 }).catch(() => undefined);
  await p.evaluate(() => [...document.querySelectorAll('.sub-font-row')].find((x) => /Caladea/.test(x.textContent))?.click()); await p.waitForTimeout(700);
  c = (await calls()).filter((x) => x[0] === 'set');
  const iF = c.findIndex((x) => x[1] === 'sub-font' && x[2] === 'Caladea'); const iO = c.findIndex((x) => x[1] === 'sub-ass-style-overrides'); const iD = c.findIndex((x, i) => i > iF && x[1] === 'sub-fonts-dir');
  ok('ASS track, switch off: sub-font = the real family, no font override (Encoding=-1 only), rebuilt last', iF >= 0 && iO > iF && c[iO][2] === 'Encoding=-1' && iD > iO, c);
  ok('…the track untouched', !c.some((x) => x[1] === 'sid'), c);
  // 5. «Use my style» (S10: styled subtitles' third way, under More)
  await settings(); await clear();
  await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="misc"]').click()); await p.waitForSelector('.sheet .kt-assmode-choice[data-mode="force"]', { timeout: 5000 });
  await p.evaluate(() => document.querySelector('.sheet .kt-assmode-choice[data-mode="force"]').click()); await p.waitForTimeout(700);
  c = (await calls()).filter((x) => x[0] === 'set'); const jO = c.findIndex((x) => x[1] === 'sub-ass-style-overrides' && x[2] === 'Encoding=-1,FontName=Caladea'); const jD = c.findIndex((x, i) => i > jO && x[1] === 'sub-fonts-dir');
  ok('«Use my style»: sub-ass-override force and FontName=Caladea written, then the rebuild', jO >= 0 && jD > jO && c.some((x) => x[1] === 'sub-ass-override' && x[2] === 'force'), c);
  await settings(); ok('…the hint gone', !(await vis('.kt-font-why')));
  // 6. an SRT track (mpv's own) chosen, the font changed
  await p.evaluate(() => { window.__emit('mpv', { prop: 'sid', value: 2 }); }); await p.waitForTimeout(300); await settings(); await clear();
  ok('SRT track: no fonts report, no hint', !(await vis('.kt-fontdiag-text')) && !(await vis('.kt-font-why')));
  await p.evaluate(() => document.querySelector('.sheet [data-row="subfont"]').click()); await p.waitForSelector('.sub-font-row', { timeout: 5000 });
  await p.evaluate(() => [...document.querySelectorAll('.sub-font-row')][0].click()); await p.waitForTimeout(700);
  c = (await calls()).filter((x) => x[0] === 'set'); const kF = c.findIndex((x) => x[1] === 'sub-font'); const kD = c.findIndex((x, i) => i > kF && x[1] === 'sub-fonts-dir');
  ok(`SRT track: the default family written (${kF >= 0 ? c[kF][2] : '-'}) and the renderer rebuilt, subtitle still on`, kF >= 0 && c[kF][2] === UTHMAN && kD > kF && !c.some((x) => x[1] === 'sid'), c);
  // 7. a font added to the app while playing: put in mpv's folder before its family is written
  await settings(); await clear(); await p.evaluate(() => document.querySelector('.sheet [data-row="subfont"]').click()); await p.waitForSelector('.sub-font-row', { timeout: 5000 });
  await p.setInputFiles('.sheet input[type=file]', FONT); await p.waitForTimeout(1500);
  c = await calls(); const lPut = c.findIndex((x) => x[0] === 'put' && /Caladea/i.test(x[1])); const lF = c.findIndex((x) => x[0] === 'set' && x[1] === 'sub-font' && x[2] === 'Caladea');
  ok('a font added to the app: its file put in mpv\'s folder first, then its family written', lPut >= 0 && lF > lPut, c.filter((x) => x[0] !== 'ffmpeg'));
  // 8. reopened with the switch on and Caladea as the main font
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove())); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await play(); c = await calls(); const open2 = c.find((x) => x[0] === 'open');
  ok('reopened: the family and FontName=… in the open options', open2 && open2[2]['sub-font'] === 'Caladea' && open2[2]['sub-ass-style-overrides'] === 'Encoding=-1,FontName=Caladea', open2 && open2[2]);
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(`\nsubfonts267: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
