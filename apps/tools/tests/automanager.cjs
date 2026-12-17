// node tests/automanager.cjs : «New episodes» (src/views/autoManager.ts) in a browser at 360×800, in en and ar, the
// phone shell stubbed and nothing asked of the network: opened from Settings → TV & Movies (the old follow list gone,
// one link in its place); a TV follow and an anime rule listed with their status (fetched, the last one, no sources
// found, first check pending, next air, limit reached); the choices (quality, cached only / torrents too — series
// and anime —, the stop rule) saved on the entry; Stop with undo; «Check now»; 48 px targets, no sideways scroll, RTL.
// Env: SHOTS=<dir> to keep pictures.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const A = require('./uiaudit.cjs');
const DIST = path.join(__dirname, '..', 'dist');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const DAY = 864e5;
(async () => {
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': A.mime(f) }); fs.createReadStream(f).pipe(res); }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`; const br = await chromium.launch();
  for (const lang of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await A.stubShell(ctx, { pc: false, lang, base: BASE, theme: 'dark' });
    const now = Date.now();
    await ctx.addInitScript(([now, DAY]) => { if (sessionStorage.getItem('am-seeded')) return; sessionStorage.setItem('am-seeded', '1'); const s = JSON.parse(localStorage.getItem('kt.settings') || '{}');
      s.tvFollows = [{ id: 'tt0001', name: 'Lantern Grove', season: 2, episode: 5, quality: '1080', enabled: true, grabbed: 4, lastGrabbed: 'S2E4', lastCheckedAt: now - 600000, nextAir: now + 3 * DAY, grabbedKeys: [] },
        { id: 'tt0002', name: 'Quiet Harbour', season: 1, episode: 1, quality: '', enabled: true, allowP2p: false, lastError: 'none', lastCheckedAt: now - 60000, stop: { kind: 'count', value: 2, from: 0 }, grabbed: 2 }];
      s.animeAuto = [{ anilistId: 77, title: 'Sky Tide', resolution: '720', group: '', dub: 'any', require: '', avoid: '', next: 3, enabled: true }];
      localStorage.setItem('kt.settings', JSON.stringify(s)); }, [now, DAY]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${BASE}/#/settings/tv`); await p.waitForSelector('.auto-mgr-link', { timeout: 15000 });
    // (The keys block — «Title data and scores», views/tvKeys.ts — has its own heading; any other one would be the old follow list.)
    const tvCard = await p.$eval('#tv', (c) => ({ h4: [...c.querySelectorAll('h4')].filter((e) => !e.closest('.tm-keys')).map((e) => e.textContent), names: ['Lantern Grove', 'Quiet Harbour'].filter((n) => c.textContent.includes(n)) }));
    ok(`${lang}: Settings → TV & Movies: one link, no follow list`, (await p.$$('.auto-mgr-link')).length === 1 && !tvCard.h4.length && !tvCard.names.length, tvCard);
    await p.click('.auto-mgr-link'); await p.waitForSelector('.auto-mgr .auto-row', { timeout: 10000 });
    const rows = await p.$$eval('.auto-row', (es) => es.map((e) => ({ title: e.querySelector('.auto-title b').textContent, status: e.querySelector('.auto-status').textContent, picks: e.querySelectorAll('.auto-picks > button').length })));
    console.log(JSON.stringify(rows));
    ok(`${lang}: three entries, series and anime in one list`, rows.length === 3 && rows.map((r) => r.title).join('|') === 'Lantern Grove|Quiet Harbour|Sky Tide');
    if (lang === 'en') {
      ok('status: fetched, the last one, the next air date', /4 fetched · last S2E4 · next airs in 3 d/.test(rows[0].status), rows[0].status);
      ok('status: no sources found, limit reached (2 of 2)', /No sources found|2 fetched/.test(rows[1].status) && /Limit reached/.test(rows[1].status), rows[1].status);
      ok('status: first check pending', /First check pending/.test(rows[2].status), rows[2].status);
    }
    ok(`${lang}: a series and an anime have three choices each (quality, source, stop)`, rows[0].picks === 3 && rows[2].picks === 3, rows.map((r) => r.picks));
    if (process.env.SHOTS) { await p.waitForTimeout(800); await p.screenshot({ path: path.join(process.env.SHOTS, `automanager-${lang}.png`) }); }
    // (Choices: the stop rule of the first series, then its source.)
    const one = () => p.waitForFunction(() => document.querySelectorAll('.sheet').length === 1, null, { timeout: 5000 }).catch(() => undefined);
    const pickOpt = async (rowIdx, btnIdx, optText) => { await one(); await p.locator('.auto-row').nth(rowIdx).locator('.auto-picks > button').nth(btnIdx).click(); await p.waitForFunction(() => document.querySelectorAll('.sheet').length === 2, null, { timeout: 5000 }); await p.locator('.sheet').last().locator('.dest-row', { hasText: optText }).first().click(); await one(); };
    if (lang === 'en') {
      await pickOpt(0, 2, 'For 3 more episodes');
      await pickOpt(0, 1, 'Cached only');
      await pickOpt(2, 0, '1080p');
      await pickOpt(2, 1, 'Cached only');
      const st = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')));
      const f = st.tvFollows.find((x) => x.id === 'tt0001'); const r = st.animeAuto[0];
      ok('choices saved: a count of 3 counted from the 4 fetched, cached only, the anime\'s quality and cached only', f.stop?.kind === 'count' && f.stop.value === 3 && f.stop.from === 4 && f.allowP2p === false && r.resolution === '1080' && r.allowP2p === false, { stop: f.stop, p2p: f.allowP2p, res: r.resolution, ap2p: r.allowP2p });
      await p.locator('.auto-row').nth(1).locator('.auto-stop').click(); await p.waitForTimeout(300);
      let n = await p.$$eval('.auto-row', (es) => es.length); const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).tvFollows.length);
      ok('Stop: the series gone from the list and the settings', n === 2 && stored === 1, [n, stored]);
      await p.locator('.toast button').first().click().catch(() => undefined); await p.waitForTimeout(400);
      n = await p.$$eval('.auto-row', (es) => es.length);
      ok('… undo brings it back', n === 3 && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).tvFollows.length)) === 2, n);
      await p.click('.auto-check'); await p.waitForTimeout(200);
      ok('Check now: runs (the button says so or is done) without a page error', !errs.length, errs);
      await p.waitForFunction(() => !document.querySelector('.auto-check[disabled]'), null, { timeout: 30000 }).catch(() => undefined);
    }
    const lay = await p.evaluate(() => {
      const small = [...document.querySelectorAll('.auto-mgr button')].filter((b) => b.offsetParent && !b.classList.contains('auto-cover')).map((b) => { const r = b.getBoundingClientRect(); return [b.className, Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => w < 48 || h < 48);
      const sh = document.querySelector('.auto-mgr'); return { small, wide: sh.scrollWidth > sh.clientWidth + 1, dir: getComputedStyle(document.querySelector('.auto-row')).direction };
    });
    ok(`${lang}: every button at least 48 px, no sideways scroll`, !lay.small.length && !lay.wide, lay);
    ok(`${lang}: direction ${lang === 'ar' ? 'rtl' : 'ltr'}`, lay.dir === (lang === 'ar' ? 'rtl' : 'ltr'));
    ok(`${lang}: no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
