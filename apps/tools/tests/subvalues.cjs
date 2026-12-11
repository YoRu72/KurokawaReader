// node tests/subvalues.cjs: Tools 0.26.7 — every slider of the subtitle settings shows its value beside its label, live
// while dragging (size %, position %, the delay as signed seconds), a tap on the size types an exact number, a reset
// appears once a value differs from its default; the same in the sound and picture sheets (preamp, balance, zoom, the
// equaliser's bands) and in the computer's player panel (size, outline px, background %, positions). Arabic: the value
// on the row's end side, digits 0-9. Nothing overlaps or is cut at 320 px. A stubbed phone (mpv); made-up file.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist'); const SHOTS = process.env.KT_SHOTS || '';
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
let web, port, br;
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

  async function phone(LANG, W) {
  const ctx = await br.newContext({ viewport: { width: W, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript((LANG) => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
    // (mpv's real state, readable on demand — its events are never sent.)
    window.__mpv = { 'time-pos': '30.000000', duration: '1420.000000', pause: 'no', sid: '1', 'secondary-sid': 'no', 'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic', selected: true }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English' }]) };
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
      mpvOpen: async () => { setTimeout(() => window.__emit('mpv', { event: 'loaded' }), 100); }, mpvSet: async () => undefined, mpvCommand: async () => undefined, mpvClose: async () => undefined,
      mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
      localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: LANG, uiMode: 'dark' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  }, LANG);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
  await p.click('.task-card button[aria-label]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(1200);
  return { ctx, p, errs };
}
// Each value row of an open sheet: its label, its value, their boxes, the sheet's box; RTL.
const rows = (p) => p.evaluate(() => {
  const sh = [...document.querySelectorAll('.sheet')].pop(); const sb = sh.getBoundingClientRect();
  return [...sh.querySelectorAll('input[type=range]')].map((r) => {
    const row = r.closest('.kt-vs, .kt-eq-band, .field, .row'); const val = row && row.querySelector('.kt-vs-val, .kt-eq-val'); const lab = row && row.querySelector('.kt-vs-label');
    const vb = val ? val.getBoundingClientRect() : null; const lb = lab ? lab.getBoundingClientRect() : null;
    return { name: r.getAttribute('aria-label') || (lab ? lab.textContent : ''), val: val ? val.textContent : null, vb: vb && [vb.left, vb.right, vb.top, vb.bottom].map(Math.round), lb: lb && [lb.left, lb.right, lb.top, lb.bottom].map(Math.round), sheet: [sb.left, sb.right].map(Math.round), eq: !!r.closest('.kt-eq-band'), cut: val ? val.scrollWidth > val.clientWidth + 1 : false };
  });
});
const overlap = (a, b) => a && b && a[0] < b[1] - 1 && b[0] < a[1] - 1 && a[2] < b[3] - 1 && b[2] < a[3] - 1;
const drag = (p, label, v) => p.evaluate(([l, v]) => { const r = [...document.querySelectorAll('.sheet input[type=range]')].find((x) => x.getAttribute('aria-label') === l); r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true })); return r.closest('.kt-vs')?.querySelector('.kt-vs-val')?.textContent ?? null; }, [label, v]);
const openSubSettings = async (p) => { await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle|ترجم/i.test(x.getAttribute('aria-label') || ''))?.click()); await p.waitForSelector('.sheet .kt-subtab[data-tab="type"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="type"]').click()); await p.waitForSelector('.sheet input[type=range]', { timeout: 5000 }); await p.waitForTimeout(300); };
const closeSheets = (p) => p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name) }); };
const checkRows = (tag, rs, rtl) => {
  const vs = rs.filter((x) => !x.eq);
  ok(`${tag}: every slider shows its value (${vs.map((x) => `${x.name}=${x.val}`).join(', ')})`, vs.length >= 2 && vs.every((x) => x.val && /[0-9]/.test(x.val)), vs);
  ok(`${tag}: digits 0-9 only`, rs.every((x) => !x.val || !/[٠-٩]/.test(x.val)), rs.map((x) => x.val));
  ok(`${tag}: the value at the row's end side`, vs.every((x) => !x.lb || !x.vb || (rtl ? x.vb[1] <= x.lb[0] + 1 : x.vb[0] >= x.lb[1] - 1)), vs.map((x) => [x.name, x.lb, x.vb]));
  ok(`${tag}: no overlap with the label, nothing cut, inside the sheet`, rs.every((x) => !overlap(x.lb, x.vb) && !x.cut && (!x.vb || (x.vb[0] >= x.sheet[0] - 1 && x.vb[1] <= x.sheet[1] + 1))), rs.map((x) => [x.name, x.lb, x.vb, x.cut]));
};

(async () => {
  web = serve().listen(0); port = web.address().port; br = await chromium.launch();
  for (const [LANG, W] of [['en', 412], ['ar', 412], ['en', 320]]) {
    const tag = `${LANG} ${W}`; const { ctx, p, errs } = await phone(LANG, W);
    try {
      await openSubSettings(p); const rs = await rows(p); checkRows(`subtitle settings ${tag}`, rs, LANG === 'ar');
      if (LANG === 'en' && W === 412) {
        const sizeName = rs.find((x) => /%/.test(x.val))?.name;
        const v1 = await drag(p, sizeName, 150); ok(`dragging the size: the value follows live (${v1})`, v1 === '150%', v1);
        const reset = await p.evaluate(() => { const r = document.querySelector('.kt-vs-subsize .kt-vs-reset'); return !!r && !r.hidden; }); ok('…a reset appears once it differs from the default', reset);
        await p.click('.kt-vs-subsize button.kt-vs-val', { timeout: 3000 }).catch(() => undefined); await p.fill('.kt-vs-subsize .kt-vs-edit', '135', { timeout: 3000 }).catch(() => undefined); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
        const typed = await p.evaluate(() => ({ v: document.querySelector('.kt-vs-subsize .kt-vs-val')?.textContent, r: Number(document.querySelector('.kt-vs-subsize input[type=range]').value), pref: JSON.parse(localStorage.getItem('kt.player') || '{}').subSize }));
        ok(`a tap on the value types an exact size (${JSON.stringify(typed)})`, typed.v === '135%' && typed.r === 135, typed);
        await p.click('.kt-vs-subsize .kt-vs-reset', { timeout: 3000 }).catch(() => undefined); const back = await p.evaluate(() => ({ v: document.querySelector('.kt-vs-subsize .kt-vs-val')?.textContent, hidden: document.querySelector('.kt-vs-subsize .kt-vs-reset').hidden }));
        ok('reset: back to 100%, the reset hidden', back.v === '100%' && back.hidden, back);
        await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="delay"]')?.click()); await p.waitForSelector('.kt-delay-box', { timeout: 5000 });
        const d0 = await p.evaluate(() => document.querySelector('.kt-delay-val')?.textContent); await p.evaluate(() => document.querySelector('.kt-delay-ctl button[aria-label]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
        await p.evaluate(() => { const b = document.querySelector('.kt-delay-box'); b.value = '0.3'; b.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(100);
        const d1 = await p.evaluate(() => document.querySelector('.kt-delay-val')?.textContent); ok(`the delay shown as signed seconds beside its label (${d0} → ${d1})`, d0 === '0 s' && d1 === '+0.3 s', [d0, d1]);
      }
      await shot(p, `values-subsettings-${LANG}-${W}.png`);
      await closeSheets(p);
      if (W === 412) {
        await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /sound|audio|الصوت/i.test(x.getAttribute('aria-label') || ''))?.click()); await p.waitForSelector('.sheet .kt-eq', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(300);
        const ss = await rows(p); checkRows(`sound sheet ${tag}`, ss, LANG === 'ar');
        ok(`sound sheet ${tag}: the equaliser bands show their values`, ss.filter((x) => x.eq).length === 10 && ss.filter((x) => x.eq).every((x) => x.val !== null), ss.filter((x) => x.eq).map((x) => x.val));
        await shot(p, `values-sound-${LANG}-${W}.png`); await closeSheets(p);
      }
      ok(`no page errors ${tag}`, !errs.length, errs);
    } finally { await ctx.close(); }
  }
  // The computer's player panel (Settings → Player, subtitles).
  { const ctx = await br.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); });
    await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForTimeout(1500);
    await p.evaluate(() => { const g = document.querySelector('.pp-group[data-g="subSize"]'); if (g) g.open = true; }); await p.waitForTimeout(300);
    const pc = await p.evaluate(() => { const g = document.querySelector('.pp-group[data-g="subSize"]'); if (!g) return null; g.scrollIntoView(); return [...g.querySelectorAll('.kt-vs')].map((x) => ({ name: x.querySelector('.kt-vs-label').textContent, val: x.querySelector('.kt-vs-val').textContent })); });
    ok(`computer panel: size, outline, background, position show values (S9: the second's place and size moved to Dual subtitles) (${pc && pc.map((x) => `${x.name}=${x.val}`).join(', ')})`, !!pc && pc.length >= 4 && pc.some((x) => /px/.test(x.val)) && pc.every((x) => /[0-9]/.test(x.val)), pc);
    const clickText = (txt, last) => p.evaluate(([txt, last]) => { const xs = [...document.querySelectorAll('button, a, [role=tab], summary, li, div')].filter((x) => x.children.length <= 2 && x.textContent.trim() === txt && x.getBoundingClientRect().width > 0); (last ? xs.pop() : xs[0])?.click(); return xs.length; }, [txt, last]);
    await clickText('Player', false); await p.waitForTimeout(600); await clickText('Player settings', true); await p.waitForTimeout(800);
    await p.evaluate(() => { const g = [...document.querySelectorAll('.pp-group[data-g="subSize"]')].find((x) => x.getBoundingClientRect().height > 0); if (g) { g.open = true; g.querySelector('.kt-vs')?.scrollIntoView({ block: 'center' }); } }); await p.waitForTimeout(300);
    await shot(p, 'values-pc-en.png'); ok('no page errors (computer)', !errs.length, errs); await ctx.close(); }
  await br.close(); web.close();
  console.log(`\nsubvalues: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
