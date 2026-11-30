// Settings' bar of tabs (the default layout): All, The app, then each installed add-on that has something to set
// — its cards, and its sources' options on its own page —; «One list» in General takes the bar away.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const errors = []; const check = (what, ok) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) errors.push(what); };
  const p = await br.newPage({ viewport: { width: 400, height: 860 } }); p.on('pageerror', (e) => errors.push(e.message));
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1]); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: MIME[path.extname(f)] || 'text/plain' }); });
  await p.addInitScript(() => { localStorage.setItem('kr.lang', 'en'); if (!localStorage.getItem('kt.settings')) localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'subtitles', 'subs-subdl', 'torrent-search', 'torrent-search-tpb'], subLangs: ['en'] })); });
  await p.goto(`http://127.0.0.1:${port}/#/settings`); await p.waitForSelector('.settings-tabs .chip'); await p.waitForTimeout(800);
  const tabs = await p.$$eval('.settings-tabs .chip', (c) => c.map((x) => x.textContent.trim())); console.log('tabs:', tabs.join(' | '));
  check('All, The app, then the add-ons with settings', tabs[0] === 'All settings' && tabs[1] === 'The app' && tabs.some((x) => /Anime/.test(x)) && tabs.some((x) => /TV/.test(x)) && tabs.some((x) => /Subtitles/.test(x)));
  const allIds = await p.$$eval('.settings-view section.card', (c) => c.map((x) => x.id)); check('All shows every card', allIds.includes('general') && allIds.includes('anime') && allIds.includes('tv'));
  await p.locator('.settings-tabs .chip', { hasText: 'Anime' }).click(); await p.waitForTimeout(200);
  let ids = await p.$$eval('.settings-view section.card', (c) => c.map((x) => x.id)); console.log('anime tab:', ids.join(' '));
  check('the Anime tab: its cards only, open', ids.includes('anime') && ids.includes('anilist') && ids.includes('episodes') && !ids.includes('general') && !ids.includes('tv') && !(await p.$('section.card.collapsed')));
  await p.locator('.settings-tabs .chip', { hasText: 'Subtitles' }).click(); await p.waitForTimeout(200);
  ids = await p.$$eval('.settings-view section.card', (c) => c.map((x) => x.id)); console.log('subtitles tab:', ids.join(' '));
  const srcText = await p.$eval('#src-subtitles', (e) => e.innerText).catch(() => '');
  check('the Subtitles tab: languages and its sources\' options', ids.includes('sublangs') && /SubDL/i.test(srcText) && !!(await p.$('#src-subtitles input')));
  const tsTab = tabs.find((x) => /torrent/i.test(x));
  if (tsTab) { await p.locator('.settings-tabs .chip', { hasText: tsTab }).click(); await p.waitForTimeout(200); check('a sources-only add-on gets a page of its options', !!(await p.$('[id^="src-"] input'))); }
  await p.locator('.settings-tabs .chip', { hasText: 'The app' }).click(); await p.waitForTimeout(200);
  ids = await p.$$eval('.settings-view section.card', (c) => c.map((x) => x.id)); console.log('app tab:', ids.join(' '));
  check('The app: general and the rest, no add-on cards', ids.includes('general') && ids.includes('updates') && !ids.includes('anime') && !ids.includes('sublangs'));
  // One list instead.
  await p.click('#general h3').catch(() => undefined); await p.waitForTimeout(100);
  await p.locator('#general .row', { hasText: 'Settings layout' }).locator('button').click(); await p.locator('.sheet .dest-row, .sheet label, .sheet button', { hasText: 'One list' }).first().click(); await p.waitForTimeout(300);
  check('One list: no bar, every card', await p.$eval('.settings-tabs', (e) => e.hidden) && (await p.$$('.settings-view section.card')).length >= allIds.length);
  check('the choice kept', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).settingsLayout === 'list'));
  // The add-ons list (Settings → Add-ons) on phones of 320, 360 and 412 px and a computer, in English and Arabic: icon, name
  // and description on top at full width; the actions in a row of their own under them — nothing clipped, nothing
  // touching, equal widths, 48 px high on a phone (40 on a computer); a long description folded to three lines with «More»;
  // the bar of tabs fades where it is cut and shows the chosen tab. No other app's or site's name in what the app writes.
  const NAMES = /AniChart|LiveChart|Hayase|Seanime|Nyaa|Torrentio|Knaben|Pirate Bay|\bYTS\b|EZTV|SeaDex|AnimeTosho|SubDL|OpenSubtitles|SubSource|Gestdown|Podnapisi|Subf2m|Jimaku|YIFY|Stremio|Cinemeta/;
  for (const [vw, vh, kind] of [[320, 640, 'phone'], [360, 780, 'phone'], [412, 860, 'phone'], [1440, 900, 'pc']]) for (const lang of ['en', 'ar']) {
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
          if (r.height < (phone ? 47.5 : 39.5)) out.small.push(row.dataset.id + ':' + r.height.toFixed(1)); if (phone && r.top < grow.bottom - 0.5) out.notBelow.push(row.dataset.id);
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
    if (kind === 'phone') { check(`${tag}: the actions sit under the text, equal widths`, !m.notBelow.length && !m.unequal.length); }
    check(`${tag}: a description is at most three lines, «More» when it is cut`, !m.tall.length);
    check(`${tag}: no other app's or site's name in the rows' text`, !(NAMES.test(m.text) && console.log('  name:', NAMES.exec(m.text)[0]) === undefined) && !NAMES.test(m.text));
    if (kind === 'phone') {
      const more = await q.$('.addons-list .clamp-more:not([hidden])');
      if (more) { await more.click(); check(`${tag}: «More» opens the whole description`, await q.evaluate(() => !!document.querySelector('.addons-list small.clamp.open'))); }
      await q.evaluate(() => window.scrollTo(0, 0)); await q.goto(`http://127.0.0.1:${port}/#/settings`); await q.waitForSelector('.settings-tabs .chip', { timeout: 10000 }); await q.waitForTimeout(400);
      const chips = await q.evaluate(() => { const bar = document.querySelector('.settings-tabs'); const on = bar.querySelector('.chip.on').getBoundingClientRect(); const b = bar.getBoundingClientRect(); return { cut: bar.scrollWidth > bar.clientWidth + 1, fade: bar.classList.contains('cut-r') || bar.classList.contains('cut-l'), onIn: on.left >= b.left - 1 && on.right <= b.right + 1 }; });
      check(`${tag}: the tab bar fades where it is cut, the chosen tab in view`, chips.cut ? chips.fade && chips.onIn : chips.onIn);
    }
    await q.close();
  }
  check('no page errors', !errors.length);
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
