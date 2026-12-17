// node tests/stremiowalk.cjs [en|ar] [--shots <dir>] : Settings → Sync → Stremio walked in the app (dist/) against the
// stand-in account (tests/stremiofake.cjs; the real sites are never reached): computer 1258 and phone 390, dark theme.
// Signed out — email and a masked password with «Show», «Sign in» disabled until both are there; a wrong password
// said in one line; signed in — the account, the result line, the switches (real switches), «Add-ons» opening a sheet
// of the account's add-ons (local ones left out, the one already here shown so) that installs the chosen one; the
// part-watched film brought shows in TV's Continue watching; sign-out. Targets ≥ 40 px (computer) / 48 px (phone),
// buttons of a row equal and apart, no yellow/amber/orange, right-to-left in Arabic, the block opaque with text at
// 4.5:1, the password never kept. Shots only with --shots (stremio-*.png).
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs');
const { makeFake, toFake, ACCOUNT } = require('./stremiofake.cjs'); const DC = require('./dialogcheck.cjs');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 900000).unref();
const shot = async (p, name, full = false) => { if (!SHOTS) return; await p.waitForTimeout(450); await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.screenshot({ path: path.join(SHOTS, `stremio-${name}.png`), fullPage: full }); };
const MANIFEST = { id: 'org.example.madeup', name: 'Made-up Streams', version: '1.0.0', resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] };

(async () => {
  const fake = makeFake(); const port = await fake.listen();
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const seed = () => {
    fake.S.items.clear(); fake.S.sessions.clear();
    const now = Date.now(); const iso = (ms) => new Date(ms).toISOString();
    fake.item({ id: 'tt0100001', state: { flaggedWatched: 1, timesWatched: 1 }, at: iso(now - 5 * 864e5) });
    fake.item({ id: 'tt0100002', removed: true, temp: true, poster: 'https://img.example/poster/2.png', state: { timeOffset: 30 * 60e3, duration: 100 * 60e3 }, at: iso(now - 3600e3) });
    fake.S.addons = [
      { transportUrl: 'https://v3-cinemeta.strem.io/manifest.json', manifest: { name: 'Cinemeta' }, flags: { official: true, protected: true } },
      { transportUrl: 'http://127.0.0.1:11470/local-addon/manifest.json', manifest: { name: 'Local Files' }, flags: { official: true } },
      { transportUrl: 'https://addon.example/abc/manifest.json', manifest: { name: 'Made-up Streams' }, flags: {} },
    ];
  };
  const open = async (o) => {
    const { ctx, p } = await F.open(br, { ...o, dpr: SHOTS ? 2 : 1, settings: { uiMode: 'dark' } });
    const relay = async (r) => {
      const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept' }, body: '' });
      const res = await fetch(toFake(q.url(), port), { method: q.method(), headers: { 'content-type': 'application/json' }, body: q.postData() ?? undefined });
      return r.fulfill({ status: res.status, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: await res.text() });
    };
    await ctx.route('https://api.strem.io/**', relay); await ctx.route('https://v3-cinemeta.strem.io/meta/**', relay);
    await ctx.route('https://addon.example/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify(MANIFEST) }));
    p.dialogs = 0; p.on('dialog', (d) => { p.dialogs++; void d.dismiss(); });
    await p.goto(`${base}#/settings/sync`); await p.waitForSelector('#sync .sync-svc[data-svc=stremio] .stremio-email'); await p.waitForTimeout(300);
    return { ctx, p };
  };
  const blk = '#sync .sync-svc[data-svc=stremio]';
  const targets = (p, min, root) => p.evaluate(({ min, root }) => [...document.querySelectorAll(`${root} button, ${root} input:not([type=checkbox]), ${root} .switch-row`)].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h < min || x.w < min), { min, root });
  const rowsEqual = (p) => p.evaluate((blk) => [...document.querySelectorAll(`${blk} .sync-btns`)].filter((r) => r.offsetParent !== null).map((r) => {
    const bs = [...r.children].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect()); if (bs.length < 2) return null;
    const ws = bs.map((b) => Math.round(b.width)); const xs = [...bs].sort((a, b) => a.left - b.left); let bad = Math.max(...ws) - Math.min(...ws) > 2 ? { ws } : null;
    for (let i = 1; i < xs.length; i++) if (Math.round(xs[i].top) === Math.round(xs[i - 1].top) && xs[i].left - xs[i - 1].right < 6) bad = { gap: xs[i].left - xs[i - 1].right };
    return bad; }).filter(Boolean), blk);
  const warmIn = (p, root) => p.evaluate((root) => [...document.querySelectorAll(`${root}, ${root} *`)].filter((e) => e.offsetParent !== null).flatMap((e) => { const cs = getComputedStyle(e); return [cs.backgroundColor, cs.color, cs.borderTopColor].map((c) => ({ c, t: e.className })); }), root).then((l) => l.filter((x) => DC.warm(x.c)).slice(0, 5));
  const common = async (p, tag, min, root = blk) => {
    ok(`${tag}: targets ≥ ${min} px`, (await targets(p, min, root)).length === 0, await targets(p, min, root));
    ok(`${tag}: no yellow, amber or orange`, (await warmIn(p, root)).length === 0, await warmIn(p, root));
  };

  for (const lang of LANGS) {
    for (const form of ['pc', 'phone']) {
      const pc = form === 'pc'; const tag = `${lang} ${pc ? 'pc1258' : 'p390'}`; const min = pc ? 40 : 48; const sfx = `${pc ? 'pc' : 'phone'}-${lang}`;
      seed(); const { ctx, p } = await open({ pc, w: pc ? 1258 : 390, h: pc ? 860 : 844, lang });
      // ---- signed out
      await p.$eval(blk, (e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -80));
      ok(`${tag}: Stremio after the tracking services, marked Beta`, await p.evaluate(() => { const b = [...document.querySelectorAll('#sync .sync-svc')].map((x) => x.dataset.svc); return b.indexOf('stremio') > b.indexOf('simkl') && !!document.querySelector('#sync .sync-svc[data-svc=stremio] .sync-beta'); }));
      ok(`${tag}: Sign in disabled until the email and the password are there`, await p.$eval(`${blk} .stremio-signin`, (b) => b.disabled));
      ok(`${tag}: the password masked`, (await p.$eval(`${blk} .stremio-pass`, (i) => i.type)) === 'password');
      ok(`${tag}: right-to-left as the language, the fields left-to-right`, (await p.evaluate((b) => getComputedStyle(document.querySelector(b)).direction, blk)) === (lang === 'ar' ? 'rtl' : 'ltr') && (await p.$eval(`${blk} .stremio-email`, (i) => getComputedStyle(i).direction)) === 'ltr');
      await p.fill(`${blk} .stremio-email`, ACCOUNT.email); await p.fill(`${blk} .stremio-pass`, 'not-it');
      ok(`${tag}: both typed: Sign in enabled`, await p.$eval(`${blk} .stremio-signin`, (b) => !b.disabled));
      await p.click(`${blk} .stremio-pass + .sync-eye`);
      ok(`${tag}: «Show» reveals the password`, (await p.$eval(`${blk} .stremio-pass`, (i) => i.type)) === 'text' && (await p.getAttribute(`${blk} .stremio-pass + .sync-eye`, 'aria-pressed')) === 'true');
      await p.click(`${blk} .stremio-pass + .sync-eye`);
      await common(p, `${tag} signed out`, min);
      const r = await DC.measure(p, blk); ok(`${tag}: the block opaque, its text at 4.5:1`, !r.missing && r.alpha >= 0.999 && r.low.length === 0, r);
      await p.click(`${blk} .stremio-signin`); await p.waitForSelector(`${blk} .sync-error-line`);
      ok(`${tag}: a wrong password said in one line`, lang !== 'en' || /did not accept/.test(await p.textContent(`${blk} .sync-error-line`)));
      await shot(p, `signedout-${sfx}`);
      // ---- signed in
      await p.fill(`${blk} .stremio-pass`, ACCOUNT.password); await p.click(`${blk} .stremio-signin`);
      await p.waitForSelector(`${blk} .sync-user`); await p.waitForSelector(`${blk} .sync-result`, { timeout: 15000 });
      ok(`${tag}: signed in: the account`, (await p.textContent(`${blk} .sync-user`)).includes(ACCOUNT.email));
      const line = (await p.textContent(`${blk} .sync-result`)).trim();
      ok(`${tag}: the result line (a watched film, a place, a saved title)`, lang === 'en' ? line === 'Brought: 3 · Sent: 0 · Skipped: 0' : /3/.test(line) || /٣/.test(line), line);
      ok(`${tag}: the password not kept`, !(await p.evaluate((pw) => Object.keys(localStorage).some((k) => (localStorage.getItem(k) || '').includes(pw)), ACCOUNT.password)));
      ok(`${tag}: the switches are switches`, await p.evaluate((b) => ['history', 'push', 'cw', 'library'].every((k) => document.querySelector(`${b} .stremio-sw-${k} input[type=checkbox][role=switch]`)), blk));
      await p.click(`${blk} .stremio-sw-library`); await p.waitForTimeout(150);
      ok(`${tag}: a switch kept for this profile`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.sync.stremio.p1.state')).prefs.library)) === false);
      await p.click(`${blk} .stremio-sw-library`); await p.waitForTimeout(150);
      await common(p, `${tag} signed in`, min);
      ok(`${tag}: buttons of a row equal and apart`, (await rowsEqual(p)).length === 0, await rowsEqual(p));
      await p.$eval(blk, (e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -80));
      await shot(p, `signedin-${sfx}`);
      // ---- the account's add-ons
      await p.click(`${blk} .stremio-addons`); await p.waitForSelector('.stremio-addons-sheet .stremio-addon'); await p.waitForTimeout(600); // (the sheet's opening grow over)
      const rows = await p.$$eval('.stremio-addons-sheet .stremio-addon', (rs) => rs.map((x) => ({ u: x.dataset.url, on: x.querySelector('input').checked, dis: x.querySelector('input').disabled })));
      ok(`${tag}: the sheet: https add-ons only, the built-in one off, the other on`, rows.length === 2 && !rows[0].on && rows[1].on && rows[1].u.includes('addon.example'), rows);
      await common(p, `${tag} add-ons`, min, '.stremio-addons-sheet');
      await shot(p, `addons-${sfx}`);
      await p.click('.stremio-addons-sheet .stremio-add'); await p.waitForSelector('.stremio-addons-sheet', { state: 'detached' });
      await p.click(`${blk} .stremio-addons`); await p.waitForSelector('.stremio-addons-sheet .stremio-addon');
      ok(`${tag}: installed: shown so the next time`, await p.$$eval('.stremio-addons-sheet .stremio-addon', (rs) => rs.some((x) => x.dataset.url.includes('addon.example') && x.querySelector('input').disabled)));
      await p.keyboard.press('Escape'); await p.waitForTimeout(250);
      // ---- Continue watching on the TV page
      await p.goto(`${base}#/tv`); const cw = await p.waitForFunction(() => [...document.querySelectorAll('.dc-cont, .cont-card')].some((e) => /Quiet Orchard/.test(e.textContent)), null, { timeout: 15000 }).then(() => true, () => false);
      ok(`${tag}: the film left part-watched on Stremio in Continue watching`, cw);
      if (cw && lang === 'en') { await p.evaluate(() => { const e = [...document.querySelectorAll('.dc-cont, .cont-card')].find((x) => /Quiet Orchard/.test(x.textContent)); e?.scrollIntoView({ block: 'center' }); }); await shot(p, `cw-${sfx}`); }
      // ---- sign-out
      await p.goto(`${base}#/settings/sync`); await p.waitForSelector(`${blk} .sync-out`); await p.click(`${blk} .sync-out`); await p.waitForSelector(`${blk} .stremio-email`);
      ok(`${tag}: signed out: the session ended there, forgotten here`, fake.S.sessions.size === 0 && (await p.evaluate(() => localStorage.getItem('kt.sync.stremio.p1.token'))) === null);
      ok(`${tag}: no native dialog, no page error`, p.dialogs === 0 && p.errs.length === 0, p.errs);
      await ctx.close();
    }
  }
  await br.close(); web.close(); fake.close();
  console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
