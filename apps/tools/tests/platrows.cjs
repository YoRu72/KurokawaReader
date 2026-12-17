// node tests/platrows.cjs : Settings → Player read row by row on a computer (the desktop shell, 1280) and on a phone
// (Android, 412), every sub-group and the player's own preferences: the rows that only concern a phone (its system bars,
// its turn, its floating window, the brightness a finger sets, two fingers' zoom, the Videos tab of the phone's videos,
// the «Upright only» tools) never on the computer; the rows that only concern a computer (mpv's log) never on the phone;
// the rows both share on both; the outside-mpv fallback switch on neither (mpv is the computer's only player). Prints the rows of each.
const { chromium } = require('playwright'); const F = require('./homefix.cjs');
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const PHONE_ONLY = ['System bars while playing', 'Orientation', 'Floating window when leaving', 'Remember the brightness', 'Pinch to zoom', 'Pan the picture when zoomed', 'The Videos tab', 'Rotate for full screen', 'Upright only (portrait)', 'Swipe for volume'];
const PC_ONLY = ["mpv's log"];
const GONE = ['Use mpv when the in-app player fails'];
const BOTH = ['Keep the screen on', 'Play on in the background', 'Swipe to seek', 'Double-tap seek (s)'];

(async () => {
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch(); const got = {};
  for (const kind of ['pc', 'phone']) {
    const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1280, height: 860 } } : { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript((k) => {
      const any = (o) => new Proxy(o, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {} }); }
      else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: any({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }) }, PluginHeaders: [] };
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', lang: 'en' }));
    }, kind);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${base}#/settings/player`); await p.waitForSelector('#player .set-subs', { state: 'attached', timeout: 15000 }); await p.waitForSelector('#player .pp-part', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(800);
    // (Every row's own words: its first text, without its hint; the layout's tool groups by their headings.)
    const rows = await p.evaluate(() => {
      const card = document.querySelector('#player'); const out = new Set();
      for (const r of card.querySelectorAll('.row, .switch-row, label.field')) { const sp = r.querySelector(':scope > span'); const first = sp ? [...sp.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim() : ''; if (first) out.add(first); }
      for (const g of card.querySelectorAll('.pp-layout-group > small')) out.add(g.textContent.trim());
      return [...out];
    });
    // (KEYS1, 0.26.5: the shortcuts left Player — no Shortcuts sub-group there on either; they are a Settings section of
    // their own right after General — on a computer, and since keys-android on an Android phone too, whose keyboard, TV
    // remote or controller drives the player.)
    const sc = await p.evaluate(() => { const e = document.querySelector('#player .set-sub[data-sub="shortcuts"]'); return { sub: !!e && !e.hidden, section: !!document.querySelector('section.card#shortcuts'), afterGeneral: document.querySelector('section.card#general')?.nextElementSibling?.id === 'shortcuts' }; });
    ok('no Shortcuts sub-group under Player', !sc.sub, sc);
    ok(`${kind === 'pc' ? 'computer' : 'phone'}: the Shortcuts section right after General`, sc.section && sc.afterGeneral, sc);
    got[kind] = rows; console.log(`\n${kind} rows (${rows.length}):\n  ${rows.join('\n  ')}\n`);
    ok(`${kind}: no page error`, !errs.length, errs);
    await ctx.close();
  }
  for (const r of PHONE_ONLY) { ok(`phone-only «${r}»: not on the computer`, !got.pc.includes(r)); ok(`phone-only «${r}»: on the phone`, got.phone.includes(r)); }
  for (const r of PC_ONLY) { ok(`computer-only «${r}»: on the computer`, got.pc.includes(r)); ok(`computer-only «${r}»: not on the phone`, !got.phone.includes(r)); }
  for (const r of GONE) ok(`«${r}»: on neither`, !got.pc.includes(r) && !got.phone.includes(r));
  for (const r of BOTH) ok(`«${r}»: on both`, got.pc.includes(r) && got.phone.includes(r));
  // (AN3-E) Settings → Downloads: the folder layout's rows on a computer; on a phone only the note under its own folder setting.
  for (const kind of ['pc', 'phone']) {
    const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1280, height: 860 } } : { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript((k) => {
      const any = (o) => new Proxy(o, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {} }); }
      else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: any({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }) }) }, PluginHeaders: [] };
      localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], lang: 'en' }));
    }, kind);
    const p = await ctx.newPage(); await p.goto(`${base}#/settings/downloads`); await p.waitForSelector('#downloads .dl-layout', { state: 'attached', timeout: 15000 });
    const has = await p.evaluate(() => ({ root: !!document.querySelector('#downloads .dl-root'), note: !!document.querySelector('#downloads .dl-layout-note') }));
    if (kind === 'pc') ok('computer: the download folder layout rows, no phone note', has.root && !has.note, has); else ok('phone: only the layout note, no computer rows', !has.root && has.note, has);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
