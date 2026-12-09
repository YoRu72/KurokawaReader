// node tests/subtracks.cjs [en|ar] [p412|p320|land] [--pc] [--shots <dir>] — PLY2 I + PLY2b (the sheet rebuilt): the Subtitles sheet mirrors the engine. On a stubbed phone with
// mpv: the engine says the Arabic track is on (sid) — the sheet ticks it (never a «No subtitles» row, in any
// language); each track row is a square check box (48 px row); a second track ticked goes to mpv's second slot
// (secondary-sid), the first untouched; unticking the first promotes the second; unticking the last turns them off and
// a plain line says «Subtitles are off»; with «Subtitles shown at once» = 1 another track replaces the first. Alone:
// the toggle rule. PLY2b: the sheet holds tracks only — a settings gear beside the close button (≥ 8 px apart, 48 px
// targets) opens the subtitle SETTINGS; no «off» line or words anywhere; the ways to add one in ONE row of equal
// buttons; files added appear under their own heading with the same boxes. --pc: a computer (the page's player), the
// tracks as a compact menu at the subtitles button, the gear beside close, the settings as a side panel.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const LANG = process.argv.includes('ar') ? 'ar' : 'en'; const SIZE = process.argv.includes('p320') ? [320, 760] : process.argv.includes('land') ? [915, 412] : [412, 900]; const PC = process.argv.includes('--pc');
const TAG = `${PC ? 'pc' : process.argv.includes('p320') ? 'p320' : process.argv.includes('land') ? 'land' : 'p412'}-${LANG}`;
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const SRT = { en: '1\n00:00:00,000 --> 00:00:30,000\nAn added English line\n\n', ar: '1\n00:00:00,000 --> 00:00:30,000\nسطر عربي مضاف\n\n' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const m = /^\/(en|ar)\.srt$/.exec(p); if (m) { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end(SRT[m[1]]); return; } const f = p === '/clip.webm' ? path.join(__dirname, 'fixtures', 'clip-320x180.webm') : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  try {
    const S = await load('player/subSelect.ts'); const T = S.toggleSlots; const a = { k: 'mpv', id: 1 }, b = { k: 'mpv', id: 2 }, c = { k: 'page', id: 'x.srt' };
    const ids = (l) => l.map((x) => x.id).join(',');
    ok('alone: free → first slot', ids(T([], a, 2)) === '1');
    ok('alone: one on → second slot', ids(T([a], b, 2)) === '1,2');
    ok('alone: first unticked → second promoted', ids(T([a, b], a, 2)) === '2');
    ok('alone: second unticked', ids(T([a, b], b, 2)) === '1');
    ok('alone: full → the first replaced', ids(T([a, b], c, 2)) === 'x.srt,2');
    ok('alone: max 1 → replaced', ids(T([a], b, 1)) === '2');
    ok('alone: the last unticked → none', ids(T([a], a, 2)) === '');
  } catch (e) { ok('alone: module', false, String(e.message).slice(0, 200)); }
  for (const lang of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, 'i18n', `${lang}.ts`), 'utf8'); ok(`${lang}: no «No subtitles» string (subsOff) left`, !/\bsubsOff:/.test(s)); }
  ok('the code uses no «No subtitles» string (t(\'subsOff\'))', !/t\('subsOff'\)/.test(fs.readFileSync(path.join(SRC, 'player', 'subtitles.ts'), 'utf8')));   // (the show's «subsOff» memory, showMem.ts, is another thing)
  for (const lang of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, 'i18n', `${lang}.ts`), 'utf8'); ok(`${lang}: no «Subtitles are off» / «No subtitles on» strings left (subsAreOff, subsNone)`, !/\b(subsAreOff|subsNone):/.test(s)); }

  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();

  // (Shared probes: the sheet's head, its add row, its rows.)
  const probe = () => p.evaluate(() => {
    const sh = [...document.querySelectorAll('.sheet')].pop(); if (!sh) return null; const r = (e) => e && e.getBoundingClientRect();
    const head = sh.querySelector('.sheet-head'); const gear = head?.querySelector('.kt-head-gear'); const x = head?.lastElementChild; const g = r(gear), xb = r(x);
    const gap = g && xb ? (document.documentElement.dir === 'rtl' ? g.left - xb.right : xb.left - g.right) : -1;
    const adds = [...sh.querySelectorAll('.kt-sub-adds > .kt-subadd')].map((b) => r(b));
    const rows = [...sh.querySelectorAll('.kt-subrow')].map((row) => { const i = row.querySelector('input.kt-check'); const b = r(i); return { slot: row.dataset.slot, name: row.querySelector('.name')?.textContent, meta: row.querySelector('.kt-submeta')?.textContent ?? '', on: !!i?.checked, h: Math.round(r(row).height), box: b && Math.abs(b.width - b.height) < 1 ? 'square' : 'no' }; });
    return { text: sh.textContent, radios: sh.querySelectorAll('input[type="radio"][name="kt-sub"]').length, gear: !!gear, gearNextToX: !!gear && gear.nextElementSibling === x, gap: Math.round(gap), gearH: g ? Math.round(Math.min(g.width, g.height)) : 0, xH: xb ? Math.round(Math.min(xb.width, xb.height)) : 0,
      adds: adds.length, addsOneRow: adds.length > 1 && adds.every((b) => Math.abs(b.top - adds[0].top) < 1), addsEqual: adds.length > 1 && adds.every((b) => Math.abs(b.width - adds[0].width) < 1), addsTouch: adds.some((b, i) => i && Math.abs(b.left - adds[i - 1].right) < 8 && Math.abs(b.right - adds[i - 1].left) < 8),
      offLine: !!sh.querySelector('.kt-subs-off'), heads: [...sh.querySelectorAll('.kt-sublist .kt-subhead')].map((h) => h.textContent), rows, asMenu: sh.classList.contains('as-menu'), settingsBits: !!sh.querySelector('[data-row="subfont"]') };
  });
  const OFF_WORDS = /No subtitles|Subtitles are off|بلا ترجمة|الترجمة متوقفة/;
  const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `subtracks-${TAG}-${name}.png`) }); };
  const subBtn = () => p.evaluate(() => (document.querySelector('.kt-top button[data-icon="subtitles"]') || [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle|ترجم/i.test(x.getAttribute('aria-label') || '')))?.click());
  const sheet = async () => { await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove())); await subBtn(); await p.waitForSelector('.sheet .sheet-head', { timeout: 5000 }); await p.waitForTimeout(200); return probe(); };
  const tap = async (slot) => { await p.evaluate((sl) => document.querySelector(`.sheet .kt-subrow[data-slot="${sl}"] input`)?.click(), slot); await p.waitForTimeout(200); };
  const layoutChecks = (s, L) => {
    ok(`${L} a settings gear right beside the close button, ≥ 8 px apart`, s.gear && s.gearNextToX && s.gap >= 8, { gap: s.gap, gear: s.gear, next: s.gearNextToX });
    ok(`${L} gear and close ≥ ${PC ? 40 : 48} px targets`, s.gearH >= (PC ? 40 : 48) && s.xH >= (PC ? 40 : 48), { gear: s.gearH, x: s.xH });
    ok(`${L} the add actions in ONE row of equal buttons, never touching`, s.addsOneRow && s.addsEqual && !s.addsTouch, s);
    ok(`${L} no «off» line, no «no subtitles» words, no radio list`, !s.offLine && !OFF_WORDS.test(s.text) && s.radios === 0, s.text.slice(0, 200));
    ok(`${L} tracks only: the settings are not in this sheet`, !s.settingsBits, s.text.slice(0, 200));
    ok(`${L} each track row a square check box, ≥ ${PC ? 40 : 48} px`, s.rows.length >= 1 && s.rows.every((r) => r.box === 'square' && r.h >= (PC ? 40 : 48)), s.rows);
  };
  if (!PC) {
  const ctx = await br.newContext({ viewport: { width: SIZE[0], height: SIZE[1] }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript((LANG) => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }),
      mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); }, mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); },
      fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }), localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['ar', 'en'], lang: LANG, uiMode: 'dark' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  }, LANG);
  var p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const calls = () => p.evaluate(() => window.__calls); const reset = () => p.evaluate(() => { window.__calls = []; });
  const play = async () => { await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 }); await p.evaluate(() => document.querySelector('.task-card button[data-icon="play"], .task-card .icon-btn[aria-label]')); await p.evaluate(() => [...document.querySelectorAll('.task-card button')].find((b) => b.querySelector('svg') && /play|تشغيل/i.test(b.getAttribute('aria-label') || ''))?.click()); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary'); await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(500); };
  await play();
  const tl = (sid, sec) => JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'ara', codec: 'ass', title: 'Signs & Songs', selected: sid === 1 || sec === 1 }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'Full', selected: sid === 2 || sec === 2 }]);
  const engine = (sid, sec) => p.evaluate(([v, sid, sec]) => { const e = window.__emit; e('mpv', { prop: 'track-list', value: v }); e('mpv', { prop: 'sid', value: sid || false }); e('mpv', { prop: 'secondary-sid', value: sec || false }); }, [tl(sid, sec), sid, sec]);
  await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 30 }); });
  await engine(1, 0);
  let s = await sheet(); console.log('rows:', JSON.stringify(s.rows));
  const L = `phone ${TAG}:`;
  layoutChecks(s, L);
  ok(`${L} engine sid=1 → that row ticked, the other not`, s.rows.find((r) => r.slot === 'mpv:1')?.on === true && s.rows.find((r) => r.slot === 'mpv:2')?.on === false, s.rows);
  ok(`${L} the language large, codec · code · title small`, s.rows.find((r) => r.slot === 'mpv:1')?.name === (LANG === 'ar' ? 'العربية' : 'Arabic') && /ASS · ara · Signs & Songs/.test(s.rows.find((r) => r.slot === 'mpv:1')?.meta), s.rows);
  await reset(); await tap('mpv:2'); let c = await calls();
  ok(`${L} the second ticked → secondary-sid=2, sid untouched`, c.some((x) => x[1] === 'secondary-sid' && x[2] === '2') && !c.some((x) => x[1] === 'sid'), c);
  await engine(1, 2); s = await sheet(); ok(`${L} engine says both → both ticked`, s.rows.filter((r) => r.on).length === 2, s.rows); await shot('two-on');
  await reset(); await tap('mpv:1'); c = await calls();
  ok(`${L} the first unticked → the second promoted (sid=2, secondary-sid=no)`, c.some((x) => x[1] === 'sid' && x[2] === '2') && c.some((x) => x[1] === 'secondary-sid' && x[2] === 'no'), c);
  await engine(2, 0); s = await sheet(); await reset(); await tap('mpv:2'); c = await calls();
  ok(`${L} the last unticked → sid=no, and no toast or line says «off»`, c.some((x) => x[1] === 'sid' && x[2] === 'no') && !OFF_WORDS.test(await p.evaluate(() => document.body.textContent)), c);
  await engine(0, 0); s = await sheet();
  ok(`${L} none on → nothing ticked, still no «off» line`, !s.offLine && !s.rows.some((r) => r.on) && !OFF_WORDS.test(s.text), s); await shot('none-on');
  // (A file added from the sheet: its own heading, the same boxes.)
  if (await p.$('.sheet input[type="file"]')) await p.setInputFiles('.sheet input[type="file"]', { name: 'Show 04.en.srt', mimeType: 'text/plain', buffer: Buffer.from(SRT.en) }); await p.waitForTimeout(700);
  s = await sheet(); const added = s.rows.find((r) => /^page:/.test(r.slot));
  ok(`${L} a file added: under its own heading, a check box, ticked (it is on)`, !!added && added.on && s.heads.length === 2, { heads: s.heads, rows: s.rows }); await shot('with-file');
  // (The gear: the settings, apart.)
  await p.evaluate(() => document.querySelector('.sheet .kt-head-gear')?.click()); await p.waitForSelector('.sheet.kt-subsettings', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(250);
  const st = await p.evaluate(() => { const sh = document.querySelector('.sheet.kt-subsettings'); if (!sh) return null; return { font: !!sh.querySelector('[data-row="subfont"]'), atOnce: /Subtitles shown at once|عدد الترجمات المعروضة معًا/.test(sh.textContent), tracks: sh.querySelectorAll('.kt-subrow').length, back: !!sh.querySelector('.sheet-head .kt-head-gear') }; });
  ok(`${L} the gear opens the SETTINGS: font, «Subtitles shown at once», no track rows, a way back`, !!st && st.font && st.atOnce && st.tracks === 0 && st.back, st); await shot('settings');
  if (LANG === 'en' && TAG === 'p412-en') {
    await p.evaluate(() => { const k = JSON.parse(localStorage.getItem('kt.player') || '{}'); k.subsAtOnce = 1; localStorage.setItem('kt.player', JSON.stringify(k)); });
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove())); await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await play();
    await engine(1, 0); s = await sheet(); await reset(); await tap('mpv:2'); c = await calls();
    ok(`${L} «Subtitles shown at once» = 1 → the other replaces it (sid=2, no secondary)`, c.some((x) => x[1] === 'sid' && x[2] === '2') && !c.some((x) => x[1] === 'secondary-sid' && x[2] === '2'), c);
  }
  ok(`${L} no page errors`, !errs.length, errs); await ctx.close();
  } else {
  // ---- a computer: the page's own player, two added subtitles
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  await ctx.addInitScript((LANG) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['ar', 'en'], lang: LANG, uiMode: 'dark' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); }, LANG);
  var p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(800);
  await p.evaluate((port) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/clip.webm`, name: 'Show 04.webm', subs: [`http://127.0.0.1:${port}/ar.srt`, `http://127.0.0.1:${port}/en.srt`] } })), port);
  await p.waitForFunction(() => !!document.querySelector('.kt-subs .kt-cue'), null, { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500);
  const L = `pc ${LANG}:`;
  let s = await sheet(); console.log('rows:', JSON.stringify(s.rows));
  layoutChecks(s, L);
  ok(`${L} a compact menu at the subtitles button (not the phone's sheet)`, s.asMenu, s.asMenu);
  await tap(s.rows.find((r) => !r.on)?.slot); s = await sheet(); ok(`${L} two ticked at once`, s.rows.filter((r) => r.on).length === 2, s.rows); await shot('two-on');
  await p.evaluate(() => document.querySelector('.sheet .kt-head-gear')?.click()); await p.waitForSelector('.sheet.kt-subsettings', { timeout: 5000 }); await p.waitForTimeout(300);
  const side = await p.evaluate(() => { const sh = document.querySelector('.sheet.kt-subsettings'); const b = sh.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), right: Math.round(innerWidth - b.right), left: Math.round(b.left) }; });
  ok(`${L} the gear opens the settings as a side panel (full height, ≤ 420 px wide, at the edge)`, side.w <= 420 && side.h >= 780 && (side.right <= 1 || side.left <= 1), side); await shot('settings');
  ok(`${L} no page errors`, !errs.length, errs); await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
