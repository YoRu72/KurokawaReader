// node tests/substyle.cjs [--shots <dir>] — A1: the subtitle style reaches the phone's mpv the moment it changes.
// Alone: the phone's rows (subStyle.ts) — both places 0–150, the second size relative to the first, alignment, line
// room, force left-to-right, encoding —; only changed rows written, the reader's mpv.conf «sub-*» lines last and
// winning (never the fonts folder or the font provider); a force-LTR change asks for sub-reload; the open options carry
// the style on a phone and not on a computer; KtMpv.java's open list takes the new names; stored values kept in range.
// On a stubbed phone (en, ar): the subtitle settings sheet — each control writes its mpv property within one tick
// (place up to 150, outline up to 20, background opacity, colour, bold switch, the second subtitle's place and size,
// force LTR with sub-reload, encoding); every row written again when the next file loads. A stand-in for mpv draws a
// line from the properties it was sent, for the pictures (--shots).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : ''; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 900)); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

(async () => {
  // ---- alone
  const S = await load('player/subStyle.ts'); const M = await load('player/mpvOptions.ts');
  const base = { subPos: 100, subForceLtr: false, subCodepage: '', align: 'center', spacing: 0 };
  const rows = Object.fromEntries(S.phoneRows(base));
  ok('rows at the defaults: sub-pos 100, centred, auto encoding (the second subtitle\'s rows are secondSub.ts\'s)', rows['sub-pos'] === '100' && !('secondary-sub-pos' in rows) && rows['sub-align-x'] === 'center' && rows['sub-codepage'] === 'auto' && rows['sub-vsfilter-bidi-compat'] === 'no', rows);
  const r2 = Object.fromEntries(S.phoneRows({ ...base, subPos: 140, subForceLtr: true, subCodepage: 'windows-1256', align: 'left', spacing: 30 }));
  ok('place up to 150 kept; LTR, encoding, alignment, room clamped to mpv\'s −10…10', r2['sub-pos'] === '140' && r2['sub-vsfilter-bidi-compat'] === 'yes' && r2['sub-codepage'] === 'windows-1256' && r2['sub-align-x'] === 'left' && r2['sub-spacing'] === '10', r2);
  // (0.27.3) an upright phone: a plain line a little larger than the picture's share, never the screen's fourfold
  { const u = S.uprightBoost(412, 860, 1920, 1080), side = S.uprightBoost(860, 412, 1920, 1080), tall = S.uprightBoost(412, 860, 1080, 2400);
    ok('upright size: a wide video on an upright phone ×1.6 at most, sideways ×1, a tall video filling the screen ×1, no size known ×1', u === 1.6 && side === 1 && tall === 1 && S.uprightBoost(412, 860, 0, 0) === 1 && S.uprightBoost(412, 700, 4, 3) > 1 && S.uprightBoost(412, 700, 4, 3) < 1.6, [u, side, tall]); }
  const D2 = await load('player/secondSub.ts'); const sr = (o, pos, size) => Object.fromEntries(D2.secondRows({ lang: 'en', place: 'top', scale: 0.85, ...o }, pos, size));
  { const a = sr({}, 100, 100), b = sr({ place: 'above', scale: 0.5 }, 90, 200);
    ok('the second (S9): at the top → secondary-sub-pos 0, 85 % of the main size, shown; above the main line → its place − 8, the scale relative', a['secondary-sub-pos'] === '0' && a['secondary-sub-scale'] === '0.85' && a['secondary-sub-visibility'] === 'yes' && b['secondary-sub-pos'] === '82' && b['secondary-sub-scale'] === '1', [a, b]); }
  ok('(0.27.1) no lift of the line for the controls: subStyle has no liftedSubPos', S.liftedSubPos === undefined);
  ok('ranges: place 0–150, outline 0–20', S.SUB_RANGES.subPos[1] === 150 && S.SUB_RANGES.subOutlineWidth[1] === 20);
  const sent = new Map(); let w = S.styleWrites([['sub-scale', 1], ['sub-bold', false], ['sub-vsfilter-bidi-compat', 'no']], sent);
  ok('first send: every row, booleans as yes/no, no reload', w.writes.length === 3 && w.writes[1][1] === 'no' && !w.reload, w);
  w = S.styleWrites([['sub-scale', 1.5], ['sub-bold', false], ['sub-vsfilter-bidi-compat', 'no']], sent);
  ok('a change: only the changed row', JSON.stringify(w.writes) === JSON.stringify([['sub-scale', '1.5']]) && !w.reload, w);
  w = S.styleWrites([['sub-scale', 1.5], ['sub-bold', false], ['sub-vsfilter-bidi-compat', 'yes']], sent);
  ok('force LTR changed: written and the track read again (sub-reload)', w.writes.length === 1 && w.reload, w);
  { const cs = new Map(); S.styleWrites([['sub-codepage', 'auto']], cs); const cw = S.styleWrites([['sub-codepage', 'windows-1256']], cs);
    ok('encoding changed: written and the track read again (sub-reload), so the line on screen takes it', cw.writes.length === 1 && cw.reload, cw); }
  const conf = S.confStyleRows('# mine\nsub-scale=2\n--sub-color=#FF00FF00\nsub-fonts-dir=/x\nsub-font-provider=auto\ncache-secs=9\nsecondary-sub-pos=20\nsub-bold');
  ok('mpv.conf: «sub-*» and «secondary-sub-*» lines taken (in order, «--» dropped, bare name = yes); fonts folder, provider and other names not', JSON.stringify(conf) === JSON.stringify([['sub-scale', '2'], ['sub-color', '#FF00FF00'], ['secondary-sub-pos', '20'], ['sub-bold', 'yes']]), conf);
  w = S.styleWrites([['sub-scale', 1.5], ['sub-bold', false], ['sub-vsfilter-bidi-compat', 'yes'], ...conf], sent);
  ok('…written after the app\'s rows, and they win', w.writes.some((x) => x[0] === 'sub-scale' && x[1] === '2') && sent.get('sub-scale') === '2', w);
  const java = fs.readFileSync(path.join(__dirname, '..', 'native', 'android', 'KtMpv.java'), 'utf8');
  ok('the open list (TS and KtMpv.java) takes every style name the phone sends', [...S.phoneRows(base).map((x) => x[0]), 'sub-scale', 'sub-color', 'sub-border-color', 'sub-border-size', 'sub-back-color', 'sub-border-style', 'sub-shadow-offset', 'sub-bold', 'sub-italic'].every((k) => k in M.MPV_OPEN_OPTIONS && java.includes(`{ "${k}", `)));
  ok('a computer\'s open options keep their list (no phone style names)', !Object.keys(M.openOptionsOnly({ 'sub-scale': '1', 'secondary-sub-pos': '10', 'sub-pos': '90' }, false)).some((k) => k !== 'sub-pos'));
  ok('KtMpv.java forwards libass\'s «v» lines (font choices), capped', /prefix\.contains\("ass"\)/.test(java) && /level <= 50/.test(java) && /\+\+logCount > 60/.test(java));
  const plug = fs.readFileSync(path.join(__dirname, '..', 'native', 'android', 'KtPlugin.java'), 'utf8');
  ok('KtPlugin.java: the folder copied straight into mpv\'s folder (files/subfonts, as REX-Player), an unchanged listing copies nothing, no staging left', /new File\(getContext\(\)\.getFilesDir\(\), "subfonts"\); dest\.mkdirs\(\)/.test(plug) && /r\.put\("unchanged", true\)/.test(plug) && !/fontsStage|kt-lib-/.test(plug));
  ls['kt.player'] = JSON.stringify({ subPos: 900, sub2Pos: 70, sub2Size: 300, subsAtOnce: 1, subOutlineWidth: 50 });
  const P = await load('player/prefs.ts'); const pp = P.getPrefs();
  ok('stored values out of range brought back (place 150; outline 20)', pp.subPos === 150 && pp.subOutlineWidth === 20, { subPos: pp.subPos, w: pp.subOutlineWidth, keys: Object.keys(ls) });
  { const sp = JSON.parse(ls['kt.player.subs.v1'] || '{}'); const kept = JSON.parse(ls['kt.player']);
    ok('S9 migration: the old second place (70 > 50) → «above the main line», its size → the scale (clamped to 1.4); sub2Pos, sub2Size and subsAtOnce gone from the stored prefs', sp.second?.place === 'above' && sp.second?.scale === 1.4 && sp.second?.lang === '' && !('sub2Pos' in kept) && !('sub2Size' in kept) && !('subsAtOnce' in kept) && !('sub2Pos' in pp), { sp, kept }); }

  // ---- the phone
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const LANG of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.addInitScript(([LANG]) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = []; window.__props = {};
      // (A stand-in for mpv's drawing: one line placed and styled from the properties it was sent.)
      const draw = () => {
        let d = document.getElementById('fake-mpv-sub'); if (!d) { if (!document.body) return; d = document.createElement('div'); d.id = 'fake-mpv-sub'; d.textContent = LANG === 'ar' ? 'هذا سطر ترجمة يرسمه mpv' : 'A subtitle line drawn by mpv'; }
        const host = document.querySelector('.kt-player') || document.body; if (d.parentElement !== host) host.prepend(d);   // (under the controls, as mpv's picture is)
        const p = window.__props; const col = (v, f) => { const m = /^#([0-9A-F]{2})([0-9A-F]{6})$/i.exec(v || ''); return m ? `#${m[2]}${m[1]}` : f; };
        const scale = Number(p['sub-scale'] || 1); const pos = Number(p['sub-pos'] ?? 100); const ow = Number(p['sub-border-size'] || 0);
        Object.assign(d.style, { position: 'fixed', left: '0', right: '0', textAlign: 'center', zIndex: '0', pointerEvents: 'none', fontFamily: 'sans-serif', fontSize: `${Math.round(22 * scale)}px`, color: col(p['sub-color'], '#fff'), fontWeight: p['sub-bold'] === 'yes' ? '700' : '400', fontStyle: p['sub-italic'] === 'yes' ? 'italic' : 'normal', webkitTextStroke: `${ow / 2}px ${col(p['sub-border-color'], '#000')}`, paintOrder: 'stroke fill', background: p['sub-border-style'] === 'background-box' ? col(p['sub-back-color'], 'transparent') : 'transparent' });
        // (mpv's geometry: the line's bottom at (picture height − 12/720 of it) × place / 100 below the picture's top.)
        const pl = document.querySelector('.kt-player'); const v = (k) => parseFloat(pl ? pl.style.getPropertyValue(k) : '') || 0;
        const vrH = v('--vr-h') || innerHeight; const y = v('--vr-t') + (vrH - (vrH * 12) / 720) * Math.min(pos, 150) / 100; d.style.top = `${Math.round(y - d.offsetHeight)}px`;
      };
      window.__draw = draw;
      const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      const plugin = new Proxy({
        addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }),
        mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); for (const [k, v] of Object.entries(o.options)) if (/sub-/.test(k)) window.__props[k] = String(v); },
        mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); window.__props[o.name] = o.value; draw(); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); },
        mpvGet: async () => ({ value: null }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
        localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['en'], lang: LANG, uiMode: 'dark' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    }, [LANG]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const calls = () => p.evaluate(() => window.__calls); const mark = () => p.evaluate(() => window.__calls.length);
    const setsSince = async (n) => (await calls()).slice(n).filter((x) => x[0] === 'set');
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
    await p.click('.task-card button.primary, .task-card button[aria-label="Play"], .task-card button[aria-label="تشغيل"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 15000 }).catch(() => undefined);
    const open = (await calls()).find((x) => x[0] === 'open');
    ok(`${LANG}: the file opens with the style in its options (sub-scale, sub-color, secondary-sub-pos, sub-codepage)`, !!open && ['sub-scale', 'sub-color', 'secondary-sub-pos', 'sub-codepage'].every((k) => k in open[2]), open && open[2]);
    const TRACKS = JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English', selected: true }]);
    let n = await mark();
    await p.evaluate((tr) => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'video-params/w', value: 1440 }); e('mpv', { prop: 'video-params/h', value: 1080 }); e('mpv', { prop: 'track-list', value: tr }); e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: true }); e('mpv', { prop: 'time-pos', value: 12 }); }, TRACKS);
    await p.waitForTimeout(500); await p.evaluate(() => window.__draw());
    let s = await setsSince(n);
    ok(`${LANG}: the file loaded → every style row written again`, ['sub-scale', 'sub-color', 'sub-border-size', 'sub-pos', 'secondary-sub-pos', 'secondary-sub-scale', 'sub-vsfilter-bidi-compat', 'sub-codepage'].every((k) => s.some((x) => x[1] === k)), s);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${LANG}-1-before.png`) });
    // The subtitle settings sheet.
    await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle|ترجم/i.test(x.getAttribute('aria-label') || '')); b && b.click(); });
    // (A7: the menu's tabs — the text, the colours, the rest, the timing.)
    const tab = async (k) => { await p.waitForSelector(`.sheet .kt-subtab[data-tab="${k}"]`, { timeout: 5000 }).catch(() => undefined); await p.evaluate((k) => document.querySelector(`.sheet .kt-subtab[data-tab="${k}"]`)?.click(), k); await p.waitForTimeout(350); };
    const swOnly = () => p.evaluate(() => [...document.querySelectorAll('.sheet.kt-subprefs input[type=checkbox]')].every((x) => x.getAttribute('role') === 'switch'));
    await tab('type');
    ok(`${LANG}: the Text tab has the outline (to 20) and the background opacity`, await p.evaluate(() => { const q = (c) => document.querySelector(`.sheet.kt-subprefs .${c} input[type=range]`); return q('kt-vs-suboutlinewidth')?.max === '20' && !!q('kt-vs-subbgopacity'); }));
    const swType = await swOnly(); await tab('misc');
    ok(`${LANG}: the More tab has the place (to 150) and «Dual subtitles» (off: only the language)`, await p.evaluate(() => { const q = (c) => document.querySelector(`.sheet.kt-subprefs .${c} input[type=range]`); return q('kt-vs-subpos')?.max === '150' && !!document.querySelector('.sheet.kt-subprefs .kt-dual .kt-dual-lang .pick-btn') && !document.querySelector('.sheet.kt-subprefs .kt-dual-place') && !document.querySelector('.sheet.kt-subprefs .kt-vs-sub2pos'); }));
    ok(`${LANG}: its switches are switches`, swType && (await swOnly()));
    await tab('delay');
    // (The subtitle file's frame rate — subFps.ts —: opened with mpv's own, 0; a preset and a rate of one's own reach mpv's sub-fps.)
    { const open = (await calls()).find((x) => x[0] === 'open'); ok(`${LANG}: opened with sub-fps 0 (no correction)`, open && open[2]['sub-fps'] === '0', open && open[2]['sub-fps']); }
    ok(`${LANG}: the subtitle frame rate row is there`, !!(await p.$('.sheet.kt-subprefs .kt-subfps .pick-btn')));
    { const lastSheet = () => p.evaluate(() => { const ss = [...document.querySelectorAll('.sheet')]; return [...ss[ss.length - 1].querySelectorAll('.dest-row .name')].map((e) => e.textContent); });
      await p.click('.sheet.kt-subprefs .kt-subfps .pick-btn'); await p.waitForTimeout(250); const names = await lastSheet();
      ok(`${LANG}: its choices: none, auto, the eight presets, custom`, names.length === 11 && names.includes('23.976') && names.includes('59.94'), names);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${LANG}-subfps-choices.png`) });
      n = await mark(); await p.evaluate(() => { const ss = [...document.querySelectorAll('.sheet')]; [...ss[ss.length - 1].querySelectorAll('.dest-row')].find((r) => r.querySelector('.name')?.textContent === '25').querySelector('input').click(); }); await p.waitForTimeout(150);
      let fs1 = await setsSince(n); ok(`${LANG}: 25 → sub-fps 25`, fs1.some((x) => x[1] === 'sub-fps' && Number(x[2]) === 25), fs1);
      await p.click('.sheet.kt-subprefs .kt-subfps .pick-btn'); await p.waitForTimeout(250);
      await p.evaluate(() => { const ss = [...document.querySelectorAll('.sheet')]; [...ss[ss.length - 1].querySelectorAll('.dest-row')].pop().querySelector('input').click(); }); await p.waitForTimeout(150);
      ok(`${LANG}: Custom → a number field`, await p.isVisible('.sheet.kt-subprefs .kt-subfps-num'));
      n = await mark(); await p.fill('.sheet.kt-subprefs .kt-subfps-num', '12.5'); await p.dispatchEvent('.sheet.kt-subprefs .kt-subfps-num', 'change'); await p.waitForTimeout(150);
      fs1 = await setsSince(n); ok(`${LANG}: 12.5 → sub-fps 12.5`, fs1.some((x) => x[1] === 'sub-fps' && Number(x[2]) === 12.5), fs1);
      n = await mark(); await p.fill('.sheet.kt-subprefs .kt-subfps-num', '500'); await p.dispatchEvent('.sheet.kt-subprefs .kt-subfps-num', 'change'); await p.waitForTimeout(150);
      fs1 = await setsSince(n); ok(`${LANG}: 500 refused (1–240), nothing sent`, !fs1.some((x) => x[1] === 'sub-fps') && (await p.getAttribute('.sheet.kt-subprefs .kt-subfps-num', 'aria-invalid')) === 'true', fs1);
      if (SHOTS) { await p.locator('.sheet.kt-subprefs .kt-subfps').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(SHOTS, `${LANG}-subfps-row.png`) }); }
      await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); }
    if (SHOTS) { await p.evaluate(() => { document.getElementById('fake-mpv-sub').style.visibility = 'hidden'; }); await p.screenshot({ path: path.join(SHOTS, `${LANG}-2-panel.png`) }); await p.evaluate(() => { document.getElementById('fake-mpv-sub').style.visibility = ''; }); }
    const slide = async (cls, v) => { const m = await mark(); await p.evaluate(([c, v]) => { const i = document.querySelector(`.sheet.kt-subprefs .${c} input[type=range]`); i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true })); }, [cls, v]); await p.waitForTimeout(30); return setsSince(m); };
    const one = (st, k, v) => st.some((x) => x[1] === k && (v === undefined || x[2] === v));
    await tab('misc'); s = await slide('kt-vs-subpos', 130); ok(`${LANG}: place 130 → sub-pos 130 at once`, one(s, 'sub-pos', '130'), s);
    await tab('type'); s = await slide('kt-vs-suboutlinewidth', 6); ok(`${LANG}: outline 6 → sub-border-size 6, nothing else`, one(s, 'sub-border-size', '6') && s.length === 1, s);
    s = await slide('kt-vs-subsize', 150); ok(`${LANG}: size 150 % → sub-scale 1.5, ×1.6 on the upright phone = 2.4 (and the second follows)`, one(s, 'sub-scale', '2.4') && s.some((x) => x[1] === 'secondary-sub-scale' && /^2\.0[34]\d?$/.test(x[2])), s);
    await tab('misc'); await p.click('.sheet.kt-subprefs .kt-dual-lang .pick-btn'); await p.waitForTimeout(250);
    await p.evaluate(() => { const ss = [...document.querySelectorAll('.sheet')]; [...ss[ss.length - 1].querySelectorAll('.dest-row')].find((r) => /English/.test(r.querySelector('.name')?.textContent ?? '')).querySelector('input').click(); }); await p.waitForTimeout(250);
    ok(`${LANG}: a second language set → where it shows and its size appear`, !!(await p.$('.sheet.kt-subprefs .kt-dual-place')) && !!(await p.$('.sheet.kt-subprefs .kt-vs-dualsize')));
    if (SHOTS) { await p.locator('.sheet.kt-subprefs .kt-dual').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(SHOTS, `${LANG}-dual-rows.png`) }); }
    n = await mark(); await p.click('.sheet.kt-subprefs .kt-dual-place [data-place="above"]'); await p.waitForTimeout(80); s = await setsSince(n); ok(`${LANG}: «Above the main line» → secondary-sub-pos = the main place − 8`, one(s, 'secondary-sub-pos', '122') || one(s, 'secondary-sub-pos', '100'), s);
    s = await slide('kt-vs-dualsize', 60); ok(`${LANG}: second size 60 % → secondary-sub-scale (main 150 % × 0.6, ×1.6 upright)`, one(s, 'secondary-sub-scale', '1.44'), s);
    await tab('colours'); n = await mark(); await slide('kt-vs-subcolor-r', 0); await slide('kt-vs-subcolor-g', 229);
    s = await setsSince(n); ok(`${LANG}: colour → sub-color #FF00E5FF`, one(s, 'sub-color', '#FF00E5FF'), s);
    const sw = async (re) => { const m = await mark(); await p.evaluate((re) => { const x = [...document.querySelectorAll('.sheet.kt-subprefs .switch-row')].find((r) => new RegExp(re).test(r.querySelector('span')?.textContent ?? '')); x.querySelector('input').click(); }, re); await p.waitForTimeout(30); return (await calls()).slice(m); };
    await tab('type'); let cs = await sw('^(Bold|عريض)$'); ok(`${LANG}: Bold → sub-bold yes`, cs.some((x) => x[0] === 'set' && x[1] === 'sub-bold' && x[2] === 'yes'), cs);
    if (SHOTS) { await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => { x.style.visibility = 'hidden'; })); await p.waitForTimeout(100); await p.screenshot({ path: path.join(SHOTS, `${LANG}-3-after.png`) }); await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => { x.style.visibility = ''; })); }
    await tab('misc'); cs = await sw('^(Left-to-right lines|أسطر من اليسار إلى اليمين)$'); ok(`${LANG}: Force left-to-right → sub-vsfilter-bidi-compat yes, then sub-reload`, cs.findIndex((x) => x[0] === 'set' && x[1] === 'sub-vsfilter-bidi-compat' && x[2] === 'yes') >= 0 && cs.some((x) => x[0] === 'cmd' && x[1] === 'sub-reload'), cs);
    n = await mark(); await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet.kt-subprefs .row')].find((r) => /Encoding|ترميز|encoding/i.test(r.textContent))?.querySelector('button'); b && b.click(); }); await p.waitForTimeout(200);
    await p.evaluate(() => { const o = [...document.querySelectorAll('.sheet:last-of-type [role=option], .sheet:last-of-type .dest-row, .sheet:last-of-type button')].find((x) => /Windows-1256/.test(x.textContent)); o && o.click(); }); await p.waitForTimeout(100);
    s = await setsSince(n); ok(`${LANG}: encoding Windows-1256 → sub-codepage`, one(s, 'sub-codepage', 'windows-1256'), s);
    // (0.27.1) The line never moves for what shows over it: place 150 (in the bar under a 4:3 picture) stays mpv's
    // sub-pos with the controls shown, hidden, paused and a menu open — the user's place, and nothing written meanwhile.
    await slide('kt-vs-subpos', 150);
    for (let i = 0; i < 4 && (await p.$('body > .sheet')); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(250); }
    const geo = () => p.evaluate(() => ({ pos: window.__props['sub-pos'], line: Math.round(document.getElementById('fake-mpv-sub').getBoundingClientRect().bottom), hidden: document.querySelector('.kt-player').classList.contains('hide-ui'), sheet: !!document.querySelector('body > .sheet') }));
    const showUi = async () => { await p.evaluate(() => { const r = document.querySelector('.kt-player'); if (r.classList.contains('hide-ui')) { const s = document.querySelector('.kt-stage').getBoundingClientRect(); r.dispatchEvent(new PointerEvent('pointerdown', { clientX: s.x + s.width / 2, clientY: s.y + 40, bubbles: true })); } }); await p.waitForFunction(() => !document.querySelector('.kt-player').classList.contains('hide-ui'), null, { timeout: 4000 }).catch(() => undefined); await p.waitForTimeout(300); await p.evaluate(() => window.__draw()); };
    n = await mark(); await showUi(); const gShown = await geo();
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${LANG}-4-shown.png`) });
    await p.evaluate(() => window.__emit('mpv', { prop: 'pause', value: true })); await p.waitForTimeout(300); await p.evaluate(() => window.__draw()); const gPaused = await geo();
    await p.evaluate(() => window.__emit('mpv', { prop: 'pause', value: false }));
    await p.waitForFunction(() => document.querySelector('.kt-player').classList.contains('hide-ui'), null, { timeout: 9000 }).catch(() => undefined); await p.waitForTimeout(300); await p.evaluate(() => window.__draw());
    const gHidden = await geo();
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${LANG}-5-hidden.png`) });
    await showUi(); await p.evaluate(() => document.querySelector('.kt-player .kt-top button[data-act="subs"], .kt-player [data-tool="subs"], .kt-player .kt-top-tools button')?.click()); await p.waitForTimeout(500); await p.evaluate(() => window.__draw()); const gMenu = await geo();
    const moved = (await setsSince(n)).filter((x) => /sub-pos|sub-margin|video-margin/.test(x[1] ?? ''));
    const all = [gShown, gPaused, gHidden, gMenu];
    ok(`${LANG}: place 150 — mpv's sub-pos and the line the same with the controls shown, paused, hidden and a menu open; nothing written`, all.every((g) => g.pos === '150' && g.line === gHidden.line) && gHidden.hidden && !gShown.hidden && moved.length === 0 && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subPos)) === 150, { all, moved, menu: gMenu.sheet });
    for (let i = 0; i < 4 && (await p.$('body > .sheet')); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(250); }
    ok(`${LANG}: no page errors`, errs.length === 0, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
