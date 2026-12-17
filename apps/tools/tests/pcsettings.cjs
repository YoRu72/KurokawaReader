// Settings on a computer: one section at a time, picked from the side rail's bands (and kept in the address); a search
// lists its finds in the rail (pages, then settings; Enter, Escape) and the page stays; the phone's own rows (Android's
// notification access, the old storage move) are not shown on a computer; the Player's sub-groups are pages of their own
// (#/settings/player/<sub>), not «Player» and «Player settings». The controls: a 52 × 32 switch, 44 px controls, no
// yellow-to-orange anywhere (light, dark, glass); the side menu's width chosen in Appearance. A phone keeps folding cards.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(x ?? '')); if (!ok) errors.push(what); };
  const init = (lang) => { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'] }));
    window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'win32', list: async () => [], onTasks: () => () => {} }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) }); };
  for (const lang of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 1366, height: 768 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ status: 404 }));
    await p.addInitScript(init, lang); await p.goto(base + '#/settings'); await p.waitForSelector('.kset-rail [data-sec]'); await p.waitForTimeout(300);
    const shown = () => p.$$eval('.settings-body > .card:not([hidden])', (e) => e.map((c) => c.id));
    let v = await shown(); check(`${lang}: one section shown`, v.length === 1, v);
    // (The rail: every section once, in its band; a band opens and shuts; the page's name is the title.)
    const pick = async (id) => { if (!(await p.isVisible(`.kset-rail [data-sec="${id}"]`))) await p.click(`.kset-rail-band:has([data-sec="${id}"]) > .kset-rail-category`); await p.click(`.kset-rail [data-sec="${id}"]`); };
    const once = await p.evaluate(() => { const ids = [...document.querySelectorAll('.settings-body > .card')].map((c) => c.id); const rail = [...document.querySelectorAll('.kset-rail [data-sec]')].map((x) => x.dataset.sec); const subs = rail.filter((r) => r.startsWith('player/')); return { ids, subs, missing: ids.filter((i) => i !== 'player' && rail.filter((r) => r === i).length !== 1), extra: rail.filter((r) => !ids.includes(r.split('/')[0])), dup: rail.length - new Set(rail).size }; });
    check(`${lang}: every section in the rail exactly once (the Player as its sub-groups)`, once.ids.length > 10 && !once.missing.length && !once.extra.length && !once.dup && once.subs.length >= 4 && !once.ids.includes('playerprefs'), once);
    const band = '.kset-rail-band[data-band="appearance"] > .kset-rail-category';
    const ex0 = await p.getAttribute(band, 'aria-expanded'); await p.click(band); const ex1 = await p.getAttribute(band, 'aria-expanded'); const vis = await p.isVisible('#kset-band-appearance [data-sec="appearance"]'); await p.click(band); const ex2 = await p.getAttribute(band, 'aria-expanded');
    check(`${lang}: a band opens and shuts`, ex0 === 'false' && ex1 === 'true' && vis && ex2 === 'false', { ex0, ex1, vis, ex2 });
    check(`${lang}: no bar of tabs on a computer`, !(await p.$('.settings-tabs:not([hidden])')) && !(await p.$('.settings-nav .chip')));
    await pick('downloads'); await p.waitForTimeout(200); v = await shown();
    check(`${lang}: the side list picks it`, v.length === 1 && v[0] === 'downloads' && /#\/settings\/downloads$/.test(p.url()), { v, url: p.url() });
    check(`${lang}: picked one lit`, (await p.getAttribute('.kset-rail [data-sec="downloads"]', 'aria-current')) === 'page' && (await p.textContent('.settings-view > .topbar .title')).trim() === (await p.textContent('#downloads > h3')).trim());
    const txt = await p.$eval('.settings-body', (e) => e.innerText);
    check(`${lang}: no phone-only rows`, !/Android hides|أندرويد يخفيها|Download\/Kurokawa\b.*Move/.test(txt) && !(await p.$('.settings-body .card[id="downloads"] button:has-text("Move to")')));
    const navs = await p.$$eval('.kset-rail [data-sec]', (e) => e.map((x) => x.textContent.trim()));
    check(`${lang}: one Player section`, !navs.some((x) => /Player settings|إعدادات المشغّل/.test(x)), navs);
    // (The search: its finds in the rail — pages, then settings, at most 24, each with where it lives —, the page as it was.)
    await p.fill('.settings-search', lang === 'ar' ? 'اللغة' : 'theme'); await p.waitForTimeout(200); v = await shown();
    const res = await p.evaluate(() => { const r = document.querySelector('.kset-rail-results'); const kids = [...(r?.querySelectorAll('.kset-rail-kid') ?? [])]; return { shown: !!r && !r.hidden, bands: !document.querySelector('.kset-rail-nav:not(.kset-rail-results):not([hidden])'), n: kids.length, where: kids.every((k) => k.querySelector('.kset-rail-where')?.textContent.trim()), heads: [...r.querySelectorAll('.kset-rail-band-title')].length }; });
    check(`${lang}: search lists its finds in the rail, the page stays`, v.length === 1 && v[0] === 'downloads' && res.shown && res.bands && res.n >= 1 &&res.where && res.heads >= 1, { v, res });
    // (util/arNorm.ts: the same finds however the words are typed — ة as ه, a vowel mark, a pasted direction mark.)
    if (lang === 'ar') { const kids = async () => (await p.$$eval('.kset-rail-results .kset-rail-kid .kset-rail-label', (x) => x.map((e) => e.textContent.trim()))).join('|');
      const plain = await kids(); await p.fill('.settings-search', '\u200Fاللُّغه'); await p.waitForTimeout(200); const folded = await kids();
      check(`${lang}: Arabic search folded (ة/ه, marks, direction marks): the same finds`, plain.length > 0 && folded === plain, { plain, folded }); }
    await p.fill('.settings-search', 'e'); await p.waitForTimeout(200);
    const capped = (await p.$$('.kset-rail-results .kset-rail-kid')).length;
    const nSet = await p.evaluate(() => { const h = [...document.querySelectorAll('.kset-rail-results > h2')].pop(); let n = 0; for (let e = h?.nextElementSibling; e; e = e.nextElementSibling) n++; return n; });
    check(`${lang}: at most 24 settings listed`, capped > 0 && nSet <= 24, { capped, nSet });
    // (Harbor's font search words — «subtitle font», «upload font», «font pair», «custom font», «arabic font» — each finds
    // the font rows: the interface's font, the default subtitle font.)
    { const UIF = lang === 'ar' ? 'خط الواجهة' : 'Interface font'; const SUBF = lang === 'ar' ? 'خطّ الترجمة الافتراضي' : 'Default subtitle font';
      const words = lang === 'ar' ? [['خط الترجمة', [SUBF]], ['رفع خط', [UIF, SUBF]], ['زوج خطوط', [UIF]], ['خط مخصص', [UIF, SUBF]], ['خط عربي', [SUBF]]] : [['subtitle font', [SUBF]], ['upload font', [UIF, SUBF]], ['font pair', [UIF]], ['custom font', [UIF, SUBF]], ['arabic font', [SUBF]]];
      const miss = [];
      for (const [w, want] of words) { await p.fill('.settings-search', w); await p.waitForTimeout(200); const got = await p.$$eval('.kset-rail-results .kset-rail-kid .kset-rail-label', (x) => x.map((e) => e.textContent.trim())); if (!want.every((n) => got.includes(n))) miss.push({ w, got }); }
      check(`${lang}: Harbor's font search words find the font rows`, miss.length === 0, miss); }
    // (A band's summary line counts as its name: «licences» lists the Help band's page; a setting met twice listed once.)
    { await p.fill('.settings-search', lang === 'ar' ? 'التراخيص' : 'licences'); await p.waitForTimeout(200);
      const pgs = await p.evaluate(() => { const r = document.querySelector('.kset-rail-results'); const h2 = r.querySelector('.kset-rail-band-title'); const out = []; for (let e = h2?.nextElementSibling; e && e.tagName !== 'H2'; e = e.nextElementSibling) out.push(e.querySelector('.kset-rail-where')?.textContent.trim()); return { first: h2?.textContent, out }; });
      check(`${lang}: a band's summary is searched (the Help band's page found)`, pgs.out.some((w) => w === (lang === 'ar' ? 'المساعدة وعن التطبيق' : 'Help & about')), pgs);
      await p.fill('.settings-search', lang === 'ar' ? 'خطوط النظام' : 'system fonts'); await p.waitForTimeout(200);
      const labels = await p.$$eval('.kset-rail-results .kset-rail-kid .kset-rail-label', (x) => x.map((e) => e.textContent.trim()));
      const ns = lang === 'ar' ? 'عدم استعمال خطوط النظام في الترجمة أبدًا' : 'Never use system fonts for subtitles';
      check(`${lang}: «${ns}» listed once`, labels.filter((x) => x === ns).length === 1 && new Set(labels).size === labels.length, labels); }
    await p.fill('.settings-search', 'zzqxv'); await p.waitForTimeout(200);
    check(`${lang}: nothing found says so`, (await p.isVisible('.kset-rail-empty')) && (await p.$$('.kset-rail-results .kset-rail-kid')).length === 0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150); v = await shown();
    check(`${lang}: Escape lets the search go, the bands back`, (await p.inputValue('.settings-search')) === '' && v.length === 1 && v[0] === 'downloads' && (await p.isVisible('.kset-rail-band')) && !(await p.isVisible('.kset-rail-results')), v);
    await p.fill('.settings-search', lang === 'ar' ? 'حجم التخزين المؤقّت' : 'buffer'); await p.waitForTimeout(200); await p.press('.settings-search', 'Enter'); await p.waitForTimeout(300); v = await shown();
    const jumped = await p.evaluate(() => ({ lit: !!document.querySelector('.kset-jumped'), hash: location.hash, sub: [...document.querySelectorAll('.set-sub:not([hidden])')].map((x) => x.dataset.sub) }));
    check(`${lang}: Enter opens the first find, lit in the accent`, v[0] === 'player' && jumped.lit && /#\/settings\/player\/[a-z]+$/.test(jumped.hash) && jumped.sub.length === 1, { v, jumped });
    // (The Player's sub-groups: each a page, its name the title, its address kept.)
    await p.goto(base + '#/settings/player/skipping'); await p.waitForSelector('.kset-rail [data-sec]', { state: 'attached' }); await p.waitForTimeout(400);
    const sk = await p.evaluate(() => ({ subs: [...document.querySelectorAll('#player .set-sub:not([hidden])')].map((x) => x.dataset.sub), heads: [...document.querySelectorAll('#player .set-sub-head')].filter((x) => x.offsetParent).length, on: document.querySelector('.kset-rail [aria-current="page"]')?.dataset.sec, title: document.querySelector('.settings-view > .topbar .title').textContent.trim(), bg: getComputedStyle(document.querySelector('#player .set-sub:not([hidden])')).backgroundColor }));
    check(`${lang}: a Player sub-group is a page of its own`, sk.subs.join() === 'skipping' && !sk.heads && sk.on === 'player/skipping' && sk.title.length > 0 && /rgba\(0, 0, 0, 0\)|transparent/.test(sk.bg), sk);
    await pick('player/decoding'); await p.waitForTimeout(200);
    check(`${lang}: the rail picks a sub-group`, /#\/settings\/player\/decoding$/.test(p.url()) && (await p.$$eval('#player .set-sub:not([hidden])', (e) => e.map((x) => x.dataset.sub).join())) === 'decoding');
    // (Harbor's subtitle page: the sample line over the style rows, following them; the dot's and the floating
    // window's switches; «Never auto-select tracks containing» typed, its words as chips, shared with audio.)
    await pick('player/subtitles'); await p.waitForSelector('#player .kt-subprev', { timeout: 8000 }); await p.waitForTimeout(300);
    const sub = await p.evaluate(async () => { const q = (s) => document.querySelector(`#player ${s}`); const line = () => q('.kt-subprev-line span'); const pv = q('.kt-subprev'); const first = q('.pp-group[data-g="subSize"] .row, .pp-group[data-g="subSize"] .vs');
      const before = !!(pv && first && (pv.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING));
      const op = q('.kt-vs-subOpacity input[type=range]'); if (op) { op.value = '60'; op.dispatchEvent(new Event('input', { bubbles: true })); } await new Promise((r) => setTimeout(r, 60));
      const sw = (k) => q(`[data-pref="${k}"] input[role=switch]`);
      const bw = q('.kt-blockwords'); bw.value = 'Commentary, descriptive'; bw.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 60));
      const kept = JSON.parse(localStorage.getItem('kt.player')); bw.value = 'commentary'; bw.dispatchEvent(new Event('input', { bubbles: true }));
      return { before, op: line()?.style.opacity, dot: sw('subIndicator')?.checked, pip: sw('subShowInPip')?.checked, words: kept.trackBlockWords, chips: [...document.querySelectorAll('#player .kt-blockwords-chips .chip')].map((c) => c.textContent), opKept: kept.subOpacity, outlineLabel: [...document.querySelectorAll('#player .pp-group[data-g="subSize"] .row')].some((r) => r.querySelector('.pick-btn')) }; });
    check(`${lang}: Subtitles: the live sample over the style rows, following «Text opacity»`, sub.before && sub.op === '0.6' && sub.opKept === 60, sub);
    check(`${lang}: Subtitles: the dot and floating-window switches on by default; block words kept lower case, shown as chips`, sub.dot === true && sub.pip === true && JSON.stringify(sub.words) === '["commentary","descriptive"]' && sub.chips.length === 1, sub);
    // A row's choice: on its line, the control at the end, not a bar across the page.
    await pick('general'); await p.waitForTimeout(200);
    const r = await p.evaluate(() => { const row = [...document.querySelectorAll('#general .row')].find((x) => x.querySelector('.pick-btn')); const a = row.querySelector('span').getBoundingClientRect(), b = row.querySelector('.pick-btn').getBoundingClientRect(); return { same: Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 12, w: b.width, rw: row.getBoundingClientRect().width }; });
    check(`${lang}: a choice sits at the row's end`, r.same && r.w < r.rw / 2, r);
    // (The controls: the app's 52 × 32 switch — a 24 px knob when on —, the controls 44 px high.)
    const ctl = await p.evaluate(() => { const sw = document.querySelector('#general .switch-row input[type=checkbox]'); const s = sw.getBoundingClientRect(); const k = getComputedStyle(sw, '::before');
      const hs = [...document.querySelectorAll('#general .row > :is(.pick-btn, .btn)')].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().height)); return { w: s.width, h: s.height, knob: k.width, hs }; });
    check(`${lang}: a switch 52 × 32, the controls 44 px`, ctl.w === 52 && ctl.h === 32 && ctl.knob === '24px' && ctl.hs.length >= 2 && ctl.hs.every((x) => x === 44), ctl);
    // (Appearance: the side menu slim or wide, at once, kept in the menu's own key.)
    await pick('appearance'); await p.waitForTimeout(200);
    const wide = await p.evaluate(async () => { const b = (v) => document.querySelector(`.rail-width-row [data-rail-width="${v}"]`); const a0 = document.documentElement.classList.contains('rail-mini') && b('slim')?.getAttribute('aria-checked') === 'true';
      b('wide').click(); await new Promise((r) => setTimeout(r, 50)); const a1 = !document.documentElement.classList.contains('rail-mini') && localStorage.getItem('kt.rail.mini') === '0' && b('wide').getAttribute('aria-checked') === 'true';
      b('slim').click(); await new Promise((r) => setTimeout(r, 50)); const a2 = document.documentElement.classList.contains('rail-mini') && localStorage.getItem('kt.rail.mini') === '1'; return { a0, a1, a2 }; });
    check(`${lang}: the side menu slim or wide`, wide.a0 && wide.a1 && wide.a2, wide);
    await ctx.close();
  }
  // No yellow, amber or orange in Settings: light, dark and glass, every part with a colour of its own.
  for (const [theme, mode] of [['classic', 'light'], ['classic', 'dark'], ['frost', 'dark']]) {
    const ctx = await br.newContext({ viewport: { width: 1366, height: 768 } }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ status: 404 }));
    await p.addInitScript(([theme, mode]) => { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], theme, uiMode: mode }));
      window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'win32', list: async () => [], onTasks: () => () => {} }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) }); }, [theme, mode]);
    const warm = [];
    for (const page of ['general', 'sounds', 'player/playback', 'player/subtitles', 'downloads']) {
      await p.goto(base + '#/settings/' + page); await p.waitForSelector('.kset-rail [data-sec]', { state: 'attached' }); await p.waitForTimeout(500);
      warm.push(...await p.evaluate((page) => { const hue = (c) => { const m = /rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?/.exec(c); if (!m || (m[4] !== undefined && +m[4] < 0.1)) return null; const [r, g, b] = [m[1], m[2], m[3]].map((x) => x / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 0.12) return null; const d = mx - mn; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; return h < 0 ? h + 360 : h; };
        const out = []; for (const e of document.querySelectorAll('.settings-view .kset-rail *, .settings-view .settings-body .card:not([hidden]) *')) { if (!e.getClientRects().length || e.closest('.theme-card, .accent-swatches, .usage, svg')) continue; const cs = getComputedStyle(e); for (const k of ['backgroundColor', 'color', 'borderTopColor']) { if (k === 'borderTopColor' && cs.borderTopWidth === '0px') continue; const h = hue(cs[k]); if (h !== null && h >= 20 && h <= 60) out.push(`${page} ${e.tagName.toLowerCase()}.${[...e.classList].join('.')} ${k} ${cs[k]}`); } } return out.slice(0, 5); }, page));
    }
    check(`${theme}-${mode}: no yellow, amber or orange`, !warm.length, warm);
    await ctx.close();
  }
  // A phone: the same rail as the first page (phonesettings.cjs walks it).
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ status: 404 }));
  await p.addInitScript(() => localStorage.setItem('kr.lang', 'en')); await p.goto(base + '#/settings'); await p.waitForSelector('.kset-rail-category'); await p.waitForTimeout(300);
  const n = await p.$$eval('.kset-rail-category', (e) => e.filter((x) => x.offsetParent).length); check('phone: the bands listed as the first page', n > 4, n); check('phone: no page beside them', !(await p.isVisible('.settings-body')));
  await ctx.close(); await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
