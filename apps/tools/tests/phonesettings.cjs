// node tests/phonesettings.cjs [en|ar] — Settings on a phone, as the computer's: the rail of bands is the first page (the
// search on top, each band with its glyph, its name over its pages' names, a chevron — mirrored in Arabic), a band of
// several pages goes into their list, a band of one straight to its page; a page on its own, its name the title, flat rows
// and switches (role=switch, never a check box), 48 px targets. The arrow and Android's back go up a level (a page → its
// band → the bands), a typed search let go first; where a list was scrolled to is kept when coming back to it. The search
// lists pages, then settings, as the rail's: Enter or a tap opens one, the row lit. A switch changed is kept over a reload;
// deep links (#/settings/tv, #/settings/player/<sub>, #/addons) land on their page. And the add-ons list's rows.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const LANGS = process.argv.includes('en') ? ['en'] : process.argv.includes('ar') ? ['ar'] : ['en', 'ar'];
const repoRoute = (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1]); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: MIME[path.extname(f)] || 'text/plain' }); };
// (The bands in the rail's order — settingsPc.ts CATEGORIES.)
const ORDER = ['setup', 'playback', 'languages', 'addons', 'downloads', 'appearance', 'devices', 'system', 'updates', 'help'];
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port; const base = `http://127.0.0.1:${port}/`;
  const br = await chromium.launch(); const errors = []; const check = (what, ok, x) => { console.log((ok ? 'ok  ' : 'FAIL') + ' ' + what + (ok || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!ok) errors.push(what); };
  for (const lang of LANGS) {
    const L = (s) => `[${lang}] ${s}`; const AR = lang === 'ar';
    const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => void d.dismiss());
    await ctx.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, repoRoute);
    await p.addInitScript((l) => {
      if (location.protocol === 'about:') return; // (no storage there)
      localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player', 'subtitles', 'subs-subdl'], playerWith: 'app', subLangs: ['en'] }));
      const api = { addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) };
      const App = { addListener: (ev, fn) => { if (ev === 'backButton') window.__back = fn; return { remove() {} }; }, minimizeApp: () => {}, exitApp: () => {} };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App }, PluginHeaders: [] };
    }, lang);
    const back = async () => { await p.evaluate(() => window.__back()); await p.waitForTimeout(350); };
    const title = () => p.$eval('.settings-view .topbar .title', (e) => e.textContent.trim());
    const level = () => p.$eval('.settings-view', (e) => e.dataset.level);
    const shown = () => p.$$eval('.settings-body > .card', (cs) => cs.filter((c) => c.offsetParent).map((c) => c.id));
    await p.goto(base + '#/settings'); await p.waitForSelector('.kset-rail-category'); await p.waitForFunction(() => !!window.__back && !!window.__ktBack); await p.waitForTimeout(600);
    // 1. The sections.
    const home = await p.evaluate(() => ({ bands: [...document.querySelectorAll('.kset-rail-category')].filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); const ic = b.querySelector('.kset-category-icon').getBoundingClientRect(); const nm = b.querySelector('.kset-rail-label').getBoundingClientRect(); const go = b.querySelector('.kset-go svg');
        return { id: b.dataset.goBand, sec: b.dataset.sec ?? null, h: Math.round(r.height), name: b.querySelector('.kset-rail-label').textContent, pages: b.querySelector('.kset-rail-where').textContent, glyph: !!b.querySelector('.kset-category-icon svg'), iconStart: getComputedStyle(b).direction === 'rtl' ? ic.left > nm.left : ic.left < nm.left, flip: go ? getComputedStyle(go).transform : null }; }),
      search: !!document.querySelector('.kset-rail .settings-search')?.offsetParent, body: !!document.querySelector('.settings-body')?.offsetParent, dir: getComputedStyle(document.querySelector('.kset-rail')).direction,
      old: document.querySelectorAll('.settings-tabs, .settings-nav, .settings-head, .settings-results, .card.collapsed, .card-title, .set-subs.phone').length }));
    const ids = home.bands.map((b) => b.id);
    check(L('the first page lists the bands in the rail\'s order, the search on top, no page beside them'), ids.length >= 8 && ids.every((x, i) => i === 0 || ORDER.indexOf(x) > ORDER.indexOf(ids[i - 1])) && home.search && !home.body && (await title()) !== '', ids);
    check(L('each band: its glyph first, its name over its pages\' names, a chevron, 48 px at least'), home.bands.every((b) => b.glyph && b.iconStart && b.name && b.pages && b.flip && b.h >= 48), home.bands);
    check(L(AR ? 'right to left, the chevrons mirrored' : 'left to right, the chevrons as drawn'), AR ? home.dir === 'rtl' && home.bands.every((b) => /^matrix\(-1/.test(b.flip)) : home.dir === 'ltr' && home.bands.every((b) => b.flip === 'none'), home.bands.map((b) => b.flip));
    // (REX-style home: the bands as cards under small group captions in the accent, each a line of what is inside.)
    const grp = await p.evaluate(() => ({ caps: [...document.querySelectorAll('.kset-rail .kset-phone-cap')].map((c) => ({ t: c.textContent, col: getComputedStyle(c).color, next: c.nextElementSibling?.className })),
      loose: [...document.querySelectorAll('.kset-rail-nav > .kset-rail-band')].length, body: getComputedStyle(document.body).color,
      cards: [...document.querySelectorAll('.kset-phone-group .kset-rail-category')].map((b) => { const c = getComputedStyle(b); return { bg: c.backgroundColor, r: parseFloat(c.borderTopLeftRadius) + parseFloat(c.borderBottomLeftRadius) }; }) }));
    check(L('the bands in five groups under captions (accent-coloured), none loose; each band a card'), grp.caps.length === 5 && grp.caps.every((c) => c.t && c.next === 'kset-phone-group' && c.col !== grp.body) && grp.loose === 0 && grp.cards.every((c) => c.bg !== 'rgba(0, 0, 0, 0)' && c.r > 0), grp);
    const word = AR ? 'ترجم' : 'subtitle'; await p.fill('.settings-search', word); await p.waitForTimeout(300);
    const finds = await p.$$eval('.kset-rail-results .kset-rail-kid .kset-rail-label', (e) => e.map((x) => x.textContent));
    check(L(`one word («${word}») finds settings rows that hold it`), finds.length >= 3 && finds.filter((x) => x.toLowerCase().includes(word)).length >= 2, finds.slice(0, 6));
    await p.fill('.settings-search', ''); await p.waitForTimeout(250);
    check(L('none of the old folding list left (bar of tabs, chips, folded cards, «jump to» list)'), home.old === 0, home.old);
    // 2. Into a band, into a page, back up with the arrow and with Android's back; the list's scroll kept.
    const devices = home.bands.find((b) => b.sec); check(L('a band of one page goes straight to it'), !!devices, home.bands);
    await p.evaluate(() => { document.querySelector('.kset-rail').scrollTop = 160; }); const top0 = await p.$eval('.kset-rail', (e) => e.scrollTop);
    await p.click('.kset-rail-category[data-go-band="playback"]'); await p.waitForTimeout(250);
    const rows = await p.$$eval('.kset-rail-row', (rs) => rs.filter((r) => r.offsetParent).map((r) => ({ sec: r.dataset.sec, h: Math.round(r.getBoundingClientRect().height), go: !!r.querySelector('.kset-go') })));
    check(L('Playback: its pages listed — the Player\'s thirteen first, each with its chevron, 48 px —, the search and the profile away'), rows.length >= 13 && rows.slice(0, 13).every((r) => /^player\//.test(r.sec)) && rows.every((r) => r.h >= 48 && r.go) && !(await p.isVisible('.settings-search')) && (await level()) === 'band', rows);
    check(L('the title is the band\'s'), (await title()) === home.bands.find((b) => b.id === 'playback').name);
    await p.evaluate(() => { document.querySelector('.kset-rail').scrollTop = 120; }); const top1 = await p.$eval('.kset-rail', (e) => e.scrollTop);
    await p.click('.kset-rail-row[data-sec="player/decoding"]'); await p.waitForTimeout(400);
    check(L('a page: its rows alone, the rail away, its name the title, in the address'), (await shown()).join() === 'player' && await p.isVisible('#player .set-sub[data-sub="decoding"]') && !(await p.isVisible('.kset-rail')) && (await level()) === 'page' && /#\/settings\/player\/decoding$/.test(p.url()) && (await title()) === (await p.$eval('.set-sub-head[data-sub="decoding"]', (e) => e.textContent.trim())), await shown());
    const flat = await p.$$eval('.settings-body .card:not([hidden]) :is(.row, .switch-row)', (rs) => rs.filter((r) => r.offsetParent && !r.matches(':hover')).map((r) => { const c = getComputedStyle(r); return { bg: c.backgroundColor, h: r.getBoundingClientRect().height }; }));
    check(L('rows as slices of one card, 48 px at least'), flat.length >= 3 && flat.every((r) => r.h >= 48 && r.bg !== 'rgba(0, 0, 0, 0)' && r.bg === flat[0].bg), flat.slice(0, 4));
    const boxes = await p.$$eval('.settings-body input[type=checkbox]', (is) => is.filter((i) => i.offsetParent).map((i) => ({ role: i.getAttribute('role'), w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height) })));
    check(L('its switches are switches (role=switch, 52 × 32), no check box'), boxes.length >= 1 && boxes.every((b) => b.role === 'switch' && b.w === 52 && b.h === 32), boxes);
    await p.click('.settings-view .topbar [data-icon="back"]'); await p.waitForTimeout(300);
    check(L('the arrow: up to the band\'s list, scrolled as it was'), (await level()) === 'band' && Math.abs((await p.$eval('.kset-rail', (e) => e.scrollTop)) - top1) <= 2 && /#\/settings$/.test(p.url()), { top1, now: await p.$eval('.kset-rail', (e) => e.scrollTop) });
    await back();
    check(L('Android\'s back: up to the bands, scrolled as they were'), (await level()) === 'home' && Math.abs((await p.$eval('.kset-rail', (e) => e.scrollTop)) - top0) <= 2 && (await title()) === (await p.evaluate(() => document.querySelector('.kset-rail').getAttribute('aria-label'))), { top0, now: await p.$eval('.kset-rail', (e) => e.scrollTop) });
    // 3. A switch: changed, kept over a reload.
    await p.click('.kset-rail-category[data-go-band="setup"]'); await p.click('.kset-rail-row[data-sec="general"]'); await p.waitForTimeout(300);
    const sw = p.locator('#general label.switch-row input[role="switch"]').first(); const was = await sw.isChecked();
    await p.locator('#general label.switch-row').filter({ has: p.locator('input[role="switch"]') }).first().click(); await p.waitForTimeout(200);
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).swipeTabs);
    check(L('a switch tapped (its row): turned, kept'), (await sw.isChecked()) === !was && saved === !was, { was, saved });
    await p.reload(); await p.waitForSelector('#general:not([hidden])'); await p.waitForTimeout(400);
    check(L('…the same after a reload, on the same page'), (await p.locator('#general label.switch-row input[role="switch"]').first().isChecked()) === !was && (await level()) === 'page');
    await back(); await back();
    check(L('back from General: Account & setup, then the bands'), (await level()) === 'home');
    // 4. The search, as the rail's: pages, then settings; Enter opens the first; back lets it go first.
    const priv = await p.$eval('#privacy > h3', (e) => e.textContent.trim());
    await p.fill('.settings-search', priv.toLowerCase()); await p.waitForTimeout(250);
    const res = await p.evaluate(() => ({ heads: [...document.querySelectorAll('.kset-rail-results .kset-rail-band-title')].map((h) => h.textContent), kids: [...document.querySelectorAll('.kset-rail-results .kset-rail-kid')].map((k) => ({ t: k.textContent, h: Math.round(k.getBoundingClientRect().height) })), bands: !!document.querySelector('.kset-rail-nav:not(.kset-rail-results)')?.offsetParent }));
    check(L(`the search «${priv}»: its page listed first, the bands away, 48 px rows`), res.kids.length >= 1 && res.kids[0].t.startsWith(priv) && !res.bands && res.kids.every((k) => k.h >= 48), res);
    await back();
    check(L('Android\'s back lets the search go first, the bands back'), (await p.inputValue('.settings-search')) === '' && (await level()) === 'home' && await p.isVisible('.kset-rail-category'));
    await p.fill('.settings-search', priv.toLowerCase()); await p.press('.settings-search', 'Enter'); await p.waitForTimeout(400);
    check(L('Enter opens the first find: the page'), (await shown()).join() === 'privacy' && (await title()) === priv && (await p.inputValue('.settings-search')) === '');
    await back(); check(L('…and back goes up to its band (System)'), (await level()) === 'band' && await p.isVisible('.kset-rail-row[data-sec="privacy"]')); await p.mouse.move(2, 2); await p.waitForTimeout(250); check(L('…and no row of the list is kept marked on the way back'), await p.$$eval('.kset-rail-row', (rs) => new Set(rs.filter((r) => r.offsetParent).map((r) => getComputedStyle(r).backgroundColor)).size === 1));
    await p.evaluate(() => { window.dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' })); }); await p.waitForTimeout(500);
    check(L('the browser\'s resize-observer notice is never shown as an error'), !(await p.$$eval('.toast', (ts) => ts.some((x) => /ResizeObserver/.test(x.textContent)))));
    await back();
    const q = AR ? 'حجم التخزين المؤقّت' : 'buffer'; await p.fill('.settings-search', q); await p.waitForTimeout(250);
    await p.locator('.kset-rail-results .kset-rail-kid').last().click(); await p.waitForTimeout(700);
    const lit = await p.evaluate(() => { const r = document.querySelector('.kset-jumped'); if (!r) return null; const b = r.getBoundingClientRect(); return { inView: b.top >= 0 && b.bottom <= innerHeight && b.height > 0, sub: r.closest('.set-sub')?.dataset.sub }; });
    check(L(`a setting found («${q}») and tapped: its page shown, the row in view and lit`), !!lit && lit.inView && (await level()) === 'page', lit);
    // 5. Deep links.
    for (const [hash, card, sub] of [['#/settings/tv', 'tv'], ['#/settings/player/subtitles', 'player', 'subtitles'], ['#/addons', 'addons'], ['#/settings/models', 'models']]) {
      await p.goto(base + hash); await p.waitForSelector('.settings-view'); await p.waitForTimeout(700);
      const ok = (await shown()).join() === card && (await level()) === 'page' && (!sub || await p.isVisible(`#player .set-sub[data-sub="${sub}"]`)) && !(await p.isVisible('.kset-rail'));
      check(L(`a link ${hash} lands on its page`), ok, { shown: await shown(), level: await level() });
    }
    // (Tapped somewhere in the app, a link is come back from to where it was tapped; the app opened on it has only the page's own list above.)
    await back(); check(L('back from a page a link opened: where the link was'), await p.evaluate(() => location.hash) === '#/addons', await p.evaluate(() => location.hash));
    await p.goto('about:blank'); await p.goto(base + '#/settings/models'); await p.waitForSelector('.settings-view'); await p.waitForTimeout(700);
    await back(); check(L('back from a linked page: its band\'s list (Add-ons & sources), its page among them'), (await level()) === 'band' && await p.isVisible('.kset-rail-row[data-sec="models"]'));
    // (An add-on's sources' options: a page of their own in the same band.)
    const srcRow = p.locator('.kset-rail-row[data-sec^="src-"]').first();
    if (await srcRow.count()) { await srcRow.click(); await p.waitForTimeout(300); check(L('an add-on\'s sources\' options: a page of the Add-ons band'), (await shown()).length === 1 && /^src-/.test((await shown())[0]) && !!(await p.$('.settings-body > .card:not([hidden]) input'))); }
    else check(L('an add-on\'s sources\' options: a page of the Add-ons band'), false);
    await ctx.close();
  }
  // The add-ons list (Settings → Add-ons) on phones of 320, 360 and 412 px and a computer, in English and Arabic. A phone:
  // one row each — icon, name, a line of its state, an arrow or «Install» —, its page (what it is, its options, Remove)
  // behind a tap. A computer: name and description, the actions beside, a long description folded with «More».
  // No other app's or site's name in what the app writes.
  const NAMES = /AniChart|LiveChart|Hayase|Seanime|Nyaa|Torrentio|Knaben|Pirate Bay|\bYTS\b|EZTV|SeaDex|AnimeTosho|SubDL|OpenSubtitles|SubSource|Gestdown|Podnapisi|Subf2m|Jimaku|YIFY|Stremio|Cinemeta/;
  for (const [vw, vh, kind] of [[320, 640, 'phone'], [360, 780, 'phone'], [412, 860, 'phone'], [1440, 900, 'pc']]) for (const lang of LANGS) {
    const q = await br.newPage({ viewport: { width: vw, height: vh } }); q.on('pageerror', (e) => errors.push(e.message));
    await q.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1]); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: MIME[path.extname(f)] || 'text/plain', headers: { 'access-control-allow-origin': '*' } }); });
    await q.addInitScript((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'subtitles', 'player'], lang: l, subLangs: ['en'] })); }, lang);
    await q.goto(`http://127.0.0.1:${port}/#/settings/addons`); await q.waitForSelector('.addons-list .addon-row .row-btns', { timeout: 15000 }); await q.waitForTimeout(500);
    const tag = `${kind} ${vw} ${lang}`;
    const m = await q.evaluate((phone) => {
      const rows = [...document.querySelectorAll('.addons-list .addon-row')]; const out = { rows: rows.length, clipped: [], touching: [], small: [], unequal: [], notBelow: [], tall: [], noLabel: [], text: rows.map((r) => r.innerText).join('\n') };
      const vw = document.documentElement.clientWidth;
      for (const row of rows) {
        const rr = row.getBoundingClientRect(); const kids = [...row.querySelectorAll(':scope > .row-btns > *')].filter((k) => k.getBoundingClientRect().width > 0); const grow = row.querySelector(':scope > .grow').getBoundingClientRect();
        for (const k of kids) { const r = k.getBoundingClientRect(); if (r.left < rr.left - 0.5 || r.right > rr.right + 0.5 || r.left < -0.5 || r.right > vw + 0.5 || k.scrollWidth > k.clientWidth + 1) out.clipped.push(row.dataset.id + ':' + (k.textContent.trim() || k.getAttribute('aria-label')));
          if (r.height < (phone ? 47.5 : 39.5)) out.small.push(row.dataset.id + ':' + r.height.toFixed(1)); if (phone && !(r.left >= grow.right - 0.5 || r.right <= grow.left + 0.5)) out.notBelow.push(row.dataset.id);
          if (k.matches('button') && !(k.textContent.trim() || k.getAttribute('aria-label'))) out.noLabel.push(row.dataset.id); }
        for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) { const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect(); const dx = Math.max(a.left - b.right, b.left - a.right), dy = Math.max(a.top - b.bottom, b.top - a.bottom); if (Math.max(dx, dy) < 7.5) out.touching.push(row.dataset.id); }
        if (phone) { const byTop = {}; for (const k of kids) { const r = k.getBoundingClientRect(); (byTop[Math.round(r.top)] ??= []).push(r.width); } for (const ws of Object.values(byTop)) if (Math.max(...ws) - Math.min(...ws) > 1.5) out.unequal.push(row.dataset.id); }
        const d = row.querySelector('small.clamp'); if (d) { const lh = parseFloat(getComputedStyle(d).lineHeight) || 18; if (!d.classList.contains('open') && d.clientHeight > lh * 3 + 2) out.tall.push(row.dataset.id); const more = row.querySelector('.clamp-more'); if (d.scrollHeight > d.clientHeight + 1 && (!more || more.hidden)) out.tall.push(row.dataset.id + ':no-more'); }
      }
      return out; }, kind === 'phone');
    check(`${tag}: the add-ons are listed with their action rows`, m.rows >= 3);
    check(`${tag}: no action clipped or beyond its row / the screen`, !(m.clipped.length && console.log('  clipped:', m.clipped.join(' | ')) === undefined) && !m.clipped.length);
    check(`${tag}: no two controls touching (8 px apart)`, !m.touching.length);
    check(`${tag}: every action ${kind === 'phone' ? '48' : '40'} px high at least`, !(m.small.length && console.log('  small:', m.small.join(' | ')) === undefined) && !m.small.length);
    check(`${tag}: every button has a name (text or label)`, !m.noLabel.length);
    if (kind === 'phone') { check(`${tag}: the action sits beside the text, one to a row at most`, !m.notBelow.length && !m.unequal.length); }
    check(`${tag}: a description is at most three lines, «More» when it is cut`, !m.tall.length);
    check(`${tag}: no other app's or site's name in the rows' text`, !(NAMES.test(m.text) && console.log('  name:', NAMES.exec(m.text)[0]) === undefined) && !NAMES.test(m.text));
    if (kind === 'phone') {
      check(`${tag}: one row each — name and a line, a long name beside «Install» on two —, the whole row a button`, await q.$$eval('.addons-list .addon-row', (rs) => rs.every((r) => { const b = r.getBoundingClientRect(); const o = r.querySelector('.addon-open').getBoundingClientRect(); return b.height >= 56 && b.height <= (r.querySelector('.row-btns') ? 104 : 84) && o.width > b.width - 4; })));
      await q.click('.addon-row[data-id="subtitles"] .addon-open', { position: { x: 40, y: 20 } }); await q.waitForSelector('.sheet .addon-about'); await q.waitForTimeout(400);
      check(`${tag}: its page: what it is, its options, Remove`, await q.evaluate(() => !!document.querySelector('.sheet .addon-about .hint').textContent && !!document.querySelector('.sheet .sub-auto-on input[role="switch"]') && !!document.querySelector('.sheet .addon-act.danger')));
    }
    await q.close();
  }
  check('no page errors', !errors.length);
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
