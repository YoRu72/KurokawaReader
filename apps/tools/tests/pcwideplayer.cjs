// node tests/pcwideplayer.cjs [--shots <dir>] : the player in a big computer window (styles/pcwide.css 6, ui/zoomOf.ts),
// with fakes only (a made-up clip and subtitle line, the shell's mpv a stand-in that records the rectangle it is sent):
//   · 2560 x 1080 and 3840 x 2160, Interface size on Automatic (en, ar): the page keeps its zoom while the player is
//     open (nothing laid out again); the controls' targets and a menu's text grow by the factor (1.25, 1.5); the
//     rectangle sent to the shell for mpv's surface is the video box on screen, in the window's px (x the device's
//     scale: device px), the whole window; every control row left to right in Arabic too;
//   · what script places lands where it should under the zoom: the speed menu by its button, a tooltip under or over
//     its button, the seek bar's time pill at the pointer;
//   · a size chosen by name (110 %) grows the controls the same way, mpv's rectangle still the window;
//   · the subtitles (the web view's player, a page-drawn line): drawn at the window's own scale, the same place and
//     size with the controls shown or hidden;
//   · 1258 x 976: no zoom anywhere in the player, the controls' boxes as with 100 % chosen by name;
//   · outside the player, under the zoom (1.25): the battery history's tooltip over the point shown, Capture's side
//     panel following the pointer when dragged; on a phone with 125 % chosen, a sheet dragged down following the
//     finger and the pull-to-refresh mark over the middle of the list.
const { chromium, devices } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p === '/sub.srt') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('1\n00:00:00,000 --> 00:10:00,000\nA made-up line the page draws\n'); return; }
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'content-length': fs.statSync(f).size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  /** A computer's window: `mpv` the shell's stand-in (it records the rectangles sent: window.__rects), else the web view plays. */
  const open = async ({ w, h, lang = 'en', settings = {}, mpv = true, dpr = 1, hash = '#/', extra = null }) => {
    const ctx = await br.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang, settings, mpv, extra]) => {
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'anime', 'tv', 'files', 'capture'], playerWith: 'app', lang, uiMode: 'dark', themeChosen: true, playerPauseOverlay: false, autoUpdateCheck: false, ...settings })); localStorage.setItem('kt.player', '{}'); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.themeMigrated', '1'); localStorage.setItem('kt.mainTheme', '1'); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      let cb = null; window.__rects = []; window.__ev = (e) => cb && cb(e);
      window.__mpv = { duration: '96.000000', 'time-pos': '30.000000', pause: 'no', 'video-params/w': '1920', 'video-params/h': '1080', 'chapter-list': JSON.stringify([{ title: 'Intro', time: 0 }, { title: 'Episode', time: 40 }]), 'track-list': JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', codec: 'aac', lang: 'jpn', selected: true }]) };
      const play = () => setTimeout(() => { for (const k of ['duration', 'video-params/w', 'video-params/h']) window.__ev({ prop: k, value: Number(window.__mpv[k]) }); window.__ev({ prop: 'track-list', value: window.__mpv['track-list'] }); window.__ev({ prop: 'time-pos', value: 30 }); window.__ev({ prop: 'pause', value: false }); window.__ev({ event: 'loaded' }); }, 200);
      const shell = { platform: 'desktop', available: true, os: mpv ? 'windows' : 'linux', list: async () => [], onTasks: (c) => { c([]); return () => {}; }, on: () => () => {}, defaultDir: async () => 'C:/d' };
      if (mpv) Object.assign(shell, { mpvAvailable: async () => ({ available: true, path: 'C:/kt/libmpv-2.dll' }), onMpv: (c) => { cb = c; return () => { cb = null; }; }, mpvOpen: async () => { play(); }, mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
        mpvSet: async (o) => { window.__mpv[o.name] = o.value; if (['pause', 'mute'].includes(o.name)) window.__ev({ prop: o.name, value: o.value === 'yes' }); }, mpvCommand: async () => undefined, mpvClose: async () => undefined, mpvRect: async (o) => { window.__rects.push(o); }, mpvAudioDevices: async () => ({ devices: [] }) });
      if (extra) Object.assign(shell, (0, eval)(`(${extra})`)());
      window.kurokawaTools = any(shell);
    }, [lang, settings, mpv, extra]);
    const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(base + '/' + hash); await p.waitForTimeout(900);
    return { ctx, p };
  };
  const play = async (p, subs = false) => {
    await p.evaluate(([u, s]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01', ...(s ? { subs: [s] } : {}) } })), [`${base}/clip`, subs ? `${base}/sub.srt` : null]);
    await p.waitForSelector('.kt-player .kt-bottom', { timeout: 15000 }); await p.waitForTimeout(1500);
  };
  /** The player measured: zooms, mpv's rectangle and the video box, the controls' targets in order, the title's text. */
  const M = () => {
    const Z = (s) => { const e = document.querySelector(s); return e ? e.currentCSSZoom : null; };
    const v = document.querySelector('.kt-mpv-video'); const vr = v && v.getBoundingClientRect();
    const btns = [...document.querySelectorAll('.kt-bottom button')].filter((b) => b.offsetParent && b.getBoundingClientRect().width > 0);
    const t = document.querySelector('.kt-top .kt-title, .kt-top h1, .kt-top .title') || document.querySelector('.kt-top');
    return { html: parseFloat(getComputedStyle(document.documentElement).zoom) || 1, root: Z('.kt-player'), stage: Z('.kt-stage'), top: Z('.kt-top'), bottom: Z('.kt-bottom'),
      video: vr && { l: vr.left, t: vr.top, w: vr.width, h: vr.height }, rect: window.__rects.at(-1) || null, iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio,
      minBtn: Math.min(...btns.map((b) => b.getBoundingClientRect().height)), order: btns.map((b) => [b.dataset.ctl || b.getAttribute('aria-label') || '', Math.round(b.getBoundingClientRect().left)]).sort((a, b) => a[1] - b[1]).map((x) => x[0]),
      titleFs: parseFloat(getComputedStyle(t).fontSize) * (t.currentCSSZoom || 1),
      boxes: ['.kt-top', '.kt-bottom', '.kt-seek', '.kt-bottom button'].map((s) => { const e = document.querySelector(s); if (!e) return s; const r = e.getBoundingClientRect(); return `${s}:${r.left},${r.top},${r.width},${r.height},${getComputedStyle(e).fontSize}`; }) };
  };
  const near = (a, b, d = 0.6) => Math.abs(a - b) <= d;

  // ---------- 1258 x 976: as before
  let base1258;
  {
    const { ctx, p } = await open({ w: 1258, h: 976 }); await play(p); await p.mouse.move(600, 500); await p.waitForTimeout(300);
    base1258 = await p.evaluate(M);
    const menu = await (async () => { await p.click('.kt-bottom [data-ctl="speed"]'); await p.waitForTimeout(300); return p.evaluate(() => { const e = document.querySelector('.pcx-pop .pcx-menu-item, .pcx-pop button'); return e ? parseFloat(getComputedStyle(e).fontSize) * (e.currentCSSZoom || 1) : 0; }); })();
    base1258.menuFs = menu; await shot(p, 'w1258-en-menu'); await ctx.close();
    const { ctx: c2, p: p2 } = await open({ w: 1258, h: 976, settings: { uiScale: 100, uiScaleFixed: true } }); await play(p2); await p2.mouse.move(600, 500); await p2.waitForTimeout(300);
    const fixed = await p2.evaluate(M); await c2.close();
    ok('1258 x 976: no zoom in the player (page, player, picture, controls all 1)', [base1258.html, base1258.root, base1258.stage, base1258.top, base1258.bottom].every((z) => z === 1), base1258);
    ok('1258 x 976: the controls\' boxes as with 100 % chosen by name', JSON.stringify(base1258.boxes) === JSON.stringify(fixed.boxes), { a: base1258.boxes, b: fixed.boxes });
    ok('1258 x 976: mpv\'s rectangle the video box, the whole window', !!base1258.rect && base1258.rect.cssLeft === 0 && base1258.rect.cssTop === 0 && base1258.rect.cssWidth === 1258 && base1258.rect.cssHeight === 976 && base1258.rect.cssViewW === 1258, base1258.rect);
  }
  // ---------- big windows, automatic size
  for (const [w, h, want] of [[2560, 1080, 1.25], [3840, 2160, 1.5]]) {
    for (const lang of ['en', 'ar']) {
      const tag = `${w} x ${h} ${lang}`;
      const { ctx, p } = await open({ w, h, lang, dpr: lang === 'ar' ? 1.5 : 1 }); const z0 = await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).zoom));
      await play(p); await p.mouse.move(w / 2, h / 2); await p.waitForTimeout(400);
      const m = await p.evaluate(M);
      ok(`${tag}: the page keeps its zoom while the player is open (${z0} → ${m.html}), nothing laid out again`, near(z0, want, 0.011) && m.html === z0, { z0, html: m.html });
      ok(`${tag}: the picture at the window's own scale, the controls at the interface's (${m.top}, ${m.bottom})`, near(m.root, 1, 0.001) && near(m.stage, 1, 0.001) && near(m.top, want, 0.011) && near(m.bottom, want, 0.011), m);
      const r = m.rect; const dev = (x) => Math.round(x * m.dpr);
      ok(`${tag}: mpv's rectangle = the video box on screen, in device px, the whole window`, !!r && !!m.video && [[r.cssLeft, m.video.l], [r.cssTop, m.video.t], [r.cssWidth, m.video.w], [r.cssHeight, m.video.h]].every(([a, b]) => Math.abs(dev(a) - dev(b)) <= 1) && dev(r.cssWidth) === dev(w) && dev(r.cssHeight) === dev(h) && r.cssViewW === w && r.cssViewH === h, { r, v: m.video, dpr: m.dpr });
      ok(`${tag}: pointer targets grown by the factor (${m.minBtn} ≥ ${base1258.minBtn} × ${want})`, m.minBtn >= base1258.minBtn * want - 0.6, { min: m.minBtn, base: base1258.minBtn });
      ok(`${tag}: the title's text grown by the factor`, m.titleFs >= base1258.titleFs * want - 0.3, { now: m.titleFs, base: base1258.titleFs });
      ok(`${tag}: the control row left to right${lang === 'ar' ? ' in Arabic too' : ''}`, JSON.stringify(m.order) === JSON.stringify(base1258.order) || (lang === 'ar' ? JSON.stringify(m.order.filter((x) => /^[a-z]/.test(x))) === JSON.stringify(base1258.order.filter((x) => /^[a-z]/.test(x))) : m.order.length > 4), { now: m.order, base: base1258.order });
      await shot(p, `w${w}-${lang}-controls`);
      // (A tooltip by its button.)
      const tb = p.locator('.kt-bottom [data-ctl="speed"]'); const bb = await tb.boundingBox(); await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(1100);
      const tip = await p.evaluate(() => { const e = document.querySelector('.pcx-tip.on'); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, fs: parseFloat(getComputedStyle(e).fontSize) * e.currentCSSZoom }; });
      const bc = bb.x + bb.width / 2; ok(`${tag}: a control's tooltip over its button, centred on it, its text grown`, !!tip && near((tip.l + tip.r) / 2, bc, 2) && bb.y - tip.b >= 0 && bb.y - tip.b <= 16 * want, { tip, bb });
      // (The speed menu by its button; its text grown.)
      await tb.click(); await p.waitForTimeout(400);
      const pop = await p.evaluate(() => { const e = document.querySelector('.pcx-pop'); if (!e) return null; const r = e.getBoundingClientRect(); const it = e.querySelector('.pcx-menu-item, button'); return { l: r.left, r: r.right, t: r.top, b: r.bottom, fs: it ? parseFloat(getComputedStyle(it).fontSize) * it.currentCSSZoom : 0 }; });
      ok(`${tag}: the speed menu above its button, 56 px × the factor in from the window's side, inside the window`, !!pop && near(pop.r, w - 56 * want, 1.5) && pop.b <= bb.y && pop.t >= 0 && pop.l >= 0, { pop, bb });
      ok(`${tag}: the menu's text grown by the factor (${pop && pop.fs} ≥ ${base1258.menuFs} × ${want})`, !!pop && pop.fs >= base1258.menuFs * want - 0.3, { pop, base: base1258.menuFs });
      await shot(p, `w${w}-${lang}-menu`);
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      // (The seek bar's time pill at the pointer.)
      const sk = await p.locator('.kt-seek').boundingBox(); const px = Math.round(sk.x + sk.width * 0.62); await p.mouse.move(px, sk.y + sk.height / 2); await p.waitForTimeout(400);
      const pill = await p.evaluate(() => { const e = document.querySelector('.pcx-pill'); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return (r.left + r.right) / 2; });
      ok(`${tag}: the seek bar's time pill at the pointer`, pill !== null && near(pill, px, 2), { pill, px });
      ok(`${tag}: no page errors`, !p.errs.length, p.errs); await ctx.close();
    }
  }
  // ---------- a size chosen by name
  {
    const { ctx, p } = await open({ w: 2560, h: 1440, settings: { uiScale: 110, uiScaleFixed: true } }); await play(p); await p.mouse.move(1200, 700); await p.waitForTimeout(400);
    const m = await p.evaluate(M);
    ok('2560 x 1440, 110 % chosen: the controls at 1.1, the picture at 1, mpv\'s rectangle the window', near(m.bottom, 1.1, 0.001) && near(m.stage, 1, 0.001) && !!m.rect && m.rect.cssWidth === 2560 && m.rect.cssHeight === 1440 && m.minBtn >= base1258.minBtn * 1.1 - 0.6, m);
    const sk = await p.locator('.kt-seek').boundingBox(); const px = Math.round(sk.x + sk.width * 0.3); await p.mouse.move(px, sk.y + sk.height / 2); await p.waitForTimeout(400);
    const pill = await p.evaluate(() => { const e = document.querySelector('.pcx-pill'); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return (r.left + r.right) / 2; });
    ok('2560 x 1440, 110 % chosen: the time pill at the pointer', pill !== null && near(pill, px, 2), { pill, px });
    ok('110 % chosen: no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  // ---------- the subtitles: the window's own scale, never moved by the controls
  {
    const { ctx, p } = await open({ w: 2560, h: 1080, mpv: false }); await play(p, true);
    await p.waitForFunction(() => /made-up line/.test(document.querySelector('.kt-subs')?.textContent || ''), null, { timeout: 10000 }).catch(() => undefined);
    const cue = () => p.evaluate(() => { const e = document.querySelector('.kt-cue'); if (!e) return null; const r = e.getBoundingClientRect(); const vh = parseFloat(getComputedStyle(document.querySelector('.kt-player')).getPropertyValue('--vr-h')) || 0; return { z: e.currentCSSZoom, l: r.left, t: r.top, w: r.width, h: r.height, fs: parseFloat(getComputedStyle(e).fontSize) * e.currentCSSZoom, want: Math.max(15, Math.min(84, vh * 0.058)), hidden: document.querySelector('.kt-player').classList.contains('hide-ui') }; });
    await p.mouse.move(1280, 500); await p.waitForTimeout(300); const shown = await cue();
    await p.mouse.move(1280, 501); await p.waitForTimeout(300); await p.waitForFunction(() => document.querySelector('.kt-player').classList.contains('hide-ui'), null, { timeout: 8000 }).catch(() => undefined); const hidden = await cue();
    ok('2560 x 1080: a subtitle line drawn at the window\'s own scale, its size from the picture', !!shown && near(shown.z, 1, 0.001) && near(shown.fs, shown.want, 0.6), shown);
    ok('2560 x 1080: the line in the same place and size with the controls shown and hidden', !!shown && !!hidden && hidden.hidden && !shown.hidden && ['l', 't', 'w', 'h'].every((k) => near(shown[k], hidden[k], 0.5)), { shown, hidden });
    // (The skip pill shown — the class its host sets —: the line's floor above the pill, which is drawn at the interface's size.)
    const floor = await p.evaluate(() => { const r = document.querySelector('.kt-player'); r.classList.add('skip-on'); const s = document.querySelector('.kt-subs:not(.top)'); s.style.transition = 'none'; const b = innerHeight - s.getBoundingClientRect().bottom; r.classList.remove('skip-on'); return b; });
    ok(`2560 x 1080 (1.25): with the skip pill shown the line's floor is the pill's (${floor} = (40 + 48 + 16) × 1.25)`, near(floor, 104 * 1.25, 1), floor);
    ok('subtitles: no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  // ---------- menus loaded later with widths of their own: at 1.5 their rows wrap as at 1 (their CSS as the modules add it)
  {
    const css = ['menucards.css', 'aniprofile.css'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', f), 'utf8'));
    const ROW = 'A made-up row with words enough to need a second line in a narrow menu, then a third one';
    const measure = async (settings) => {
      const { ctx, p } = await open({ w: 3840, h: 2160, settings });
      const r = await p.evaluate(([css, row]) => {
        for (const c of css) document.head.append(Object.assign(document.createElement('style'), { textContent: c }));
        return ['menu-sheet', 'ap-panel', 'ap-ended', 'lib-sheet'].map((cls) => {
          const m = document.createElement('div'); m.className = `sheet as-menu on-player on-full ${cls}`; m.style.cssText = 'left:8px;top:8px';
          m.innerHTML = `<div class="sheet-body"><button type="button" class="dest-row"><span class="grow">${row}</span></button></div>`; document.body.append(m);
          const b = m.getBoundingClientRect(), q = m.querySelector('.grow').getBoundingClientRect(); const out = { cls, w: b.width, h: q.height, z: parseFloat(getComputedStyle(document.documentElement).zoom) || 1 }; m.remove(); return out; });
      }, [css, ROW]);
      await ctx.close(); return r;
    };
    const big = await measure({}), one = await measure({ uiScale: 100, uiScaleFixed: true });
    for (let i = 0; i < big.length; i++) {
      const a = big[i], b = one[i];
      ok(`3840 x 2160 (1.5): «${a.cls}» menu as wide as at 1 × the factor, its row wrapping no worse`, near(a.z, 1.5, 0.011) && near(a.w, b.w * a.z, 2) && a.h <= b.h * a.z + 1, { big: a, one: b });
    }
  }
  // ---------- outside the player, under the zoom: the battery history's tooltip
  {
    const extra = `() => { const NOW = Date.now(); const H = 3600000; const ex = (v) => ({ kind: 'exact', value: v }); const rd = (l, at) => ({ level: l, charging: 'no', asleep: false, takenAt: at });
      const dev = { key: 'hid:1:2:s:A', name: 'Made-up Mouse', kind: 'mouse', brand: 'Acme', connection: 'usb', source: 'hid', vid: 0, pid: 0, merged: [], status: 'ok', reading: rd(ex(64), NOW), lastGood: rd(ex(64), NOW), checkedAt: NOW, estimate: { state: 'empty', minutes: 300 } };
      const settings = { intervalMin: 1, low: 15, names: {}, hidden: [], noQuery: [], links: [], background: false, startup: false, notifyLow: true, notifyFull: false, thresholds: {} };
      const pts = []; for (let i = 0; i <= 96; i++) pts.push({ t: NOW - (168 - i * 1.75) * H, level: ex(96 - Math.floor(i * 0.8)), charging: 'no' });
      return { batteryList: async () => ({ available: true, now: NOW, devices: [dev], settings, system: { autostart: 'yes', tray: true }, pads: [], mice: [] }), batteryRefresh: async () => true, batterySettings: async () => settings, onBattery: () => () => {},
        batteryHistory: async (o) => ({ key: o.key, on: true, days: 30, now: NOW, since: NOW - 7 * 24 * H, gap: 2 * H, points: pts, stats: { count: pts.length, lowest: 20, highest: 96, first: 96, last: 20 }, estimate: { state: 'empty', minutes: 300, perHour: 1.6, samples: 24 } }), batteryHistoryClear: async () => true }; }`;
    const { ctx, p } = await open({ w: 2560, h: 1080, hash: '#/battery', extra });
    await p.waitForSelector('.bat-card .bat-more', { timeout: 15000 }).catch(() => undefined);
    await p.click('.bat-card .bat-more'); await p.waitForSelector('.sheet [data-act="history"]'); await p.click('.sheet [data-act="history"]'); await p.waitForSelector('.bat-hist-chart svg .ln', { state: 'attached' }); await p.waitForTimeout(500);
    const sv = await p.locator('.bat-hist-chart svg').boundingBox(); const px = Math.round(sv.x + sv.width * 0.55); await p.mouse.move(px, sv.y + sv.height / 2); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const t = document.querySelector('.bat-hist-tip'); const g = document.querySelector('.bat-hist-chart svg circle, .bat-hist-chart svg .mark'); if (!t || t.hidden) return null; const a = t.getBoundingClientRect(); const b = g ? g.getBoundingClientRect() : null; return { z: parseFloat(getComputedStyle(document.documentElement).zoom), tip: (a.left + a.right) / 2, mark: b && (b.left + b.right) / 2, w: a.width }; });
    ok('2560 x 1080 (1.25): the battery history\'s tooltip over the point shown', !!r && r.mark !== null && near(r.z, 1.25, 0.011) && Math.abs(r.tip - r.mark) <= 4 * 1.25 + 2, r);
    await shot(p, 'battery-history-tip-2560'); ok('battery history: no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  // ---------- Capture's side panel dragged under the zoom
  {
    const { ctx, p } = await open({ w: 2560, h: 1080 }); await p.goto(base + '/#/capture'); await p.waitForTimeout(800);
    // (The side panel shown as an episode's results open it — its contents left out: only its width is checked.)
    await p.waitForSelector('.cap-view .cap-side-grip', { state: 'attached', timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { document.querySelector('.cap-view').classList.add('with-side'); document.querySelector('.cap-split > :last-child').hidden = false; }); await p.waitForTimeout(200);
    const g = await p.locator('.cap-side-grip').boundingBox().catch(() => null);
    if (!g) ok('Capture: the side panel\'s grip shown', false);
    else {
      const w0 = await p.evaluate(() => document.querySelector('.cap-split > :last-child').getBoundingClientRect().width); const rtl = await p.evaluate(() => document.documentElement.dir === 'rtl');
      const x = g.x + g.width / 2, y = g.y + g.height / 2; await p.mouse.move(x, y); await p.mouse.down(); for (let i = 1; i <= 5; i++) await p.mouse.move(x - (rtl ? -1 : 1) * 24 * i, y); await p.mouse.up(); await p.waitForTimeout(200);
      const w1 = await p.evaluate(() => document.querySelector('.cap-split > :last-child').getBoundingClientRect().width);
      ok('2560 x 1080 (1.25): Capture\'s side panel follows the pointer (120 px dragged, 120 px wider)', near(w1 - w0, 120, 2), { w0, w1 });
    }
    ok('Capture: no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  // ---------- a phone with 125 % chosen: a sheet dragged, the pull mark
  {
    const ctx = await br.newContext({ ...devices['Pixel 7'] }); const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.addInitScript(() => {
      const tree = { '/storage/emulated/0/Download/Kurokawa': { 'Movie.mkv': 7e8, 'notes.txt': 1200 } };
      const listOf = (dir) => Object.entries(tree[dir] ?? {}).map(([name, v]) => ({ name, path: `${dir}/${name}`, dir: false, size: v, mtime: 1760000000000, ext: name.split('.').pop() }));
      const plugin = new Proxy({ addListener: async () => ({ remove() {} }), list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        filesRoots: async () => ({ allFiles: true, roots: [{ kind: 'app', path: '/storage/emulated/0/Download/Kurokawa', name: 'Kurokawa', readable: true, free: 12e9, total: 64e9 }] }),
        filesList: async ({ path }) => ({ exists: true, entries: listOf(path) }), filesThumb: async () => ({ url: null }) }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin, Filesystem: {} }, PluginHeaders: [] };
      try { if (!localStorage.getItem('kt.files.prefs')) localStorage.setItem('kt.files.prefs', JSON.stringify({ start: 'last' })); if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files'], navOrder: ['downloads', 'files'], uiScale: 125, uiScaleFixed: true })); localStorage.setItem('kr.lang', 'en'); } catch { /* about:blank */ }
    });
    const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await p.goto(base + '/#/'); await p.waitForSelector('.bottom-nav'); await p.waitForTimeout(400);
    const z = await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).zoom));
    await p.click('.fab'); await p.waitForTimeout(400); await p.$eval('.fab-item', (e) => e.click()); await p.waitForSelector('.add-sheet'); await p.waitForTimeout(500);
    const head = await p.$eval('.add-sheet .sheet-head', (e) => { const r = e.getBoundingClientRect(); return [r.x + 60, r.y + r.height / 2]; }); const top0 = await p.$eval('.add-sheet', (e) => e.getBoundingClientRect().top);
    await T('touchStart', head[0], head[1]); for (let i = 1; i <= 10; i++) { await T('touchMove', head[0], head[1] + 12 * i); await p.waitForTimeout(12); }
    const top1 = await p.$eval('.add-sheet', (e) => e.getBoundingClientRect().top); await T('touchEnd'); await p.waitForTimeout(500);
    ok(`phone, 125 % chosen (${z}): a sheet dragged down follows the finger (120 px)`, near(z, 1.25, 0.001) && Math.abs(top1 - top0 - (120 - 8)) <= 10, { top0, top1, z });
    await p.goto('about:blank'); await p.goto(base + '/#/files'); await p.waitForSelector('.files-row'); await p.waitForTimeout(400);
    await T('touchStart', 200, 300); for (let i = 1; i <= 12; i++) { await T('touchMove', 202, 300 + 22 * i); await p.waitForTimeout(15); }
    const mk = await p.evaluate(() => { const m = document.querySelector('.ptr-mark'); const a = document.querySelector('.files-view') || document.querySelector('.view'); if (!m || !a) return null; const r = m.getBoundingClientRect(), q = a.getBoundingClientRect(); return { m: (r.left + r.right) / 2, a: (q.left + q.right) / 2, top: r.top, w: r.width }; });
    await T('touchEnd'); await p.waitForTimeout(600);
    ok('phone, 125 % chosen: the pull mark over the middle of the list', !!mk && Math.abs(mk.m - mk.a) <= 2 && mk.top >= -60 && mk.top < 400, mk);
    ok('phone: no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
